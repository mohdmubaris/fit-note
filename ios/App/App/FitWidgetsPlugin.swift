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
        CAPPluginMethod(name: "startTimer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTimer", returnType: CAPPluginReturnPromise),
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

    // MARK: live timers (docs/NATIVE-CONTRACT.md §1b)

    static let timerIds = ["rest", "workout", "interval"]

    /// Rest timer (v1): the same as startTimer with id "rest", mode "down". endsAt = epoch ms, total = seconds.
    @objc func startRest(_ call: CAPPluginCall) {
        let title = String((call.getString("title") ?? "Rest").prefix(60))
        startLive(call, id: "rest", mode: "down", title: title, subtitle: "", emoji: "", color: "#64D2FF",
                  endsAtMs: call.getDouble("endsAt"), totalRaw: call.getDouble("total"), startedAtMs: nil,
                  paused: false, pausedText: "")
    }

    @objc func stopRest(_ call: CAPPluginCall) {
        stopLive(call, id: "rest")
    }

    /// Any timer as a Live Activity / Dynamic Island. Calling it again with the same id updates it in place.
    @objc func startTimer(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), FitWidgetsPlugin.timerIds.contains(id) else {
            call.resolve(["ok": false])
            return
        }
        let mode = call.getString("mode") == "up" ? "up" : "down"
        let title = String((call.getString("title") ?? "").prefix(60))
        let subtitle = String((call.getString("subtitle") ?? "").prefix(80))
        let emoji = String((call.getString("emoji") ?? "").prefix(2))
        let color = FitWidgetsPlugin.hex(call.getString("color"))
        let pausedText = String((call.getString("pausedText") ?? "").prefix(12))
        startLive(call, id: id, mode: mode, title: title, subtitle: subtitle, emoji: emoji, color: color,
                  endsAtMs: call.getDouble("endsAt"), totalRaw: call.getDouble("total"), startedAtMs: call.getDouble("startedAt"),
                  paused: call.getBool("paused") ?? false, pausedText: pausedText)
    }

    @objc func stopTimer(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), FitWidgetsPlugin.timerIds.contains(id) else {
            call.resolve(["ok": false])
            return
        }
        stopLive(call, id: id)
    }

    /// "#RRGGBB" or the accent red
    static func hex(_ raw: String?) -> String {
        let fallback = "#FF453A"
        guard let s = raw?.trimmingCharacters(in: .whitespaces), s.count == 7, s.hasPrefix("#"),
              UInt32(s.dropFirst(), radix: 16) != nil else { return fallback }
        return s.uppercased()
    }

    private static func date(_ ms: Double?) -> Date? {
        guard let ms = ms, ms.isFinite, ms > 0 else { return nil }
        return Date(timeIntervalSince1970: ms / 1000)
    }

    private func startLive(_ call: CAPPluginCall, id: String, mode: String, title: String, subtitle: String, emoji: String,
                           color: String, endsAtMs: Double?, totalRaw: Double?, startedAtMs: Double?, paused: Bool, pausedText: String) {
        let now = Date()
        let endsAt = FitWidgetsPlugin.date(endsAtMs)
        let startedAt = FitWidgetsPlugin.date(startedAtMs)
        // a running timer needs its date: a countdown one that is still ahead, a clock one to count from
        if !paused {
            if mode == "down" {
                guard let end = endsAt, end > now else {
                    call.resolve(["ok": false])
                    return
                }
            } else if startedAt == nil {
                call.resolve(["ok": false])
                return
            }
        }
        var total = 0
        if let t = totalRaw, t.isFinite {
            total = Int(max(0, min(86_400, t.rounded())))
        }
        if total <= 0, mode == "down", let end = endsAt, end > now {
            total = max(1, Int(end.timeIntervalSince(now).rounded()))
        }
        if #available(iOS 16.2, *) {
            let state = FitTimerAttributes.ContentState(
                id: id, mode: mode, title: title, subtitle: subtitle, emoji: emoji, colorHex: color,
                endsAt: endsAt, startedAt: startedAt, total: total, paused: paused, pausedText: pausedText)
            DispatchQueue.main.async {
                call.resolve(["ok": FitTimerLive.start(state)])
            }
        } else {
            call.resolve(["ok": false])
        }
    }

    private func stopLive(_ call: CAPPluginCall, id: String) {
        if #available(iOS 16.2, *) {
            FitTimerLive.stop(id)
            call.resolve(["ok": true])
        } else {
            call.resolve(["ok": false])
        }
    }
}

/// Starts, updates and ends the timer Live Activities (one per id). Fails soft: returns false when
/// Live Activities are turned off or the system refuses.
@available(iOS 16.2, *)
enum FitTimerLive {
    static func start(_ state: FitTimerAttributes.ContentState) -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        // a countdown turns "stale" when it reaches zero, which lets the view show that it is over
        let staleDate: Date? = state.isCountdown ? state.endsAt : nil
        let content = ActivityContent(state: state, staleDate: staleDate)
        let mine = Activity<FitTimerAttributes>.activities.filter { $0.attributes.id == state.id }
        let live = mine.filter { $0.activityState == .active || $0.activityState == .stale }
        if let first = live.first {
            // update in place: the Dynamic Island keeps its shape and animates to the new state
            Task {
                await first.update(content)
                for other in mine where other.id != first.id {
                    await other.end(nil, dismissalPolicy: .immediate)
                }
            }
            return true
        }
        do {
            _ = try Activity<FitTimerAttributes>.request(attributes: FitTimerAttributes(id: state.id), content: content, pushType: nil)
            return true
        } catch {
            return false
        }
    }

    static func stop(_ id: String) {
        let mine = Activity<FitTimerAttributes>.activities.filter { $0.attributes.id == id }
        Task {
            for activity in mine {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
}
