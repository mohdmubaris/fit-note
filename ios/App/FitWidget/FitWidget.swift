import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// Fit Note home-screen & Lock Screen widgets, the rest-timer Live Activity and the iOS 18 controls.
// The app writes a ready-to-show summary into the shared App Group (see FitWidgetsPlugin.swift and
// docs/NATIVE-CONTRACT.md §2); these widgets only display it, so they work while the app is closed.
// Shared helpers (App Group, action queue, intents) live in FitShared.swift.

// ═════════ summary.json, read tolerantly ═════════
// Every field is optional and read on its own: one bad or missing field never blanks a widget.

struct FitKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(_ name: String) { stringValue = name }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { return nil }
}

extension KeyedDecodingContainer where Key == FitKey {
    /// a number, also accepted as "12.5" or true/false
    func num(_ name: String) -> Double? {
        let key = FitKey(name)
        var value: Double? = nil
        if let v = try? decode(Double.self, forKey: key) {
            value = v
        } else if let s = try? decode(String.self, forKey: key) {
            value = Double(s.trimmingCharacters(in: .whitespaces))
        } else if let b = try? decode(Bool.self, forKey: key) {
            value = b ? 1 : 0
        }
        guard let v = value, v.isFinite, abs(v) < 1e15 else { return nil }
        return v
    }

    func int(_ name: String) -> Int? {
        guard let v = num(name) else { return nil }
        return Int(v.rounded())
    }

    func str(_ name: String) -> String? {
        let key = FitKey(name)
        if let s = try? decode(String.self, forKey: key) { return s }
        if let v = try? decode(Double.self, forKey: key), v.isFinite, abs(v) < 1e15 { return fitNum(v) }
        return nil
    }

    func bool(_ name: String) -> Bool? {
        let key = FitKey(name)
        if let b = try? decode(Bool.self, forKey: key) { return b }
        if let v = try? decode(Double.self, forKey: key) { return v != 0 }
        if let s = try? decode(String.self, forKey: key) { return s == "true" || s == "1" }
        return nil
    }

    func obj<T: Decodable>(_ name: String, _ type: T.Type) -> T? {
        return try? decodeIfPresent(type, forKey: FitKey(name))
    }
}

/// one array element that never fails to decode
struct FitLooseBool: Decodable {
    let value: Bool
    init(from decoder: Decoder) throws {
        guard let c = try? decoder.singleValueContainer() else {
            value = false
            return
        }
        if let b = try? c.decode(Bool.self) {
            value = b
        } else if let n = try? c.decode(Double.self) {
            value = n != 0
        } else if let s = try? c.decode(String.self) {
            value = s == "true" || s == "1"
        } else {
            value = false
        }
    }
}

/// one array element that never fails to decode
struct FitLooseNumber: Decodable {
    let value: Double?
    init(from decoder: Decoder) throws {
        guard let c = try? decoder.singleValueContainer() else {
            value = nil
            return
        }
        if let n = try? c.decode(Double.self) {
            value = n.isFinite && abs(n) < 1e15 ? n : nil
        } else if let s = try? c.decode(String.self) {
            value = Double(s)
        } else {
            value = nil
        }
    }
}

struct FitRing {
    var value: Double = 0
    var goal: Double = 0
    var unit: String = ""
    var pct: Double { goal > 0 ? min(1, max(0, value / goal)) : 0 }
}

extension FitRing: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        value = max(0, c.num("value") ?? 0)
        goal = max(0, c.num("goal") ?? 0)
        unit = c.str("unit") ?? ""
    }
}

struct FitRings: Decodable {
    var move: FitRing?
    var workout: FitRing?
    var steps: FitRing?
    var water: FitRing?
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        move = c.obj("move", FitRing.self)
        workout = c.obj("workout", FitRing.self)
        steps = c.obj("steps", FitRing.self)
        water = c.obj("water", FitRing.self)
    }
}

struct FitWeek: Decodable {
    var done: Int
    var target: Int
    var days: [Bool]
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        done = max(0, c.int("done") ?? 0)
        target = max(0, c.int("target") ?? 0)
        days = (c.obj("days", [FitLooseBool].self) ?? []).prefix(7).map { $0.value }
    }
}

struct FitNext {
    var name: String = "Workout"
    var exercises: Int? = nil
    var minutes: Int? = nil
}

extension FitNext: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        let n = (c.str("name") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        name = n.isEmpty ? "Workout" : n
        exercises = c.int("exercises")
        minutes = c.int("minutes")
    }
}

struct FitWeight {
    var value: Double? = nil
    var unit: String = "kg"
    var trend: [Double] = []
}

extension FitWeight: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        value = c.num("value")
        let u = c.str("unit") ?? ""
        unit = u.isEmpty ? "kg" : u
        trend = (c.obj("trend", [FitLooseNumber].self) ?? []).compactMap { $0.value }.suffix(30).map { $0 }
    }
}

struct FitRest {
    var endsAt: Date = Date()
    var total: Int = 0
}

extension FitRest: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        guard let ms = c.num("endsAt"), ms > 0 else {
            throw DecodingError.dataCorrupted(DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "rest.endsAt missing"))
        }
        endsAt = Date(timeIntervalSince1970: ms / 1000)
        total = max(0, min(86_400, c.int("total") ?? 0))
    }
}

struct FitSummary {
    var date: String? = nil
    var move: FitRing? = nil
    var workout: FitRing? = nil
    var steps: FitRing? = nil
    var water: FitRing? = nil
    var streak: Int = 0
    var weekDone: Int = 0
    var weekTarget: Int = 0
    var days: [Bool] = []
    var next: FitNext? = nil
    var weight: FitWeight? = nil
    var rest: FitRest? = nil
    var glassMl: Int = 250
    var hideNumbers: Bool = false
}

extension FitSummary: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        date = c.str("date")
        let rings = c.obj("rings", FitRings.self)
        move = rings?.move
        workout = rings?.workout
        steps = rings?.steps
        water = rings?.water
        streak = max(0, c.int("streak") ?? 0)
        let week = c.obj("week", FitWeek.self)
        weekDone = week?.done ?? 0
        weekTarget = week?.target ?? 0
        days = week?.days ?? []
        next = c.obj("next", FitNext.self)
        weight = c.obj("weight", FitWeight.self)
        rest = c.obj("rest", FitRest.self)
        let glass = c.int("glassMl") ?? 250
        glassMl = glass > 0 && glass <= 5000 ? glass : 250
        hideNumbers = c.bool("hideNumbers") ?? false
    }
}

extension FitSummary {
    static let sample: FitSummary = {
        var s = FitSummary()
        s.move = FitRing(value: 220, goal: 400, unit: "kcal")
        s.workout = FitRing(value: 18, goal: 45, unit: "min")
        s.steps = FitRing(value: 6240, goal: 8000, unit: "steps")
        s.water = FitRing(value: 1250, goal: 2000, unit: "ml")
        s.streak = 3
        s.weekDone = 3
        s.weekTarget = 4
        s.days = [true, false, true, false, false, true, false]
        s.next = FitNext(name: "Push day", exercises: 6, minutes: 40)
        s.weight = FitWeight(value: 78.4, unit: "kg", trend: [80.1, 79.6, 79.1, 78.4])
        return s
    }()

    /// What the app last saved, adjusted for "now": yesterday's rings start at zero,
    /// and water logged from a widget is shown before the app has run.
    static func load() -> FitSummary? {
        guard let json = FitShared.summaryJSON(), let data = json.data(using: .utf8),
              var s = try? JSONDecoder().decode(FitSummary.self, from: data) else { return nil }
        if let d = s.date, !d.isEmpty, d != FitShared.today() {
            s.move?.value = 0
            s.workout?.value = 0
            s.steps?.value = 0
            s.water?.value = 0
        }
        let pending = FitShared.pendingWater()
        if pending > 0 {
            var w = s.water ?? FitRing(value: 0, goal: 2000, unit: "ml")
            if w.unit.isEmpty || w.unit.lowercased() == "ml" {
                w.value += Double(pending)
                s.water = w
            }
        }
        return s
    }

    var ringList: [(Double, Color)] {
        [(move?.pct ?? 0, fitRed), (workout?.pct ?? 0, fitGreen), (steps?.pct ?? 0, fitBlue), (water?.pct ?? 0, fitTeal)]
    }

    /// "220 / 400 kcal", or dots when numbers are hidden
    func text(_ ring: FitRing?) -> String {
        guard let r = ring else { return "–" }
        if hideNumbers { return fitHidden }
        let unit = r.unit.isEmpty ? "" : " " + r.unit
        if r.goal > 0 { return fitNum(r.value) + " / " + fitNum(r.goal) + unit }
        return fitNum(r.value) + unit
    }

    func percent(_ ring: FitRing?) -> String {
        guard let r = ring else { return "–" }
        return "\(Int((r.pct * 100).rounded()))%"
    }

    /// the rest that is still running at this moment of the timeline
    func activeRest(at date: Date) -> FitRest? {
        guard let r = rest, r.endsAt > date else { return nil }
        return r
    }
}

// ═════════ timeline ═════════

struct FitEntry: TimelineEntry {
    let date: Date
    let s: FitSummary?
}

struct FitProvider: TimelineProvider {
    func placeholder(in context: Context) -> FitEntry {
        FitEntry(date: Date(), s: FitSummary.sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (FitEntry) -> Void) {
        completion(FitEntry(date: Date(), s: FitSummary.load() ?? FitSummary.sample))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FitEntry>) -> Void) {
        FitShared.ping()
        let now = Date()
        let s = FitSummary.load()
        var entries = [FitEntry(date: now, s: s)]
        // when the rest ends, the Rest widget goes back to "no rest running"
        if let end = s?.rest?.endsAt, end > now {
            entries.append(FitEntry(date: end, s: s))
        }
        // the app reloads the widgets whenever data changes; this is only a safety refresh
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
    }
}

// ═════════ look ═════════

let fitBg = Color.black
let fitCard = Color(red: 0.11, green: 0.11, blue: 0.118)
let fitDim = Color(red: 0.92, green: 0.92, blue: 0.96).opacity(0.62)
let fitTrack = Color.white.opacity(0.14)
let fitRed = Color(red: 1.0, green: 0.271, blue: 0.227)
let fitGreen = Color(red: 0.188, green: 0.82, blue: 0.345)
let fitBlue = Color(red: 0.039, green: 0.518, blue: 1.0)
let fitTeal = Color(red: 0.392, green: 0.824, blue: 1.0)
let fitOrange = Color(red: 1.0, green: 0.624, blue: 0.039)
let fitPurple = Color(red: 0.749, green: 0.353, blue: 0.949)
let fitHidden = "•••"

func fitNum(_ v: Double) -> String {
    if v == v.rounded() { return String(Int(v)) }
    return String(format: "%.1f", v)
}

func fitURL(_ action: String) -> URL {
    URL(string: "fitnote://action/" + action) ?? URL(fileURLWithPath: "/")
}

/// Background and padding for every widget size, including the Lock Screen ones.
struct FitFrame<Content: View>: View {
    @Environment(\.widgetFamily) var family
    let content: Content

    var isAccessory: Bool {
        family == .accessoryCircular || family == .accessoryRectangular || family == .accessoryInline
    }

    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(for: .widget) { isAccessory ? Color.clear : fitBg }
        } else if isAccessory {
            content
        } else {
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding()
                .background(fitBg)
        }
    }
}

struct FitRingShape: View {
    let value: Double
    let color: Color
    var width: CGFloat = 8
    var body: some View {
        ZStack {
            Circle().stroke(fitTrack, lineWidth: width)
            Circle()
                .trim(from: 0, to: CGFloat(min(1, max(0.001, value))))
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
    }
}

/// concentric rings, the first one outside
struct FitRingStack: View {
    let rings: [(Double, Color)]
    var width: CGFloat = 8
    var gap: CGFloat = 2
    var body: some View {
        ZStack {
            ForEach(0..<rings.count, id: \.self) { i in
                FitRingShape(value: rings[i].0, color: rings[i].1, width: width)
                    .padding(CGFloat(i) * (width + gap) + width / 2)
            }
        }
    }
}

struct FitBar: View {
    let value: Double
    let color: Color
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(fitTrack)
                Capsule().fill(color).frame(width: max(4, g.size.width * CGFloat(min(1, max(0, value)))))
            }
        }
        .frame(height: 6)
    }
}

struct FitHeader: View {
    let symbol: String
    let title: String
    let color: Color
    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: symbol).font(.caption.weight(.bold)).foregroundColor(color)
            Text(title).font(.caption.weight(.semibold)).foregroundColor(fitDim).lineLimit(1)
        }
    }
}

/// shown before the app has saved anything
struct FitEmpty: View {
    @Environment(\.widgetFamily) var family
    var text = "Open Fit Note once to show your day here"
    var body: some View {
        switch family {
        case .accessoryInline:
            Text("Open Fit Note")
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "dumbbell.fill").font(.title3)
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text("Fit Note").font(.headline)
                Text("Open the app once").font(.caption2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            VStack(alignment: .leading, spacing: 4) {
                FitHeader(symbol: "dumbbell.fill", title: "Fit Note", color: fitRed)
                Spacer(minLength: 0)
                Text(text).font(.footnote).foregroundColor(.white)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}

/// a live countdown that the system keeps ticking (no timeline reloads needed)
struct FitCountdown: View {
    let end: Date
    let total: Int
    var body: some View {
        Text(timerInterval: end.addingTimeInterval(-Double(max(1, total)))...end, countsDown: true)
            .monospacedDigit()
    }
}

/// a bar that empties while the rest runs
struct FitTimerBar: View {
    let end: Date
    let total: Int
    let color: Color
    var body: some View {
        ProgressView(timerInterval: end.addingTimeInterval(-Double(max(1, total)))...end, countsDown: true) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .progressViewStyle(.linear)
        .tint(color)
    }
}

// ═════════ 1. Rings (small, medium, Lock Screen) ═════════

struct FitRingRow: View {
    let color: Color
    let label: String
    let value: String
    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(label).font(.caption).foregroundColor(fitDim).lineLimit(1)
            Spacer(minLength: 4)
            Text(value).font(.system(size: 13, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
        }
    }
}

struct RingsView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    FitRingStack(rings: [(s.move?.pct ?? 0, Color.white), (s.workout?.pct ?? 0, Color.white), (s.steps?.pct ?? 0, Color.white)], width: 4, gap: 2)
                        .padding(3)
                }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text("Move " + s.text(s.move)).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Text("Workout " + s.text(s.workout)).font(.caption2).lineLimit(1)
                    Text("Steps " + s.text(s.steps)).font(.caption2).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Text("Move " + s.percent(s.move) + " · Workout " + s.percent(s.workout))
            case .systemMedium:
                HStack(spacing: 14) {
                    FitRingStack(rings: s.ringList, width: 9, gap: 2)
                        .frame(width: 106, height: 106)
                    VStack(alignment: .leading, spacing: 6) {
                        FitRingRow(color: fitRed, label: "Move", value: s.text(s.move))
                        FitRingRow(color: fitGreen, label: "Workout", value: s.text(s.workout))
                        FitRingRow(color: fitBlue, label: "Steps", value: s.text(s.steps))
                        FitRingRow(color: fitTeal, label: "Water", value: s.text(s.water))
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            default:
                VStack(spacing: 6) {
                    FitRingStack(rings: s.ringList, width: 9, gap: 2)
                        .aspectRatio(1, contentMode: .fit)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Text("Move " + s.text(s.move)).font(.caption2.weight(.semibold)).foregroundColor(fitRed).lineLimit(1).minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            FitEmpty()
        }
    }
}

// ═════════ 2. Next workout + Start (medium) ═════════

struct NextView: View {
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "dumbbell.fill", title: "Next workout", color: fitRed)
                    Spacer(minLength: 0)
                    Text(s.next?.name ?? "Ready when you are")
                        .font(.system(size: 22, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.6)
                    Text(detail(s)).font(.caption).foregroundColor(fitDim).lineLimit(1)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                Link(destination: fitURL("start")) {
                    VStack(spacing: 4) {
                        Image(systemName: "play.fill").font(.system(size: 20, weight: .bold))
                        Text("Start").font(.system(size: 14, weight: .bold))
                    }
                    .foregroundColor(.white)
                    .frame(width: 84)
                    .frame(maxHeight: .infinity)
                    .background(RoundedRectangle(cornerRadius: 18).fill(fitRed))
                }
            }
        } else {
            FitEmpty()
        }
    }

    func detail(_ s: FitSummary) -> String {
        var parts: [String] = []
        if let n = s.next {
            if let x = n.exercises, x > 0 { parts.append("\(x) exercise\(x == 1 ? "" : "s")") }
            if let m = n.minutes, m > 0 { parts.append("\(m) min") }
        }
        if s.weekTarget > 0 { parts.append("\(s.weekDone) of \(s.weekTarget) this week") }
        return parts.isEmpty ? "Tap Start to begin" : parts.joined(separator: " · ")
    }
}

// ═════════ 3. Rest timer (small + Lock Screen) ═════════

struct RestView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        let rest = e.s?.activeRest(at: e.date)
        switch family {
        case .accessoryCircular:
            if let r = rest {
                ProgressView(timerInterval: r.endsAt.addingTimeInterval(-Double(max(1, r.total)))...r.endsAt, countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    Image(systemName: "timer")
                }
                .progressViewStyle(.circular)
            } else {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "timer").font(.title3)
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text("Rest").font(.caption2)
                if let r = rest {
                    FitCountdown(end: r.endsAt, total: r.total).font(.title2.weight(.bold))
                } else {
                    Text("No rest running").font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .accessoryInline:
            if let r = rest {
                Label {
                    FitCountdown(end: r.endsAt, total: r.total)
                } icon: {
                    Image(systemName: "timer")
                }
            } else {
                Text("No rest running")
            }
        default:
            VStack(alignment: .leading, spacing: 6) {
                FitHeader(symbol: "timer", title: FitShared.hint() ?? "Rest", color: fitTeal)
                Spacer(minLength: 0)
                if let r = rest {
                    FitCountdown(end: r.endsAt, total: r.total)
                        .font(.system(size: 36, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.5)
                    FitTimerBar(end: r.endsAt, total: r.total, color: fitTeal)
                    Text("Next set when it ends").font(.caption2).foregroundColor(fitDim).lineLimit(1)
                } else {
                    Text("No rest running").font(.footnote.weight(.semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                    setDoneButton
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }

    var setDoneLabel: some View {
        Text("Set done ✓")
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(.white)
            .frame(maxWidth: .infinity, minHeight: 32)
            .background(Capsule().fill(fitGreen))
    }

    @ViewBuilder var setDoneButton: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: FitSetDoneIntent()) { setDoneLabel }.buttonStyle(.plain)
        } else {
            Link(destination: fitURL("set:done")) { setDoneLabel }
        }
    }
}

// ═════════ 4. Water + quick add (small + Lock Screen) ═════════

struct WaterView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                if #available(iOSApplicationExtension 17.0, *) {
                    Button(intent: FitWaterIntent(ml: s.glassMl)) { gauge(s) }.buttonStyle(.plain)
                } else {
                    gauge(s)
                }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Text("Water").font(.caption2)
                    Text(s.text(s.water)).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Gauge(value: s.water?.pct ?? 0) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Text("Water " + (s.hideNumbers ? s.percent(s.water) : s.text(s.water)))
            default:
                VStack(alignment: .leading, spacing: 6) {
                    FitHeader(symbol: "drop.fill", title: FitShared.hint() ?? "Water today", color: fitTeal)
                    Text(s.text(s.water))
                        .font(.system(size: 18, weight: .bold, design: .rounded)).foregroundColor(fitTeal).lineLimit(1).minimumScaleFactor(0.6)
                    FitBar(value: s.water?.pct ?? 0, color: fitBlue)
                    Spacer(minLength: 2)
                    addButton(s.glassMl)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        } else {
            FitEmpty()
        }
    }

    func gauge(_ s: FitSummary) -> some View {
        Gauge(value: s.water?.pct ?? 0) {
            Image(systemName: "drop.fill")
        } currentValueLabel: {
            Image(systemName: "plus").font(.system(size: 12, weight: .bold))
        }
        .gaugeStyle(.accessoryCircularCapacity)
    }

    func addLabel(_ ml: Int) -> some View {
        Text("+ \(ml) ml")
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(.white)
            .frame(maxWidth: .infinity, minHeight: 32)
            .background(Capsule().fill(fitBlue))
    }

    @ViewBuilder func addButton(_ ml: Int) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: FitWaterIntent(ml: ml)) { addLabel(ml) }.buttonStyle(.plain)
        } else {
            Link(destination: fitURL("water:\(ml)")) { addLabel(ml) }
        }
    }
}

// ═════════ 5. Streak (small, medium, Lock Screen) ═════════

struct FitWeekDots: View {
    let days: [Bool]
    var size: CGFloat = 14
    var labels = true
    var color: Color = fitOrange
    var body: some View {
        let names = ["M", "T", "W", "T", "F", "S", "S"]
        let today = (Calendar.current.component(.weekday, from: Date()) + 5) % 7
        HStack(spacing: 3) {
            ForEach(0..<7, id: \.self) { i in
                VStack(spacing: 3) {
                    Circle()
                        .fill(isDone(i) ? color : fitTrack)
                        .frame(width: size, height: size)
                        .overlay(Circle().stroke(Color.white.opacity(i == today ? 0.9 : 0), lineWidth: 1.5))
                    if labels {
                        Text(names[i]).font(.system(size: 9, weight: .semibold)).foregroundColor(fitDim)
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
    }

    func isDone(_ i: Int) -> Bool {
        i < days.count && days[i]
    }
}

struct StreakView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: 0) {
                        Image(systemName: "flame.fill").font(.system(size: 14, weight: .bold))
                        Text("\(s.streak)").font(.system(size: 18, weight: .heavy, design: .rounded)).lineLimit(1).minimumScaleFactor(0.6)
                    }
                }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Text(label(s.streak)).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    FitWeekDots(days: s.days, size: 9, labels: false, color: .white)
                    Text(weekText(s)).font(.caption2).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Label(label(s.streak), systemImage: "flame.fill")
            case .systemMedium:
                HStack(spacing: 14) {
                    VStack(spacing: 2) {
                        Image(systemName: "flame.fill").font(.system(size: 30)).foregroundColor(fitOrange)
                        Text("\(s.streak)").font(.system(size: 34, weight: .heavy, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                        Text(s.streak == 1 ? "day" : "days in a row").font(.caption2).foregroundColor(fitDim).lineLimit(1)
                    }
                    .frame(width: 96)
                    VStack(alignment: .leading, spacing: 8) {
                        FitHeader(symbol: "calendar", title: "This week", color: fitOrange)
                        FitWeekDots(days: s.days, size: 18)
                        Text(weekText(s)).font(.caption.weight(.semibold)).foregroundColor(.white).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            default:
                VStack(spacing: 4) {
                    HStack(spacing: 6) {
                        Image(systemName: "flame.fill").font(.system(size: 24)).foregroundColor(fitOrange)
                        Text("\(s.streak)").font(.system(size: 32, weight: .heavy, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                    }
                    Text(s.streak == 1 ? "day streak" : "days in a row").font(.caption2).foregroundColor(fitDim).lineLimit(1)
                    Spacer(minLength: 2)
                    FitWeekDots(days: s.days, size: 12)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            FitEmpty()
        }
    }

    func label(_ n: Int) -> String {
        n == 1 ? "1 day streak" : "\(n) days in a row"
    }

    func weekText(_ s: FitSummary) -> String {
        s.weekTarget > 0 ? "\(s.weekDone) of \(s.weekTarget) workouts this week" : "\(s.weekDone) workouts this week"
    }
}

// ═════════ 6. Weight trend (medium) ═════════

struct FitSparkline: Shape {
    let values: [Double]
    func path(in rect: CGRect) -> Path {
        var p = Path()
        guard values.count > 1, let lo = values.min(), let hi = values.max() else { return p }
        let span = hi - lo
        for (i, v) in values.enumerated() {
            let x = rect.minX + rect.width * CGFloat(i) / CGFloat(values.count - 1)
            let y = span > 0 ? rect.maxY - rect.height * CGFloat((v - lo) / span) : rect.midY
            if i == 0 {
                p.move(to: CGPoint(x: x, y: y))
            } else {
                p.addLine(to: CGPoint(x: x, y: y))
            }
        }
        return p
    }
}

struct WeightView: View {
    let e: FitEntry
    var body: some View {
        if let s = e.s, let w = s.weight, w.value != nil || !w.trend.isEmpty {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "scalemass.fill", title: "Body weight", color: fitPurple)
                    Spacer(minLength: 0)
                    Text(valueText(s, w))
                        .font(.system(size: 26, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                    Text(changeText(s, w)).font(.caption).foregroundColor(fitDim).lineLimit(1)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                if w.trend.count > 1 {
                    FitSparkline(values: w.trend)
                        .stroke(fitPurple, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                        .padding(.vertical, 12)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    Text("Log your weight a few times to see the trend").font(.caption2).foregroundColor(fitDim)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        } else {
            FitEmpty(text: "Log your body weight in Fit Note to see the trend")
        }
    }

    func valueText(_ s: FitSummary, _ w: FitWeight) -> String {
        if s.hideNumbers { return fitHidden }
        guard let v = w.value ?? w.trend.last else { return "–" }
        return fitNum(v) + " " + w.unit
    }

    func changeText(_ s: FitSummary, _ w: FitWeight) -> String {
        guard w.trend.count > 1, let first = w.trend.first, let last = w.trend.last else { return "No trend yet" }
        let d = last - first
        if abs(d) < 0.05 { return "Steady" }
        if s.hideNumbers { return d < 0 ? "Going down" : "Going up" }
        return (d < 0 ? "−" : "+") + fitNum((abs(d) * 10).rounded() / 10) + " " + w.unit
    }
}

// ═════════ widget definitions ═════════

func fitConfig<V: View>(_ kind: String, _ name: String, _ desc: String, _ fams: [WidgetFamily], url: String, @ViewBuilder _ view: @escaping (FitEntry) -> V) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: FitProvider()) { e in
        FitFrame(content: view(e)).widgetURL(fitURL(url))
    }
    .configurationDisplayName(name)
    .description(desc)
    .supportedFamilies(fams)
}

struct RingsWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitRings", "Rings", "Move, workout, steps and water for today.", [.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline], url: "open:progress") { RingsView(e: $0) }
    }
}

struct NextWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitNext", "Next workout", "Your next plan day, with a Start button.", [.systemMedium], url: "open:workout") { NextView(e: $0) }
    }
}

struct RestWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitRest", "Rest timer", "Counts down your rest between sets.", [.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline], url: "open:workout") { RestView(e: $0) }
    }
}

struct WaterWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitWater", "Water", "Today's water, with a quick + button.", [.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline], url: "open:water") { WaterView(e: $0) }
    }
}

struct StreakWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitStreak", "Streak", "Your streak and this week, Monday to Sunday.", [.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline], url: "open:progress") { StreakView(e: $0) }
    }
}

struct WeightWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitWeight", "Weight trend", "Your body weight and how it is moving.", [.systemMedium], url: "open:progress") { WeightView(e: $0) }
    }
}

@main
struct FitWidgets: WidgetBundle {
    var body: some Widget {
        RingsWidget()
        NextWidget()
        RestWidget()
        WaterWidget()
        StreakWidget()
        WeightWidget()
        FitMoreWidgets().body
    }
}

/// second group: the parts that need a newer iOS
struct FitMoreWidgets: WidgetBundle {
    var body: some Widget {
        if #available(iOSApplicationExtension 16.2, *) {
            FitTimerLiveActivity()
        }
        if #available(iOSApplicationExtension 18.0, *) {
            StartWorkoutControl()
            LogWaterControl()
        }
    }
}

// ═════════ Live Activities: every timer, on the Lock Screen and in the Dynamic Island ═════════
// One activity per id ("rest", "workout", "interval"); see docs/NATIVE-CONTRACT.md §1b.

func fitHexColor(_ hex: String) -> Color {
    var h = hex.trimmingCharacters(in: .whitespaces)
    if h.hasPrefix("#") { h.removeFirst() }
    guard h.count == 6, let v = UInt64(h, radix: 16) else { return fitRed }
    return Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
}

extension View {
    /// numbers roll smoothly when they change (iOS 17+)
    @ViewBuilder func fitRolling() -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            self.contentTransition(.numericText())
        } else {
            self
        }
    }
}

@available(iOS 16.2, *)
extension FitTimerAttributes.ContentState {
    var color: Color { fitHexColor(colorHex) }

    var symbol: String {
        if paused { return "pause.fill" }
        if id == "workout" { return "dumbbell.fill" }
        if id == "interval" { return "bolt.fill" }
        return "timer"
    }

    /// emoji + title
    var heading: String {
        var t = title
        if t.isEmpty {
            t = id == "workout" ? "Workout" : (id == "interval" ? "Interval" : "Rest")
        }
        return emoji.isEmpty ? t : emoji + " " + t
    }

    var status: String {
        if !subtitle.isEmpty { return subtitle }
        if paused { return "Paused" }
        if id == "workout" { return "Workout clock" }
        if id == "interval" { return "Interval" }
        return "Rest"
    }

    var running: Bool { isCountdown || isCountUp }
}

/// the SF Symbol of a timer; it pulses gently while the timer runs (iOS 17+)
struct FitTimerGlyph: View {
    let symbol: String
    let color: Color
    let running: Bool
    var variable = false
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            if variable {
                Image(systemName: symbol).symbolEffect(.variableColor, isActive: running).foregroundColor(color)
            } else {
                Image(systemName: symbol).symbolEffect(.pulse, isActive: running).foregroundColor(color)
            }
        } else {
            Image(systemName: symbol).foregroundColor(color)
        }
    }
}

/// the time itself: a countdown, a count-up clock, or the frozen text while paused
@available(iOS 16.2, *)
struct FitTimerClock: View {
    let state: FitTimerAttributes.ContentState
    var body: some View {
        if state.paused {
            Text(state.pausedText.isEmpty ? "Paused" : state.pausedText).monospacedDigit()
        } else if state.mode == "up", let start = state.startedAt {
            Text(start, style: .timer).monospacedDigit()
        } else if let end = state.endsAt {
            FitCountdown(end: end, total: state.total)
        } else {
            Text("–")
        }
    }
}

/// a ring in the activity colour: it empties with a countdown, stays full for a clock, empty while paused
@available(iOS 16.2, *)
struct FitTimerRing: View {
    let state: FitTimerAttributes.ContentState
    var width: CGFloat = 5
    var glyph: CGFloat = 0
    var body: some View {
        ZStack {
            if state.isCountdown, let end = state.endsAt {
                ProgressView(timerInterval: end.addingTimeInterval(-Double(max(1, state.total)))...end, countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .progressViewStyle(.circular)
                .tint(state.color)
            } else {
                FitRingShape(value: state.paused ? 0 : 1, color: state.color, width: width)
                    .padding(width / 2)
            }
            if glyph > 0 {
                FitTimerGlyph(symbol: state.symbol, color: state.color, running: state.running, variable: state.id == "interval")
                    .font(.system(size: glyph, weight: .bold))
            }
        }
    }
}

struct FitTimerKey: View {
    let text: String
    let color: Color
    var body: some View {
        Text(text)
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(.white)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: 34)
            .background(Capsule().fill(color))
    }
}

/// rest: −15 / +15 / Skip · workout: Set done / Pause or Resume · interval: Open
@available(iOS 16.2, *)
struct FitTimerButtons: View {
    let state: FitTimerAttributes.ContentState
    let neutral = Color.white.opacity(0.16)
    var body: some View {
        if state.id == "interval" {
            Link(destination: fitURL("open:workout")) { FitTimerKey(text: "Open", color: neutral) }
        } else {
            if #available(iOSApplicationExtension 17.0, *) {
                if state.id == "workout" {
                    HStack(spacing: 8) {
                        Button(intent: FitSetDoneIntent()) { FitTimerKey(text: "Set done ✓", color: fitGreen) }.buttonStyle(.plain)
                        Button(intent: FitClockToggleIntent()) { FitTimerKey(text: state.paused ? "Resume" : "Pause", color: neutral) }.buttonStyle(.plain)
                    }
                } else {
                    HStack(spacing: 8) {
                        Button(intent: FitRestAdjustIntent(change: "-15")) { FitTimerKey(text: "−15", color: neutral) }.buttonStyle(.plain)
                        Button(intent: FitRestAdjustIntent(change: "+15")) { FitTimerKey(text: "+15", color: neutral) }.buttonStyle(.plain)
                        Button(intent: FitRestAdjustIntent(change: "skip")) { FitTimerKey(text: "Skip", color: fitRed) }.buttonStyle(.plain)
                    }
                }
            }
        }
    }
}

@available(iOS 16.2, *)
struct FitTimerLockView: View {
    let state: FitTimerAttributes.ContentState
    let stale: Bool

    /// a countdown that reached zero while the app could not end the activity
    var over: Bool { stale && state.isCountdown }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                FitTimerRing(state: state, width: 5, glyph: 16)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(state.heading).font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(1)
                    Text(over ? "Time is up" : state.status).font(.caption).foregroundColor(fitDim).lineLimit(1)
                }
                Spacer(minLength: 4)
                if over {
                    Image(systemName: "checkmark.circle.fill").font(.title).foregroundColor(fitGreen)
                } else {
                    FitTimerClock(state: state)
                        .font(.system(size: 30, weight: .bold, design: .rounded))
                        .foregroundColor(.white)
                        .fitRolling()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 112, alignment: .trailing)
                }
            }
            if !over {
                if state.isCountdown, let end = state.endsAt {
                    FitTimerBar(end: end, total: state.total, color: state.color)
                }
                FitTimerButtons(state: state)
            }
        }
        .padding(16)
        .animation(.easeInOut(duration: 0.35), value: state)
    }
}

@available(iOS 16.2, *)
struct FitTimerLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FitTimerAttributes.self) { context in
            FitTimerLockView(state: context.state, stale: context.isStale)
                .activityBackgroundTint(Color.black.opacity(0.85))
                .activitySystemActionForegroundColor(Color.white)
                .widgetURL(fitURL("open:workout"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    FitTimerRing(state: context.state, width: 4, glyph: 14)
                        .frame(width: 38, height: 38)
                        .animation(.easeInOut(duration: 0.35), value: context.state)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    FitTimerClock(state: context.state)
                        .font(.system(size: 24, weight: .bold, design: .rounded))
                        .foregroundColor(context.state.color)
                        .fitRolling()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 88, alignment: .trailing)
                        .animation(.easeInOut(duration: 0.35), value: context.state)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(spacing: 1) {
                        Text(context.state.heading).font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(1)
                        Text(context.state.status).font(.caption2).foregroundColor(fitDim).lineLimit(1)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    FitTimerButtons(state: context.state)
                        .padding(.top, 4)
                }
            } compactLeading: {
                FitTimerGlyph(symbol: context.state.symbol, color: context.state.color, running: context.state.running, variable: context.state.id == "interval")
            } compactTrailing: {
                FitTimerClock(state: context.state)
                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                    .foregroundColor(context.state.color)
                    .fitRolling()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .multilineTextAlignment(.trailing)
                    .frame(width: context.state.mode == "up" ? 56 : 46)
            } minimal: {
                if context.state.isCountdown {
                    FitTimerRing(state: context.state, width: 3, glyph: 0)
                } else {
                    FitTimerGlyph(symbol: context.state.symbol, color: context.state.color, running: context.state.running)
                }
            }
            .widgetURL(fitURL("open:workout"))
            .keylineTint(context.state.color)
        }
    }
}

// ═════════ Control Center & Lock Screen buttons (iOS 18) ═════════

@available(iOS 18.0, *)
struct StartWorkoutControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "FitStartControl") {
            ControlWidgetButton(action: FitStartIntent()) {
                Label("Start workout", systemImage: "dumbbell.fill")
            }
        }
        .displayName("Start workout")
        .description("Opens Fit Note and starts your next workout.")
    }
}

@available(iOS 18.0, *)
struct LogWaterControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "FitWaterControl") {
            ControlWidgetButton(action: FitWaterIntent(ml: FitShared.glassMl)) {
                Label("Log water", systemImage: "drop.fill")
            }
        }
        .displayName("Log water")
        .description("One tap adds a glass of water.")
    }
}
