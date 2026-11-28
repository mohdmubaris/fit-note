import ActivityKit
import Capacitor
import Foundation
import UIKit
import WidgetKit

/// Widgets, Lock Screen, Live Activity and the action queue. See docs/NATIVE-CONTRACT.md §1–§3.
/// The web app sends a small summary; widgets show it. Widgets, Siri and deep links send actions back.
/// JavaScript name: FitWidgets
@objc(FitWidgetsPlugin)
public class FitWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FitWidgetsPlugin"
    public let jsName = "FitWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setSummary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeActions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRest", returnType: CAPPluginReturnPromise),
    ]

    static let eventName = "fitAction"

    override public func load() {
        let center = NotificationCenter.default
        // an action was queued inside the app (deep link, Siri, Live Activity button)
        center.addObserver(forName: FitShared.queuedNote, object: nil, queue: .main) { [weak self] _ in
            self?.flush()
        }
        // the app came to the front: hand over what the widgets queued meanwhile
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.flush()
        }
        // an action was queued by the widget extension (another process)
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            nil,
            { _, _, _, _, _ in
                NotificationCenter.default.post(name: FitShared.queuedNote, object: nil)
            },
            FitShared.darwinName as CFString,
            nil,
            .deliverImmediately
        )
    }

    /// App in front and the web app listening: send the queued actions as "fitAction" events.
    /// Otherwise they stay in the queue for takeActions().
    private func flush() {
        guard UIApplication.shared.applicationState == .active, hasListeners(FitWidgetsPlugin.eventName) else { return }
        for action in FitShared.drain() {
            notifyListeners(FitWidgetsPlugin.eventName, data: ["action": action])
        }
    }

    /// fitnote://action/<name> (widgets, Lock Screen, links)
    static func handle(_ url: URL) {
        guard url.scheme?.lowercased() == "fitnote", url.host == "action" else { return }
        let name = String(url.path.drop(while: { $0 == "/" }))
        FitShared.enqueue(name)
    }

    @objc func setSummary(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), !json.isEmpty, json.utf8.count <= 262_144 else {
            call.resolve(["ok": false])
            return
        }
        FitShared.saveSummary(json)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve(["ok": true])
    }

    /// Do the app and the widgets really share storage? (sideloading can break the App Group)
    @objc func status(_ call: CAPPluginCall) {
        let group = FitShared.id
        var writable = false
        if let dir = FitShared.container {
            let probe = dir.appendingPathComponent(".fit-probe")
            do {
                try Data("1".utf8).write(to: probe, options: .atomic)
                writable = true
                try? FileManager.default.removeItem(at: probe)
            } catch {
                writable = false
            }
        }
        let hasSummary = FitShared.summaryJSON() != nil
        WidgetCenter.shared.getCurrentConfigurations { result in
            var count = 0
            if case .success(let infos) = result { count = infos.count }
            call.resolve([
                "group": group,
                "writable": writable,
                "hasSummary": hasSummary,
                "widgetCount": count,
            ])
        }
    }

    @objc func reload(_ call: CAPPluginCall) {
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 18.0, *) {
            ControlCenter.shared.reloadAllControls()
        }
        call.resolve(["ok": true])
    }

    @objc func takeActions(_ call: CAPPluginCall) {
        call.resolve(["actions": FitShared.drain()])
    }

    /// Live Activity / Dynamic Island for the rest timer. endsAt = epoch milliseconds, total = seconds.
    @objc func startRest(_ call: CAPPluginCall) {
        guard let endsAtMs = call.getDouble("endsAt"), endsAtMs.isFinite, endsAtMs > 0 else {
            call.resolve(["ok": false])
            return
        }
        let totalRaw = call.getDouble("total") ?? 0
        let total = totalRaw.isFinite ? Int(max(1, min(86_400, totalRaw.rounded()))) : 1
        let title = String((call.getString("title") ?? "Rest").prefix(60))
        let endsAt = Date(timeIntervalSince1970: endsAtMs / 1000)
        guard endsAt > Date() else {
            call.resolve(["ok": false])
            return
        }
        if #available(iOS 16.2, *) {
            DispatchQueue.main.async {
                let ok = FitRestLive.start(endsAt: endsAt, total: total, title: title)
                call.resolve(["ok": ok])
            }
        } else {
            call.resolve(["ok": false])
        }
    }

    @objc func stopRest(_ call: CAPPluginCall) {
        if #available(iOS 16.2, *) {
            FitRestLive.stop()
            call.resolve(["ok": true])
        } else {
            call.resolve(["ok": false])
        }
    }
}

/// Starts, updates and ends the rest-timer Live Activity. Fails soft: returns false when Live Activities
/// are turned off or the system refuses.
@available(iOS 16.2, *)
enum FitRestLive {
    static func start(endsAt: Date, total: Int, title: String) -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        let state = FitRestAttributes.ContentState(endsAt: endsAt, total: total, title: title)
        let content = ActivityContent(state: state, staleDate: endsAt)
        let all = Activity<FitRestAttributes>.activities
        let live = all.filter { $0.activityState == .active || $0.activityState == .stale }
        if let first = live.first {
            Task {
                await first.update(content)
                for other in all where other.id != first.id {
                    await other.end(nil, dismissalPolicy: .immediate)
                }
            }
            return true
        }
        do {
            _ = try Activity<FitRestAttributes>.request(attributes: FitRestAttributes(name: "rest"), content: content, pushType: nil)
            return true
        } catch {
            return false
        }
    }

    static func stop() {
        let all = Activity<FitRestAttributes>.activities
        Task {
            for activity in all {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
}
