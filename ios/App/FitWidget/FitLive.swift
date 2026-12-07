import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// Live Activities: every timer the app runs, on the Lock Screen and in the Dynamic Island,
// plus the iOS 18 Control Center buttons. One activity per id ("rest", "workout", "interval");
// see docs/NATIVE-CONTRACT.md §1b. Widget extension only.

func fitHexColor(_ hex: String) -> Color {
    var h = hex.trimmingCharacters(in: .whitespaces)
    if h.hasPrefix("#") { h.removeFirst() }
    guard h.count == 6, let v = UInt64(h, radix: 16) else { return fitRed }
    return Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
}

/// where a tap on the activity leads: the workout for rest and the clock, just the app for an interval
func fitTimerURL(_ id: String) -> URL {
    if id == "interval" {
        return URL(string: "fitnote://open") ?? fitURL("open:today")
    }
    return fitURL("open:workout")
}

extension View {
    /// digits roll smoothly when they change (iOS 17+)
    @ViewBuilder func fitRolling(down: Bool = false) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            self.contentTransition(.numericText(countsDown: down))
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

    var status: String {
        if !subtitle.isEmpty { return subtitle }
        if paused { return "Paused" }
        if id == "workout" { return "Workout clock" }
        if id == "interval" { return "Interval" }
        return "Rest"
    }

    var running: Bool { isCountdown || isCountUp }

    /// The countdown has reached zero: either the app said so, or the system marked the activity
    /// stale at its end time while the app could not update it.
    func over(_ stale: Bool) -> Bool {
        if done { return true }
        return stale && mode != "up" && !paused && endsAt != nil
    }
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

/// what stands for the timer in a small space: a check mark when it is over, else the emoji or the symbol
@available(iOS 16.2, *)
struct FitTimerBadge: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var size: CGFloat = 15
    var body: some View {
        if over {
            FitTimerGlyph(symbol: "checkmark.circle.fill", color: fitGreen, running: true)
                .font(.system(size: size, weight: .bold))
        } else if !state.emoji.isEmpty && !state.paused {
            Text(state.emoji).font(.system(size: size))
        } else {
            FitTimerGlyph(symbol: state.symbol, color: state.color, running: state.running, variable: state.id == "interval")
                .font(.system(size: size, weight: .bold))
        }
    }
}

/// the time itself: a countdown, a count-up clock, the frozen text while paused, or "Go" / "Done"
@available(iOS 16.2, *)
struct FitTimerClock: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var body: some View {
        if over {
            Text(state.doneLabel)
        } else if state.paused {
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

/// a ring in the activity colour: it empties with a countdown, stays full for a clock, empty while paused,
/// and turns green when the countdown is over
@available(iOS 16.2, *)
struct FitTimerRing: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var width: CGFloat = 5
    var glyph: CGFloat = 0
    var body: some View {
        ZStack {
            if over {
                FitRingShape(value: 1, color: fitGreen, width: width)
                    .padding(width / 2)
            } else if state.isCountdown, let end = state.endsAt {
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
                FitTimerBadge(state: state, over: over, size: glyph)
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

/// rest: −15 / +15 / Skip · workout: Set done / Pause or Resume · interval: Open · over: Open Fit Note
@available(iOS 16.2, *)
struct FitTimerButtons: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    let neutral = Color.white.opacity(0.16)
    var body: some View {
        if over {
            Link(destination: fitTimerURL(state.id)) { FitTimerKey(text: "Open Fit Note", color: neutral) }
        } else if state.id == "interval" {
            Link(destination: fitTimerURL(state.id)) { FitTimerKey(text: "Open", color: neutral) }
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

/// title + what is going on
@available(iOS 16.2, *)
struct FitTimerTitle: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var center = false
    var body: some View {
        VStack(alignment: center ? .center : .leading, spacing: 2) {
            Text(state.heading).font(.subheadline.weight(.semibold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.8)
            Text(over ? state.doneStatus : state.status).font(.caption).foregroundColor(fitDim).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

/// the banner on the Lock Screen (and on phones without a Dynamic Island)
@available(iOS 16.2, *)
struct FitTimerLockView: View {
    let state: FitTimerAttributes.ContentState
    let stale: Bool

    var over: Bool { state.over(stale) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                FitTimerRing(state: state, over: over, width: 5, glyph: 17)
                    .frame(width: 46, height: 46)
                FitTimerTitle(state: state, over: over)
                Spacer(minLength: 4)
                FitTimerClock(state: state, over: over)
                    .font(.system(size: 30, weight: .bold, design: .rounded))
                    .foregroundColor(over ? fitGreen : Color.white)
                    .fitRolling(down: state.mode != "up")
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 112, alignment: .trailing)
            }
            if !over {
                if state.isCountdown, let end = state.endsAt {
                    FitTimerBar(end: end, total: state.total, color: state.color)
                }
                FitTimerButtons(state: state, over: false)
            }
        }
        .padding(16)
        .animation(.easeInOut(duration: 0.35), value: state)
    }
}

/// expanded Dynamic Island, bottom: progress bar for countdowns, then the buttons
@available(iOS 16.2, *)
struct FitTimerIslandBottom: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var body: some View {
        VStack(spacing: 8) {
            if !over, state.isCountdown, let end = state.endsAt {
                FitTimerBar(end: end, total: state.total, color: state.color)
            }
            FitTimerButtons(state: state, over: over)
        }
        .padding(.top, 4)
    }
}

/// expanded Dynamic Island, trailing: the large clock
@available(iOS 16.2, *)
struct FitTimerIslandClock: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var body: some View {
        FitTimerClock(state: state, over: over)
            .font(.system(size: 26, weight: .bold, design: .rounded))
            .foregroundColor(over ? fitGreen : state.color)
            .fitRolling(down: state.mode != "up")
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .multilineTextAlignment(.trailing)
            .frame(width: 92, alignment: .trailing)
            .animation(.easeInOut(duration: 0.35), value: state)
    }
}

/// compact Dynamic Island, trailing: the self-updating time in monospaced digits
@available(iOS 16.2, *)
struct FitTimerCompactClock: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var body: some View {
        if over {
            Text(state.doneLabel)
                .font(.system(size: 14, weight: .bold, design: .rounded))
                .foregroundColor(fitGreen)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        } else {
            FitTimerClock(state: state, over: false)
                .font(.system(size: 14, weight: .semibold, design: .rounded))
                .monospacedDigit()
                .foregroundColor(state.color)
                .fitRolling(down: state.mode != "up")
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .multilineTextAlignment(.trailing)
                .frame(width: state.mode == "up" ? 56 : 46)
        }
    }
}

/// minimal Dynamic Island: a progress ring for countdowns, the symbol for a clock, a check mark when over
@available(iOS 16.2, *)
struct FitTimerMinimal: View {
    let state: FitTimerAttributes.ContentState
    let over: Bool
    var body: some View {
        if !over && state.isCountdown {
            FitTimerRing(state: state, over: false, width: 3, glyph: 0)
        } else {
            FitTimerBadge(state: state, over: over, size: 14)
        }
    }
}

@available(iOS 16.2, *)
struct FitTimerLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FitTimerAttributes.self) { context in
            FitTimerLockView(state: context.state, stale: context.isStale)
                .activityBackgroundTint(Color.black.opacity(0.85))
                .activitySystemActionForegroundColor(Color.white)
                .widgetURL(fitTimerURL(context.state.id))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    FitTimerRing(state: context.state, over: context.state.over(context.isStale), width: 4, glyph: 15)
                        .frame(width: 40, height: 40)
                        .animation(.easeInOut(duration: 0.35), value: context.state)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    FitTimerIslandClock(state: context.state, over: context.state.over(context.isStale))
                }
                DynamicIslandExpandedRegion(.center) {
                    FitTimerTitle(state: context.state, over: context.state.over(context.isStale), center: true)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    FitTimerIslandBottom(state: context.state, over: context.state.over(context.isStale))
                }
            } compactLeading: {
                FitTimerBadge(state: context.state, over: context.state.over(context.isStale), size: 15)
            } compactTrailing: {
                FitTimerCompactClock(state: context.state, over: context.state.over(context.isStale))
            } minimal: {
                FitTimerMinimal(state: context.state, over: context.state.over(context.isStale))
            }
            .widgetURL(fitTimerURL(context.state.id))
            .keylineTint(context.state.over(context.isStale) ? fitGreen : context.state.color)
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
