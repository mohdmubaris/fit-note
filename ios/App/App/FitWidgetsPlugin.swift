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
        FitWidgetsPlugin.reloadAll()
        call.resolve(["ok": true])
    }

    /// Widgets and (iOS 18) Control Center buttons read the summary again.
    static func reloadAll() {
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 18.0, *) {
            ControlCenter.shared.reloadAllControls()
        }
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
        FitWidgetsPlugin.reloadAll()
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

    /// Optional extras that are not in the contract yet; everything works without them:
    /// - `doneText`: the word shown when the countdown has ended (default "Go" for rest, "Done" otherwise)
    /// - `alert`: false = do not expand the Dynamic Island / play the alert when the countdown ends (default true)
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
        let doneText = String((call.getString("doneText") ?? "").prefix(12))
        let alert = call.getBool("alert") ?? true
        if #available(iOS 16.2, *) {
            let state = FitTimerAttributes.ContentState(
                id: id, mode: mode, title: title, subtitle: subtitle, emoji: emoji, colorHex: color,
                endsAt: endsAt, startedAt: startedAt, total: total, paused: paused, pausedText: pausedText,
                done: false, doneText: doneText)
            DispatchQueue.main.async {
                call.resolve(["ok": FitTimerLive.start(state, alert: alert)])
            }
        } else {
            call.resolve(["ok": false])
        }
    }

    /// Optional extra that is not in the contract yet: `finished` true = the countdown ran out by itself
    /// (the "Go" / "Done" state stays on the Lock Screen for a few seconds), false = it was cancelled
    /// (it goes away at once). Without it, native decides from the end time.
    private func stopLive(_ call: CAPPluginCall, id: String) {
        if #available(iOS 16.2, *) {
            let finished = call.getBool("finished")
            DispatchQueue.main.async {
                FitTimerLive.stop(id, finished: finished)
                call.resolve(["ok": true])
            }
        } else {
            call.resolve(["ok": false])
        }
    }
}

/// Starts, updates and ends the timer Live Activities (one per id). Fails soft: returns false when
/// Live Activities are turned off or the system refuses. Call from the main thread.
@available(iOS 16.2, *)
enum FitTimerLive {
    /// every change runs after the one before it, so a quick stop + start can never arrive out of order
    private static var chain: Task<Void, Never>?
    /// activities that are already being ended: never updated or counted as running again
    private static var ending = Set<String>()
    /// one number per timer id; a newer start or stop makes older end-of-countdown checks do nothing
    private static var tokens: [String: Int] = [:]

    private static func run(_ work: @escaping @Sendable () async -> Void) {
        let previous = chain
        chain = Task {
            if let previous = previous {
                await previous.value
            }
            await work()
        }
    }

    private static func mine(_ id: String) -> [Activity<FitTimerAttributes>] {
        Activity<FitTimerAttributes>.activities.filter { $0.attributes.id == id && !ending.contains($0.id) }
    }

    static func start(_ state: FitTimerAttributes.ContentState, alert: Bool = true) -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        let token = (tokens[state.id] ?? 0) + 1
        tokens[state.id] = token
        if state.isCountdown, let end = state.endsAt {
            watch(state.id, token: token, end: end, alert: alert)
        }
        // a countdown turns "stale" when it reaches zero: the views then show that it is over,
        // even when the app is suspended and cannot update the activity itself
        let staleDate: Date? = state.isCountdown ? state.endsAt : nil
        let content = ActivityContent(state: state, staleDate: staleDate)
        let all = mine(state.id)
        let live = all.filter { $0.activityState == .active || $0.activityState == .stale }
        if let first = live.first {
            // update in place: the Dynamic Island keeps its shape and animates to the new state
            let others = all.filter { $0.id != first.id }
            for other in others { ending.insert(other.id) }
            run {
                // the same state again (the web app re-sends it often) is not worth an update
                if first.content.state != state || first.activityState == .stale {
                    await first.update(content)
                }
                for other in others {
                    await other.end(nil, dismissalPolicy: .immediate)
                }
            }
            return true
        }
        // leftovers (for example a "Done" banner that is still lingering) make room for the new one
        if !all.isEmpty {
            for old in all { ending.insert(old.id) }
            run {
                for old in all {
                    await old.end(nil, dismissalPolicy: .immediate)
                }
            }
        }
        do {
            _ = try Activity<FitTimerAttributes>.request(attributes: FitTimerAttributes(id: state.id), content: content, pushType: nil)
            return true
        } catch {
            return false
        }
    }

    static func stop(_ id: String, finished: Bool? = nil) {
        tokens[id] = (tokens[id] ?? 0) + 1
        let all = mine(id)
        if all.isEmpty { return }
        for activity in all { ending.insert(activity.id) }
        let now = Date()
        run {
            for activity in all {
                var state = activity.content.state
                var natural = false
                if state.mode != "up" && !state.paused {
                    if let f = finished {
                        natural = f
                    } else if state.done {
                        natural = true
                    } else if let end = state.endsAt, end <= now.addingTimeInterval(1.5) {
                        natural = true
                    }
                }
                if natural {
                    // the countdown ran out: leave "Go" / "Done" on the Lock Screen for a moment
                    state.done = true
                    let last = ActivityContent(state: state, staleDate: nil)
                    await activity.end(last, dismissalPolicy: .after(Date().addingTimeInterval(4)))
                } else {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
        }
    }

    /// Looks again at the moment the countdown should be over. This only runs while the app itself is
    /// still running (in front, or for the short time iOS leaves it running in the background); when the
    /// app is suspended, the activity's stale date shows the same "over" state, without the alert.
    private static func watch(_ id: String, token: Int, end: Date, alert: Bool) {
        let delay = max(0.2, end.timeIntervalSinceNow + 0.4)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            FitTimerLive.finish(id, token: token, alert: alert)
        }
    }

    private static func finish(_ id: String, token: Int, alert: Bool) {
        guard tokens[id] == token else { return }
        let now = Date()
        let inFront = UIApplication.shared.applicationState == .active
        for activity in mine(id) where activity.activityState == .active || activity.activityState == .stale {
            var state = activity.content.state
            guard state.mode != "up", !state.paused, !state.done, let end = state.endsAt else { continue }
            if end > now.addingTimeInterval(0.5) {
                // the end moved (+15 s from the Dynamic Island): look again then
                watch(id, token: token, end: end, alert: alert)
                continue
            }
            state.done = true
            let content = ActivityContent(state: state, staleDate: nil)
            // The alert makes the Dynamic Island expand like a notification and lights the Lock Screen.
            // Not while the app is in front, and not when the end is noticed late (after a suspension).
            let wanted = alert && !inFront && now.timeIntervalSince(end) < 5
            let title = state.name
            let body = state.doneStatus
            let config: AlertConfiguration? = wanted ? AlertConfiguration(title: "\(title)", body: "\(body)", sound: .default) : nil
            run {
                await activity.update(content, alertConfiguration: config)
            }
        }
    }
}
