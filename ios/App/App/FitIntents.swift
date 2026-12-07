import AppIntents
import Foundation
import WidgetKit

// Siri, Shortcuts, Back Tap and the Action Button: "Start workout", "Log weight", "Log water".
// Each one queues an action from docs/NATIVE-CONTRACT.md §3; the web app applies it the next time it runs
// (at once when the app is open). Only "Start workout" opens the app.

@available(iOS 16.0, *)
struct StartWorkoutIntent: AppIntent {
    static var title: LocalizedStringResource = "Start workout"
    static var description = IntentDescription("Opens Fit Note and starts your next workout.")
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        FitShared.enqueue("start")
        return .result()
    }
}

@available(iOS 16.0, *)
struct LogWeightIntent: AppIntent {
    static var title: LocalizedStringResource = "Log weight"
    static var description = IntentDescription("Saves your body weight (in kg) in Fit Note without opening the app.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Weight (kg)", requestValueDialog: IntentDialog("What is your weight in kilograms?"))
    var kg: Double

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard kg >= 20, kg <= 400 else {
            throw $kg.needsValueError("Please say a weight between 20 and 400 kg.")
        }
        let text = FitShared.number(kg)
        FitShared.enqueue("weight:" + text)
        return .result(dialog: IntentDialog("Saved \(text) kg"))
    }
}

@available(iOS 16.0, *)
struct LogWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "Log water"
    static var description = IntentDescription("Adds water (in ml) in Fit Note without opening the app.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Amount (ml)", default: 250)
    var ml: Int

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard ml > 0, ml <= 5000 else {
            throw $ml.needsValueError("Please say an amount between 1 and 5000 ml.")
        }
        FitShared.logWater(ml)
        WidgetCenter.shared.reloadAllTimelines()
        return .result(dialog: IntentDialog("Added \(ml) ml of water"))
    }
}

/// Shows up by itself in the Shortcuts app and Siri: no setup needed.
@available(iOS 16.0, *)
struct FitShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartWorkoutIntent(),
            phrases: [
                "Start a workout in \(.applicationName)",
                "Start workout in \(.applicationName)",
                "\(.applicationName) workout",
            ],
            shortTitle: "Start workout",
            systemImageName: "dumbbell.fill"
        )
        AppShortcut(
            intent: LogWeightIntent(),
            phrases: [
                "Log weight in \(.applicationName)",
                "Log my body weight in \(.applicationName)",
                "\(.applicationName) weight",
            ],
            shortTitle: "Log weight",
            systemImageName: "scalemass.fill"
        )
        AppShortcut(
            intent: LogWaterIntent(),
            phrases: [
                "Log water in \(.applicationName)",
                "Add water in \(.applicationName)",
                "\(.applicationName) water",
            ],
            shortTitle: "Log water",
            systemImageName: "drop.fill"
        )
    }
}
