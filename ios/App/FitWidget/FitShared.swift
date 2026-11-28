import ActivityKit
import AppIntents
import Foundation
import WidgetKit

// Shared by the app AND the widget extension (ios/scripts/add-widget.rb compiles this file into both).
// - finds the App Group the app and widgets really share (sideloading tools rename it)
// - reads summary.json, keeps the queue of actions (docs/NATIVE-CONTRACT.md §3)
// - the Live Activity attributes and the small App Intents used by widget buttons and controls

enum FitShared {
    static let fallback = "group.com.fitnote.app"
    static let queueKey = "fit.actions"
    static let summaryKey = "summary"
    static let pendingWaterKey = "fit.water.pending"
    static let hintKey = "fit.hint"
    static let pingKey = "ext.ping"
    /// posted between processes (widget extension -> app) when an action was queued
    static let darwinName = "com.fitnote.app.actions"
    /// posted inside the app process when an action was queued
    static let queuedNote = Notification.Name("FitActionQueued")
    static let isExtension = Bundle.main.bundlePath.hasSuffix(".appex")
    private static let lock = NSLock()

    /// Entitlements of the signing profile inside this bundle (nil on the simulator and App Store builds).
    static func profileEntitlements() -> [String: Any]? {
        guard let p = Bundle.main.path(forResource: "embedded", ofType: "mobileprovision"),
              let raw = try? Data(contentsOf: URL(fileURLWithPath: p)),
              let text = String(data: raw, encoding: .isoLatin1),
              let a = text.range(of: "<?xml"), let b = text.range(of: "</plist>"),
              let plist = try? PropertyListSerialization.propertyList(from: Data(String(text[a.lowerBound..<b.upperBound]).utf8), format: nil) as? [String: Any],
              let ent = plist["Entitlements"] as? [String: Any] else { return nil }
        return ent
    }

    /// The App Group really granted to this install. Tools like Sideloadly re-sign the app and may rename
    /// "group.com.fitnote.app"; the real name is read from the signing profile inside the bundle.
    static let id: String = {
        var names: [String] = []
        if let groups = profileEntitlements()?["com.apple.security.application-groups"] as? [String] {
            names += groups.filter { !$0.contains("*") }.sorted { $0.contains("fitnote") && !$1.contains("fitnote") }
        }
        names.append(fallback)
        return names.first { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil } ?? fallback
    }()

    static var container: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) }
    /// shared defaults; without a working App Group this is still a private suite, so the app keeps working
    static var defaults: UserDefaults { UserDefaults(suiteName: id) ?? UserDefaults.standard }
    static var file: URL? { container?.appendingPathComponent("summary.json") }

    // MARK: summary

    static func summaryJSON() -> String? {
        if let f = file, let s = try? String(contentsOf: f, encoding: .utf8), !s.isEmpty { return s }
        if let s = defaults.string(forKey: summaryKey), !s.isEmpty { return s }
        return nil
    }

    @discardableResult
    static func saveSummary(_ json: String) -> Bool {
        defaults.set(json, forKey: summaryKey)
        guard let f = file else { return false }
        do {
            try json.write(to: f, atomically: true, encoding: .utf8)
            return true
        } catch {
            return false
        }
    }

    /// lets the app see that the widgets really share its storage
    static func ping() {
        defaults.set(["at": Date().timeIntervalSince1970, "group": id], forKey: pingKey)
    }

    /// the glass size the app last sent (ml), for the "+ water" buttons
    static var glassMl: Int {
        guard let json = summaryJSON(), let data = json.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let n = obj["glassMl"] as? NSNumber else { return 250 }
        let ml = n.intValue
        return ml > 0 && ml <= 5000 ? ml : 250
    }

    // MARK: actions

    static func number(_ v: Double) -> String {
        if v == v.rounded() { return String(Int(v)) }
        return String(format: "%.1f", v)
    }

    /// Only the action strings of the contract are accepted; anything else is dropped.
    static func normalize(_ raw: String) -> String? {
        let a = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !a.isEmpty, a.count <= 32 else { return nil }
        switch a {
        case "start", "set:done", "rest:+15", "rest:-15", "rest:skip", "open:workout", "open:water", "open:progress", "clock:toggle":
            return a
        default:
            break
        }
        if a.hasPrefix("water:"), let ml = Int(a.dropFirst(6)), ml > 0, ml <= 5000 {
            return "water:\(ml)"
        }
        if a.hasPrefix("weight:"), let kg = Double(a.dropFirst(7)), kg.isFinite, kg >= 20, kg <= 400 {
            return "weight:" + number(kg)
        }
        return nil
    }

    /// Adds an action to the shared queue and tells the app (if it is running).
    @discardableResult
    static func enqueue(_ raw: String) -> Bool {
        guard let action = normalize(raw) else { return false }
        lock.lock()
        var list = defaults.stringArray(forKey: queueKey) ?? []
        list.append(action)
        defaults.set(Array(list.suffix(100)), forKey: queueKey)
        lock.unlock()
        signal()
        return true
    }

    /// Returns and clears the queue.
    static func drain() -> [String] {
        lock.lock()
        let list = defaults.stringArray(forKey: queueKey) ?? []
        if !list.isEmpty { defaults.removeObject(forKey: queueKey) }
        defaults.removeObject(forKey: pendingWaterKey)
        lock.unlock()
        return list
    }

    static func signal() {
        if isExtension {
            CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(darwinName as CFString), nil, nil, true)
        } else {
            NotificationCenter.default.post(name: queuedNote, object: nil)
        }
    }

    // MARK: water logged from a widget, shown at once (the app adds it for real the next time it runs)

    static func today() -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    static func pendingWater() -> Int {
        guard let d = defaults.dictionary(forKey: pendingWaterKey), (d["day"] as? String) == today() else { return 0 }
        return (d["ml"] as? Int) ?? 0
    }

    /// Queue "water:<ml>" and remember it so the widgets can show it before the app runs.
    @discardableResult
    static func logWater(_ ml: Int) -> Bool {
        guard ml > 0, ml <= 5000 else { return false }
        defaults.set(["day": today(), "ml": pendingWater() + ml], forKey: pendingWaterKey)
        setHint("+\(ml) ml logged")
        return enqueue("water:\(ml)")
    }

    // MARK: a short "saved" line the widgets show for a moment

    static func setHint(_ text: String) {
        defaults.set(["text": text, "at": Date().timeIntervalSince1970], forKey: hintKey)
    }

    static func hint() -> String? {
        guard let d = defaults.dictionary(forKey: hintKey), let at = d["at"] as? Double,
              Date().timeIntervalSince1970 - at < 90 else { return nil }
        return d["text"] as? String
    }
}

// ═════════ Live Activities: every timer the app runs (docs/NATIVE-CONTRACT.md §1b) ═════════
// One activity per id: "rest", "workout" (the count-up clock) or "interval".

@available(iOS 16.1, *)
struct FitTimerAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var id: String
        /// "down" counts down to endsAt, "up" counts up from startedAt
        var mode: String
        var title: String
        var subtitle: String
        var emoji: String
        var colorHex: String
        var endsAt: Date?
        var startedAt: Date?
        /// full length in seconds (countdowns)
        var total: Int
        var paused: Bool
        var pausedText: String

        enum CodingKeys: String, CodingKey {
            case id, mode, title, subtitle, emoji, colorHex, endsAt, startedAt, total, paused, pausedText
        }

        init(id: String, mode: String, title: String, subtitle: String, emoji: String, colorHex: String,
             endsAt: Date?, startedAt: Date?, total: Int, paused: Bool, pausedText: String) {
            self.id = id
            self.mode = mode
            self.title = title
            self.subtitle = subtitle
            self.emoji = emoji
            self.colorHex = colorHex
            self.endsAt = endsAt
            self.startedAt = startedAt
            self.total = total
            self.paused = paused
            self.pausedText = pausedText
        }

        /// tolerant: a missing or odd field never breaks the activity
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = (try? c.decodeIfPresent(String.self, forKey: .id)) ?? "rest"
            mode = (try? c.decodeIfPresent(String.self, forKey: .mode)) ?? "down"
            title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? ""
            subtitle = (try? c.decodeIfPresent(String.self, forKey: .subtitle)) ?? ""
            emoji = (try? c.decodeIfPresent(String.self, forKey: .emoji)) ?? ""
            colorHex = (try? c.decodeIfPresent(String.self, forKey: .colorHex)) ?? "#FF453A"
            endsAt = try? c.decodeIfPresent(Date.self, forKey: .endsAt)
            startedAt = try? c.decodeIfPresent(Date.self, forKey: .startedAt)
            total = (try? c.decodeIfPresent(Int.self, forKey: .total)) ?? 0
            paused = (try? c.decodeIfPresent(Bool.self, forKey: .paused)) ?? false
            pausedText = (try? c.decodeIfPresent(String.self, forKey: .pausedText)) ?? ""
        }

        /// a countdown that is running right now
        var isCountdown: Bool { mode != "up" && !paused && endsAt != nil }
        /// a count-up clock that is running right now
        var isCountUp: Bool { mode == "up" && !paused && startedAt != nil }
    }

    var id: String
}

@available(iOS 16.2, *)
enum FitRestAdjust {
    /// "+15", "-15" or "skip": changes the running rest Live Activity right away
    static func apply(_ change: String) async {
        for activity in Activity<FitTimerAttributes>.activities where activity.attributes.id == "rest" {
            if change == "skip" {
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            }
            var state = activity.content.state
            guard !state.paused, let current = state.endsAt else { continue }
            let delta: TimeInterval = change == "+15" ? 15 : -15
            let end = max(current, Date()).addingTimeInterval(delta)
            if end <= Date() {
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            }
            state.endsAt = end
            state.total = max(1, state.total + Int(delta))
            await activity.update(ActivityContent(state: state, staleDate: end))
        }
    }
}

@available(iOS 16.2, *)
enum FitClockAdjust {
    /// "12:40" or "1:02:40" -> seconds
    static func seconds(_ text: String) -> TimeInterval? {
        let parts = text.split(separator: ":")
        guard parts.count == 2 || parts.count == 3 else { return nil }
        var sum = 0
        for p in parts {
            guard let n = Int(p), n >= 0 else { return nil }
            sum = sum * 60 + n
        }
        return TimeInterval(sum)
    }

    static func clock(_ seconds: TimeInterval) -> String {
        let s = Int(max(0, seconds))
        if s >= 3600 { return String(format: "%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60) }
        return String(format: "%d:%02d", s / 60, s % 60)
    }

    /// Pause / resume the workout-clock Live Activity right away; the app confirms with startTimer later.
    static func toggle() async {
        for activity in Activity<FitTimerAttributes>.activities where activity.attributes.id == "workout" {
            var state = activity.content.state
            guard state.mode == "up" else { continue }
            if state.paused {
                guard let elapsed = seconds(state.pausedText) else { continue }
                state.startedAt = Date().addingTimeInterval(-elapsed)
                state.paused = false
            } else {
                guard let started = state.startedAt else { continue }
                state.pausedText = clock(Date().timeIntervalSince(started))
                state.paused = true
            }
            await activity.update(ActivityContent(state: state, staleDate: nil))
        }
    }
}

// ═════════ App Intents used by widget buttons, the Live Activity and Control Center ═════════
// They only queue a contract action; the web app does the real work the next time it runs.

/// Opens Fit Note and starts the next workout (iOS 18 control).
@available(iOS 16.0, *)
struct FitStartIntent: AppIntent {
    static var title: LocalizedStringResource = "Start workout"
    static var description = IntentDescription("Opens Fit Note and starts your next workout.")
    static var openAppWhenRun: Bool = true
    static var isDiscoverable: Bool = false

    func perform() async throws -> some IntentResult {
        FitShared.enqueue("start")
        return .result()
    }
}

/// One glass of water, logged in the background.
@available(iOS 17.0, *)
struct FitWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a glass of water"
    static var description = IntentDescription("Adds water in Fit Note without opening the app.")
    static var openAppWhenRun: Bool = false
    static var isDiscoverable: Bool = false

    @Parameter(title: "Millilitres", default: 250)
    var ml: Int

    init() {}
    init(ml: Int) {
        self.ml = ml
    }

    func perform() async throws -> some IntentResult {
        FitShared.logWater(ml)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

/// Marks the current set done.
@available(iOS 17.0, *)
struct FitSetDoneIntent: AppIntent {
    static var title: LocalizedStringResource = "Set done"
    static var description = IntentDescription("Marks the current set done in Fit Note.")
    static var openAppWhenRun: Bool = false
    static var isDiscoverable: Bool = false

    func perform() async throws -> some IntentResult {
        if FitShared.enqueue("set:done") { FitShared.setHint("Set marked done") }
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

/// -15 s / +15 s / Skip on the Live Activity. Runs in the app's process, so the countdown changes at once.
@available(iOS 17.0, *)
struct FitRestAdjustIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Adjust rest timer"
    static var description = IntentDescription("Adds or removes 15 seconds, or skips the rest.")
    static var openAppWhenRun: Bool = false
    static var isDiscoverable: Bool = false

    @Parameter(title: "Change", default: "skip")
    var change: String

    init() {}
    init(change: String) {
        self.change = change
    }

    func perform() async throws -> some IntentResult {
        let value = change
        guard value == "+15" || value == "-15" || value == "skip" else { return .result() }
        FitShared.enqueue("rest:" + value)
        await FitRestAdjust.apply(value)
        return .result()
    }
}

/// Pause / Resume on the workout-clock Live Activity. Runs in the app's process.
@available(iOS 17.0, *)
struct FitClockToggleIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Pause or resume workout clock"
    static var description = IntentDescription("Pauses or resumes the workout clock in Fit Note.")
    static var openAppWhenRun: Bool = false
    static var isDiscoverable: Bool = false

    func perform() async throws -> some IntentResult {
        FitShared.enqueue("clock:toggle")
        await FitClockAdjust.toggle()
        return .result()
    }
}
