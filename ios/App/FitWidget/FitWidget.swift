import AppIntents
import SwiftUI
import WidgetKit

// Fit Note home-screen & Lock Screen widgets.
// The app writes a ready-to-show summary into the shared App Group (see FitWidgetsPlugin.swift and
// docs/NATIVE-CONTRACT.md §2); these widgets only display it, so they work while the app is closed.
// - FitShared.swift: App Group, action queue, intents (also compiled into the app)
// - FitModel.swift:  summary.json, read tolerantly
// - FitLive.swift:   Live Activities / Dynamic Island and the iOS 18 controls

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
        // the widget gallery shows example numbers; a real widget never shows made-up ones
        let s = FitSummary.load() ?? (context.isPreview ? FitSummary.sample : nil)
        completion(FitEntry(date: Date(), s: s))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FitEntry>) -> Void) {
        FitShared.ping()
        let now = Date()
        var entries = [FitEntry(date: now, s: FitSummary.load(at: now))]
        var marks: [Date] = []
        // when the rest ends, the Rest widget goes back to "no rest running"
        if let end = entries[0].s?.rest?.endsAt, end > now {
            marks.append(end)
        }
        // at midnight the daily numbers start again from zero
        let cal = Calendar.current
        if let midnight = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)), midnight > now {
            marks.append(midnight.addingTimeInterval(1))
        }
        for mark in marks.sorted() {
            entries.append(FitEntry(date: mark, s: FitSummary.load(at: mark)))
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

func fitURL(_ action: String) -> URL {
    URL(string: "fitnote://action/" + action) ?? URL(fileURLWithPath: "/")
}

extension FitSummary {
    var ringList: [(Double, Color)] {
        [(move?.pct ?? 0, fitRed), (workout?.pct ?? 0, fitGreen), (steps?.pct ?? 0, fitBlue), (water?.pct ?? 0, fitTeal)]
    }
}

/// Background, padding and the tap target for every widget size, including the Lock Screen ones.
struct FitFrame<Content: View>: View {
    @Environment(\.widgetFamily) var family
    let s: FitSummary?
    let url: (FitSummary?, WidgetFamily) -> String
    let content: Content

    var isAccessory: Bool {
        family == .accessoryCircular || family == .accessoryRectangular || family == .accessoryInline
    }

    var body: some View {
        framed.widgetURL(fitURL(url(s, family)))
    }

    @ViewBuilder var framed: some View {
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

/// the big number of a small widget
struct FitBig: View {
    let text: String
    var size: CGFloat = 28
    var color: Color = .white
    var body: some View {
        Text(text)
            .font(.system(size: size, weight: .bold, design: .rounded))
            .foregroundColor(color)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }
}

struct FitNote: View {
    let text: String
    var body: some View {
        Text(text).font(.caption2).foregroundColor(fitDim).lineLimit(1).minimumScaleFactor(0.7)
    }
}

/// a button-shaped label
struct FitPill: View {
    let text: String
    let color: Color
    var body: some View {
        Text(text)
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(.white)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: 32)
            .background(Capsule().fill(color))
    }
}

/// icon, small title and value on one line (large widget)
struct FitLine: View {
    let symbol: String
    let color: Color
    let title: String
    let value: String
    var detail: String = ""
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: symbol).font(.system(size: 13, weight: .bold)).foregroundColor(color).frame(width: 20)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.caption2).foregroundColor(fitDim).lineLimit(1)
                Text(value).font(.system(size: 14, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
            }
            Spacer(minLength: 4)
            if !detail.isEmpty {
                Text(detail).font(.caption2).foregroundColor(fitDim).lineLimit(1)
            }
        }
    }
}

struct FitRule: View {
    var body: some View {
        Rectangle().fill(fitTrack).frame(height: 1)
    }
}

/// shown before the app has saved anything
struct FitEmpty: View {
    @Environment(\.widgetFamily) var family
    var text = "Open Fit Note once to show your day here"
    var symbol = "dumbbell.fill"
    var body: some View {
        switch family {
        case .accessoryInline:
            Text("Open Fit Note")
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: symbol).font(.title3)
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text("Fit Note").font(.headline)
                Text("Open Fit Note").font(.caption2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            VStack(alignment: .leading, spacing: 4) {
                FitHeader(symbol: symbol, title: "Fit Note", color: fitRed)
                Spacer(minLength: 0)
                Text("Open Fit Note").font(.headline).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                Text(text).font(.caption2).foregroundColor(fitDim).lineLimit(3)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}

/// a Lock Screen circle with an icon and a short word
struct FitCircle: View {
    let symbol: String
    var text: String = ""
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Image(systemName: symbol).font(.system(size: text.isEmpty ? 20 : 14, weight: .bold))
                if !text.isEmpty {
                    Text(text).font(.system(size: 13, weight: .heavy, design: .rounded)).lineLimit(1).minimumScaleFactor(0.5)
                }
            }
            .padding(4)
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

/// the workout clock: counts up by itself, or says that it is paused
struct FitClockText: View {
    let active: FitActive
    var body: some View {
        if active.paused {
            Text("Paused")
        } else if let start = active.startedAt {
            Text(start, style: .timer).monospacedDigit()
        } else {
            Text("In progress")
        }
    }
}

/// "Set done ✓": runs in the background on iOS 17+, opens the app before that
struct FitSetDoneButton: View {
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: FitSetDoneIntent()) {
                FitPill(text: "Set done ✓", color: fitGreen)
            }
            .buttonStyle(.plain)
        } else {
            Link(destination: fitURL("set:done")) {
                FitPill(text: "Set done ✓", color: fitGreen)
            }
        }
    }
}

/// "+ 250 ml": runs in the background on iOS 17+, opens the app before that
struct FitWaterButton: View {
    let ml: Int
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: FitWaterIntent(ml: ml)) {
                FitPill(text: "+ \(ml) ml", color: fitBlue)
            }
            .buttonStyle(.plain)
        } else {
            Link(destination: fitURL("water:\(ml)")) {
                FitPill(text: "+ \(ml) ml", color: fitBlue)
            }
        }
    }
}

struct FitWeekDots: View {
    let days: [Bool]
    var size: CGFloat = 14
    var labels = true
    var color: Color = fitOrange
    var now: Date = Date()
    var body: some View {
        let names = ["M", "T", "W", "T", "F", "S", "S"]
        let today = (Calendar.current.component(.weekday, from: now) + 5) % 7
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

// ═════════ 1. Today rings (small, medium, large, Lock Screen) ═════════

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

struct FitRingRows: View {
    let s: FitSummary
    var spacing: CGFloat = 6
    var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            FitRingRow(color: fitRed, label: "Move", value: s.text(s.move))
            FitRingRow(color: fitGreen, label: "Workout", value: s.text(s.workout))
            FitRingRow(color: fitBlue, label: "Steps", value: s.text(s.steps))
            FitRingRow(color: fitTeal, label: "Water", value: s.text(s.water))
        }
    }
}

/// rings + this week + next workout + food
struct RingsLarge: View {
    let s: FitSummary
    let now: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 16) {
                FitRingStack(rings: s.ringList, width: 10, gap: 2)
                    .frame(width: 112, height: 112)
                FitRingRows(s: s, spacing: 8)
            }
            FitRule()
            HStack(spacing: 6) {
                FitHeader(symbol: "flame.fill", title: s.streakText, color: fitOrange)
                Spacer(minLength: 4)
                FitNote(text: s.weekTarget > 0 ? "\(s.weekDone) of \(s.weekTarget) this week" : "\(s.weekDone) this week")
            }
            FitWeekDots(days: s.days, size: 14, now: now)
            FitRule()
            workoutLine
            foodLine
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder var workoutLine: some View {
        if let a = s.active {
            FitLine(symbol: "dumbbell.fill", color: fitGreen, title: "Workout in progress",
                    value: a.exercise.isEmpty ? a.name : a.exercise, detail: a.setsText)
        } else if let n = s.next {
            FitLine(symbol: "dumbbell.fill", color: fitRed, title: "Next workout", value: n.name, detail: s.nextDetail)
        } else {
            FitLine(symbol: "dumbbell.fill", color: fitRed, title: "Next workout", value: "Ready when you are")
        }
    }

    @ViewBuilder var foodLine: some View {
        if s.food != nil {
            FitLine(symbol: "fork.knife", color: fitGreen, title: "Food today", value: s.foodText, detail: s.proteinText ?? "")
        } else if let m = s.meal {
            FitLine(symbol: "fork.knife", color: fitGreen, title: "Next meal", value: m.name, detail: m.text)
        } else {
            FitLine(symbol: "drop.fill", color: fitTeal, title: "Water today", value: s.text(s.water))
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
            case .systemLarge:
                RingsLarge(s: s, now: e.date)
            case .systemMedium:
                HStack(spacing: 14) {
                    FitRingStack(rings: s.ringList, width: 9, gap: 2)
                        .frame(width: 106, height: 106)
                    FitRingRows(s: s)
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

// ═════════ 2. Next workout + Start (small, medium, Lock Screen) ═════════

struct NextView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                FitCircle(symbol: "play.fill", text: "Start")
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text("Next workout").font(.caption2).lineLimit(1)
                    Text(s.next?.name ?? "Ready when you are").font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Text(detail(s)).font(.caption2).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Label(s.next?.name ?? "Start workout", systemImage: "dumbbell.fill")
            case .systemSmall:
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "dumbbell.fill", title: "Next workout", color: fitRed)
                    Text(s.next?.name ?? "Ready when you are")
                        .font(.system(size: 18, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.6)
                    FitNote(text: detail(s))
                    Spacer(minLength: 0)
                    FitPill(text: "▶ Start", color: fitRed)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            default:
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
            }
        } else {
            FitEmpty()
        }
    }

    func detail(_ s: FitSummary) -> String {
        var parts: [String] = []
        if !s.nextDetail.isEmpty { parts.append(s.nextDetail) }
        if s.weekTarget > 0 { parts.append("\(s.weekDone) of \(s.weekTarget) this week") }
        return parts.isEmpty ? "Tap to begin" : parts.joined(separator: " · ")
    }
}

// ═════════ 3. Workout in progress (small, medium, Lock Screen) ═════════

struct ActiveHome: View {
    @Environment(\.widgetFamily) var family
    let a: FitActive
    var body: some View {
        if family == .systemSmall {
            VStack(alignment: .leading, spacing: 4) {
                FitHeader(symbol: "dumbbell.fill", title: FitShared.hint() ?? a.name, color: fitGreen)
                Text(a.exercise.isEmpty ? a.setsText : a.exercise + " · " + a.setsShort)
                    .font(.system(size: 13, weight: .semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                FitClockText(active: a)
                    .font(.system(size: 26, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.5)
                Spacer(minLength: 0)
                FitSetDoneButton()
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        } else {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "dumbbell.fill", title: FitShared.hint() ?? "Workout in progress", color: fitGreen)
                    Spacer(minLength: 0)
                    Text(a.exercise.isEmpty ? a.name : a.exercise)
                        .font(.system(size: 20, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.6)
                    Text(a.exercise.isEmpty ? a.setsText : a.name + " · " + a.setsText).font(.caption).foregroundColor(fitDim).lineLimit(1)
                    FitBar(value: a.pct, color: fitGreen)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                VStack(spacing: 6) {
                    FitClockText(active: a)
                        .font(.system(size: 24, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.5)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                    Spacer(minLength: 0)
                    FitSetDoneButton()
                }
                .frame(width: 108)
                .frame(maxHeight: .infinity)
            }
        }
    }
}

/// no workout is running: offer to start the next one
struct ActiveIdle: View {
    @Environment(\.widgetFamily) var family
    let s: FitSummary
    var body: some View {
        if family == .systemSmall {
            VStack(alignment: .leading, spacing: 4) {
                FitHeader(symbol: "dumbbell.fill", title: "Workout", color: fitGreen)
                Text("No workout running").font(.system(size: 15, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.7)
                FitNote(text: s.next.map { "Next: " + $0.name } ?? "Ready when you are")
                Spacer(minLength: 0)
                FitPill(text: "▶ Start", color: fitRed)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        } else {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "dumbbell.fill", title: "Workout", color: fitGreen)
                    Spacer(minLength: 0)
                    Text("No workout running").font(.system(size: 20, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                    Text(s.next.map { "Next: " + $0.name } ?? "Ready when you are").font(.caption).foregroundColor(fitDim).lineLimit(1)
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
        }
    }
}

struct ActiveView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                if let a = s.active {
                    Gauge(value: a.pct) {
                        Image(systemName: "dumbbell.fill")
                    } currentValueLabel: {
                        Text(a.setsShort).minimumScaleFactor(0.5)
                    }
                    .gaugeStyle(.accessoryCircularCapacity)
                } else {
                    FitCircle(symbol: "dumbbell.fill")
                }
            case .accessoryRectangular:
                if let a = s.active {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(a.exercise.isEmpty ? a.name : a.exercise).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                        Text(a.setsText).font(.caption2).lineLimit(1)
                        FitClockText(active: a).font(.caption.weight(.semibold)).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("No workout running").font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                        Text(s.next.map { "Next: " + $0.name } ?? "Ready when you are").font(.caption2).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            case .accessoryInline:
                if let a = s.active {
                    Label((a.exercise.isEmpty ? a.name : a.exercise) + " · " + a.setsShort, systemImage: "dumbbell.fill")
                } else {
                    Text("No workout running")
                }
            default:
                if let a = s.active {
                    ActiveHome(a: a)
                } else {
                    ActiveIdle(s: s)
                }
            }
        } else {
            FitEmpty()
        }
    }
}

// ═════════ 4. Rest timer (small + Lock Screen) ═════════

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
                FitCircle(symbol: "timer")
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
                    FitNote(text: "Next set when it ends")
                } else {
                    Text("No rest running").font(.footnote.weight(.semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                    FitSetDoneButton()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}

// ═════════ 5. Water + quick add (small + Lock Screen) ═════════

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
                Label("Water " + (s.hideNumbers ? s.percent(s.water) : s.text(s.water)), systemImage: "drop.fill")
            default:
                VStack(alignment: .leading, spacing: 6) {
                    FitHeader(symbol: "drop.fill", title: FitShared.hint() ?? "Water today", color: fitTeal)
                    FitBig(text: s.text(s.water), size: 18, color: fitTeal)
                    FitBar(value: s.water?.pct ?? 0, color: fitBlue)
                    Spacer(minLength: 2)
                    FitWaterButton(ml: s.glassMl)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        } else {
            FitEmpty(symbol: "drop.fill")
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
}

// ═════════ 6. Steps, with distance (small + Lock Screen) ═════════

struct StepsView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                Gauge(value: s.steps?.pct ?? 0) {
                    Image(systemName: "figure.walk")
                } currentValueLabel: {
                    Text(short(s)).minimumScaleFactor(0.5)
                }
                .gaugeStyle(.accessoryCircularCapacity)
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.distanceText.map { "Steps · " + $0 } ?? "Steps").font(.caption2).lineLimit(1)
                    Text(s.text(s.steps)).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Gauge(value: s.steps?.pct ?? 0) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Label(s.hideNumbers ? "Steps " + s.percent(s.steps) : s.value(s.steps) + " steps", systemImage: "figure.walk")
            default:
                VStack(alignment: .leading, spacing: 5) {
                    FitHeader(symbol: "figure.walk", title: "Steps", color: fitBlue)
                    Spacer(minLength: 0)
                    FitBig(text: s.value(s.steps), size: 30)
                    FitBar(value: s.steps?.pct ?? 0, color: fitBlue)
                    FitNote(text: note(s))
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        } else {
            FitEmpty(symbol: "figure.walk")
        }
    }

    /// "6.2k" for the small Lock Screen circle
    func short(_ s: FitSummary) -> String {
        if s.hideNumbers { return s.percent(s.steps) }
        let v = s.steps?.value ?? 0
        if v >= 10_000 { return "\(Int((v / 1000).rounded()))k" }
        if v >= 1000 { return String(format: "%.1fk", v / 1000) }
        return String(Int(v))
    }

    func note(_ s: FitSummary) -> String {
        var parts: [String] = []
        if let g = s.steps?.goal, g > 0 {
            parts.append(s.hideNumbers ? s.percent(s.steps) + " of goal" : "Goal " + fitGroup(g))
        }
        if let d = s.distanceText { parts.append(d) }
        return parts.isEmpty ? "Today" : parts.joined(separator: " · ")
    }
}

// ═════════ 7. Streak + week dots (small, medium, Lock Screen) ═════════

struct StreakView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            switch family {
            case .accessoryCircular:
                FitCircle(symbol: "flame.fill", text: "\(s.streak)")
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.streakText).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    FitWeekDots(days: s.days, size: 9, labels: false, color: .white, now: e.date)
                    Text(s.weekText).font(.caption2).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Label(s.streakText, systemImage: "flame.fill")
            case .systemMedium:
                HStack(spacing: 14) {
                    VStack(spacing: 2) {
                        Image(systemName: "flame.fill").font(.system(size: 30)).foregroundColor(fitOrange)
                        FitBig(text: "\(s.streak)", size: 34)
                        FitNote(text: s.streak == 1 ? "day" : "days in a row")
                    }
                    .frame(width: 96)
                    VStack(alignment: .leading, spacing: 8) {
                        FitHeader(symbol: "calendar", title: "This week", color: fitOrange)
                        FitWeekDots(days: s.days, size: 18, now: e.date)
                        Text(s.weekText).font(.caption.weight(.semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            default:
                VStack(spacing: 4) {
                    HStack(spacing: 6) {
                        Image(systemName: "flame.fill").font(.system(size: 24)).foregroundColor(fitOrange)
                        FitBig(text: "\(s.streak)", size: 32)
                    }
                    FitNote(text: s.streak == 1 ? "day streak" : "days in a row")
                    Spacer(minLength: 2)
                    FitWeekDots(days: s.days, size: 12, now: e.date)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            FitEmpty(symbol: "flame.fill")
        }
    }
}

// ═════════ 8. Weight trend (small, medium) ═════════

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
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s, let w = s.weight, w.value != nil || !w.trend.isEmpty {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 4) {
                    FitHeader(symbol: "scalemass.fill", title: "Body weight", color: fitPurple)
                    FitBig(text: valueText(s, w), size: 24)
                    FitNote(text: changeText(s, w))
                    if w.trend.count > 1 {
                        FitSparkline(values: w.trend)
                            .stroke(fitPurple, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                            .padding(.vertical, 4)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        Spacer(minLength: 0)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        FitHeader(symbol: "scalemass.fill", title: "Body weight", color: fitPurple)
                        Spacer(minLength: 0)
                        FitBig(text: valueText(s, w), size: 26)
                        Text(detailText(s, w)).font(.caption).foregroundColor(fitDim).lineLimit(1).minimumScaleFactor(0.7)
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
            }
        } else if e.s != nil {
            FitEmpty(text: "Log your body weight in Fit Note to see the trend", symbol: "scalemass.fill")
        } else {
            FitEmpty(symbol: "scalemass.fill")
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

    /// change, plus the BMI when the app sent it
    func detailText(_ s: FitSummary, _ w: FitWeight) -> String {
        let change = changeText(s, w)
        guard !s.hideNumbers, let b = s.bmi else { return change }
        return change + " · BMI " + fitNum((b * 10).rounded() / 10)
    }
}

// ═════════ 9. Calories / food (small, medium, Lock Screen) ═════════

struct FoodMain: View {
    let s: FitSummary
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            FitHeader(symbol: "fork.knife", title: "Calories", color: fitGreen)
            Spacer(minLength: 0)
            FitBig(text: kcalText, size: 28)
            FitNote(text: goalText)
            FitBar(value: s.food?.pct ?? 0, color: fitGreen)
            FitNote(text: s.proteinText ?? (s.meal.map { "Next: " + $0.name } ?? "Today"))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    var kcalText: String {
        guard let f = s.food else { return "–" }
        return s.hideNumbers ? fitHidden : fitGroup(f.kcal)
    }

    var goalText: String {
        guard let f = s.food else { return "kcal eaten today" }
        if s.hideNumbers { return "\(Int((f.pct * 100).rounded()))% of today's target" }
        return f.goal > 0 ? "of " + fitGroup(f.goal) + " kcal" : "kcal eaten today"
    }
}

struct FoodMeal: View {
    let s: FitSummary
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let m = s.meal {
                FitHeader(symbol: "clock.fill", title: "Next: " + m.name, color: fitOrange)
                Text(m.text.isEmpty ? m.name : m.text)
                    .font(.system(size: 14, weight: .semibold)).foregroundColor(.white).lineLimit(3).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
                if let k = m.kcal, !s.hideNumbers {
                    FitNote(text: fitGroup(k) + " kcal")
                }
            } else {
                FitHeader(symbol: "checkmark.circle.fill", title: "Meals", color: fitGreen)
                Text("Nothing left to tick today")
                    .font(.system(size: 14, weight: .semibold)).foregroundColor(.white).lineLimit(3).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(fitCard))
    }
}

struct FoodView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s, s.food != nil || s.meal != nil {
            switch family {
            case .accessoryCircular:
                Gauge(value: s.food?.pct ?? 0) {
                    Image(systemName: "fork.knife")
                } currentValueLabel: {
                    Image(systemName: "fork.knife").font(.system(size: 12, weight: .bold))
                }
                .gaugeStyle(.accessoryCircularCapacity)
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.meal.map { "Calories · next " + $0.name } ?? "Calories").font(.caption2).lineLimit(1)
                    Text(s.foodText).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Gauge(value: s.food?.pct ?? 0) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .accessoryInline:
                Label(s.food == nil ? (s.meal?.name ?? "Calories") : s.foodText, systemImage: "fork.knife")
            case .systemMedium:
                HStack(spacing: 12) {
                    FoodMain(s: s)
                    FoodMeal(s: s)
                }
            default:
                FoodMain(s: s)
            }
        } else if e.s != nil {
            FitEmpty(text: "Set up your diet in Fit Note to see calories here", symbol: "fork.knife")
        } else {
            FitEmpty(symbol: "fork.knife")
        }
    }
}

// ═════════ 10. Last workout / PRs this week (small, medium) ═════════

struct LastMain: View {
    let s: FitSummary
    let now: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            FitHeader(symbol: "checkmark.seal.fill", title: "Last workout", color: fitOrange)
            Spacer(minLength: 0)
            Text(s.last?.name ?? "No workout yet")
                .font(.system(size: 20, weight: .bold, design: .rounded)).foregroundColor(.white).lineLimit(2).minimumScaleFactor(0.6)
            FitNote(text: detail)
            FitNote(text: prs)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    var detail: String {
        var parts: [String] = []
        if let d = fitDayLabel(s.last?.date, now: now) { parts.append(d) }
        if let m = s.last?.minutes { parts.append("\(m) min") }
        return parts.isEmpty ? "Finish a workout to see it here" : parts.joined(separator: " · ")
    }

    var prs: String {
        let n = s.prsWeek ?? 0
        if n <= 0 { return "No PRs yet this week" }
        return n == 1 ? "🏆 1 PR this week" : "🏆 \(n) PRs this week"
    }
}

struct LastSide: View {
    let s: FitSummary
    var body: some View {
        VStack(spacing: 2) {
            Image(systemName: "trophy.fill").font(.system(size: 20, weight: .bold)).foregroundColor(fitOrange)
            FitBig(text: "\(s.prsWeek ?? 0)", size: 30)
            FitNote(text: (s.prsWeek ?? 0) == 1 ? "PR this week" : "PRs this week")
            if let v = s.last?.volume, !s.hideNumbers {
                Spacer(minLength: 2)
                FitNote(text: fitGroup(v) + " " + (s.last?.unit ?? "kg") + " lifted")
            }
        }
        .padding(10)
        .frame(width: 118)
        .frame(maxHeight: .infinity)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(fitCard))
    }
}

struct LastView: View {
    @Environment(\.widgetFamily) var family
    let e: FitEntry
    var body: some View {
        if let s = e.s {
            if family == .systemMedium {
                HStack(spacing: 12) {
                    LastMain(s: s, now: e.date)
                    LastSide(s: s)
                }
            } else {
                LastMain(s: s, now: e.date)
            }
        } else {
            FitEmpty(symbol: "trophy.fill")
        }
    }
}

// ═════════ 11. Quick actions (medium) ═════════
// These work even before the app has saved a summary: they are plain links and App Intents.

struct FitTile: View {
    let symbol: String
    let text: String
    let color: Color
    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: symbol).font(.system(size: 20, weight: .bold)).foregroundColor(color)
            Text(text).font(.system(size: 12, weight: .semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(fitCard))
    }
}

struct FitWaterTile: View {
    let ml: Int
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: FitWaterIntent(ml: ml)) {
                FitTile(symbol: "drop.fill", text: "+\(ml) ml", color: fitTeal)
            }
            .buttonStyle(.plain)
        } else {
            Link(destination: fitURL("water:\(ml)")) {
                FitTile(symbol: "drop.fill", text: "+\(ml) ml", color: fitTeal)
            }
        }
    }
}

struct QuickView: View {
    let e: FitEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                FitHeader(symbol: "bolt.fill", title: FitShared.hint() ?? "Fit Note", color: fitRed)
                Spacer(minLength: 4)
                if let s = e.s {
                    FitNote(text: "Water " + s.text(s.water))
                }
            }
            HStack(spacing: 8) {
                Link(destination: fitURL("start")) {
                    FitTile(symbol: "play.fill", text: "Start", color: fitRed)
                }
                FitWaterTile(ml: e.s?.glassMl ?? FitShared.glassMl)
                Link(destination: fitURL("open:body")) {
                    FitTile(symbol: "scalemass.fill", text: "Weight", color: fitPurple)
                }
                Link(destination: fitURL("open:diet")) {
                    FitTile(symbol: "fork.knife", text: "Diet", color: fitGreen)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// ═════════ widget definitions ═════════

func fitConfig<V: View>(_ kind: String, _ name: String, _ desc: String, _ fams: [WidgetFamily],
                        url: @escaping (FitSummary?, WidgetFamily) -> String,
                        @ViewBuilder _ view: @escaping (FitEntry) -> V) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: FitProvider()) { e in
        FitFrame(s: e.s, url: url, content: view(e))
    }
    .configurationDisplayName(name)
    .description(desc)
    .supportedFamilies(fams)
}

let fitLockFamilies: [WidgetFamily] = [.accessoryCircular, .accessoryRectangular, .accessoryInline]

struct RingsWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitRings", "Today", "Move, workout, steps and water for today. The large size adds your week, next workout and food.",
                  [.systemSmall, .systemMedium, .systemLarge] + fitLockFamilies,
                  url: { _, _ in "open:today" }) { RingsView(e: $0) }
    }
}

struct NextWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitNext", "Next workout", "Your next plan day, with a Start button.",
                  [.systemSmall, .systemMedium] + fitLockFamilies,
                  url: { _, family in family == .systemSmall || family == .accessoryCircular ? "start" : "open:workout" }) { NextView(e: $0) }
    }
}

struct ActiveWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitActive", "Workout in progress", "The exercise you are on, sets done and the workout clock, with a Set done button.",
                  [.systemSmall, .systemMedium] + fitLockFamilies,
                  url: { s, family in s != nil && s?.active == nil && family == .systemSmall ? "start" : "open:workout" }) { ActiveView(e: $0) }
    }
}

struct RestWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitRest", "Rest timer", "Counts down your rest between sets.",
                  [.systemSmall] + fitLockFamilies,
                  url: { _, _ in "open:workout" }) { RestView(e: $0) }
    }
}

struct WaterWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitWater", "Water", "Today's water, with a quick + button.",
                  [.systemSmall] + fitLockFamilies,
                  url: { _, _ in "open:water" }) { WaterView(e: $0) }
    }
}

struct StepsWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitSteps", "Steps", "Today's steps against your goal, with the distance.",
                  [.systemSmall] + fitLockFamilies,
                  url: { _, _ in "open:steps" }) { StepsView(e: $0) }
    }
}

struct StreakWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitStreak", "Streak", "Your streak and this week, Monday to Sunday.",
                  [.systemSmall, .systemMedium] + fitLockFamilies,
                  url: { _, _ in "open:progress" }) { StreakView(e: $0) }
    }
}

struct WeightWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitWeight", "Weight trend", "Your body weight and how it is moving.",
                  [.systemSmall, .systemMedium],
                  url: { _, _ in "open:body" }) { WeightView(e: $0) }
    }
}

struct FoodWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitFood", "Calories", "Calories and protein eaten today, and your next meal.",
                  [.systemSmall, .systemMedium] + fitLockFamilies,
                  url: { _, _ in "open:diet" }) { FoodView(e: $0) }
    }
}

struct LastWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitLast", "Last workout", "Your most recent workout and the personal records of this week.",
                  [.systemSmall, .systemMedium],
                  url: { _, _ in "open:progress" }) { LastView(e: $0) }
    }
}

struct QuickWidget: Widget {
    var body: some WidgetConfiguration {
        fitConfig("FitQuick", "Quick actions", "Start a workout, add water, log your weight or open your diet with one tap.",
                  [.systemMedium],
                  url: { _, _ in "open:today" }) { QuickView(e: $0) }
    }
}

@main
struct FitWidgets: WidgetBundle {
    var body: some Widget {
        RingsWidget()
        NextWidget()
        ActiveWidget()
        RestWidget()
        WaterWidget()
        StepsWidget()
        FitHomeMore().body
        FitMoreWidgets().body
    }
}

/// second group of home-screen widgets (a bundle body holds a limited number of entries)
struct FitHomeMore: WidgetBundle {
    var body: some Widget {
        StreakWidget()
        WeightWidget()
        FoodWidget()
        LastWidget()
        QuickWidget()
    }
}

/// third group: the parts that need a newer iOS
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
