import Capacitor
import Foundation
import HealthKit

/// Apple Health (HealthKit). See docs/NATIVE-CONTRACT.md §4. Fully optional:
/// without the HealthKit capability (most sideloaded builds) every method answers
/// "not available" and nothing crashes.
/// JavaScript name: FitHealth
@objc(FitHealthPlugin)
public class FitHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FitHealthPlugin"
    public let jsName = "FitHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readToday", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeWorkout", returnType: CAPPluginReturnPromise),
    ]

    /// Was this install signed with the HealthKit capability?
    /// Read from the signing profile; the simulator and App Store builds have no profile, there we just try.
    private static let entitled: Bool = {
        guard let ent = FitShared.profileEntitlements() else { return true }
        if let on = ent["com.apple.developer.healthkit"] as? Bool { return on }
        if let on = ent["com.apple.developer.healthkit"] as? NSNumber { return on.boolValue }
        return false
    }()

    static var usable: Bool {
        HKHealthStore.isHealthDataAvailable() && entitled
    }

    /// set once the user has been through the Health permission sheet
    static let connectedKey = "fit.health.connected"
    private static let sharedStore = HKHealthStore()
    static var connected: Bool { usable && UserDefaults.standard.bool(forKey: connectedKey) }

    /// Today's steps from Apple Health (iPhone + Apple Watch, merged by iOS). nil when Health is not
    /// connected, reading is not allowed, or there is no data. Used by FitStepsPlugin.
    static func stepsToday(_ completion: @escaping (Double?) -> Void) {
        guard connected, let type = HKObjectType.quantityType(forIdentifier: .stepCount) else {
            completion(nil)
            return
        }
        let now = Date()
        let predicate = HKQuery.predicateForSamples(withStart: Calendar.current.startOfDay(for: now), end: now, options: .strictStartDate)
        let query = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: predicate, options: .cumulativeSum) { _, stats, _ in
            let v = stats?.sumQuantity()?.doubleValue(for: HKUnit.count())
            if let v = v, v.isFinite, v > 0 {
                completion(v.rounded())
            } else {
                completion(nil)
            }
        }
        sharedStore.execute(query)
    }

    private lazy var store = HKHealthStore()

    private func quantity(_ id: HKQuantityTypeIdentifier) -> HKQuantityType? {
        HKObjectType.quantityType(forIdentifier: id)
    }

    private var readTypes: Set<HKObjectType> {
        var set = Set<HKObjectType>()
        let ids: [HKQuantityTypeIdentifier] = [.stepCount, .activeEnergyBurned, .bodyMass, .restingHeartRate]
        for id in ids {
            if let t = quantity(id) { set.insert(t) }
        }
        return set
    }

    private var shareTypes: Set<HKSampleType> {
        var set = Set<HKSampleType>()
        set.insert(HKObjectType.workoutType())
        if let t = quantity(.activeEnergyBurned) { set.insert(t) }
        return set
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": FitHealthPlugin.usable])
    }

    /// Shows Apple's permission sheet. iOS never tells an app whether reading was allowed,
    /// so "granted" means the sheet was completed without an error.
    @objc func requestAccess(_ call: CAPPluginCall) {
        guard FitHealthPlugin.usable else {
            call.resolve(["granted": false])
            return
        }
        store.requestAuthorization(toShare: shareTypes, read: readTypes) { ok, error in
            let granted = ok && error == nil
            if granted { UserDefaults.standard.set(true, forKey: FitHealthPlugin.connectedKey) }
            call.resolve(["granted": granted])
        }
    }

    /// Steps and active energy since midnight, today's latest body weight, the latest resting heart rate (7 days).
    /// Fields that are missing or not allowed are simply left out.
    @objc func readToday(_ call: CAPPluginCall) {
        guard FitHealthPlugin.usable else {
            call.resolve([:])
            return
        }
        let now = Date()
        let dayStart = Calendar.current.startOfDay(for: now)
        let today = HKQuery.predicateForSamples(withStart: dayStart, end: now, options: .strictStartDate)
        let week = HKQuery.predicateForSamples(withStart: now.addingTimeInterval(-7 * 86_400), end: now, options: [])

        let box = FitHealthBox()
        let group = DispatchGroup()

        func sum(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ key: String) {
            guard let type = quantity(id) else { return }
            group.enter()
            let q = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: today, options: .cumulativeSum) { _, stats, _ in
                if let v = stats?.sumQuantity()?.doubleValue(for: unit), v.isFinite {
                    box.set(key, v.rounded())
                }
                group.leave()
            }
            store.execute(q)
        }

        func latest(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ key: String, _ predicate: NSPredicate) {
            guard let type = quantity(id) else { return }
            group.enter()
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let q = HKSampleQuery(sampleType: type, predicate: predicate, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
                if let s = samples?.first as? HKQuantitySample {
                    let v = s.quantity.doubleValue(for: unit)
                    if v.isFinite {
                        box.set(key, (v * 10).rounded() / 10)
                    }
                }
                group.leave()
            }
            store.execute(q)
        }

        sum(.stepCount, HKUnit.count(), "steps")
        sum(.activeEnergyBurned, HKUnit.kilocalorie(), "activeKcal")
        latest(.bodyMass, HKUnit.gramUnit(with: .kilo), "weightKg", today)
        latest(.restingHeartRate, HKUnit.count().unitDivided(by: HKUnit.minute()), "restingHr", week)

        group.notify(queue: .main) {
            call.resolve(box.snapshot())
        }
    }

    /// Saves a finished workout to Apple Health. start / end = epoch milliseconds.
    @objc func writeWorkout(_ call: CAPPluginCall) {
        guard FitHealthPlugin.usable,
              let startMs = call.getDouble("start"), let endMs = call.getDouble("end"),
              startMs.isFinite, endMs.isFinite, startMs > 0, endMs > startMs, endMs - startMs <= 86_400_000 else {
            call.resolve(["ok": false])
            return
        }
        let start = Date(timeIntervalSince1970: startMs / 1000)
        let end = Date(timeIntervalSince1970: endMs / 1000)
        let kcalRaw = call.getDouble("kcal") ?? 0
        let kcal = kcalRaw.isFinite ? max(0, min(20_000, kcalRaw)) : 0
        let name = String((call.getString("name") ?? "Workout").prefix(80))
        let cardio = call.getBool("cardio") ?? false

        guard store.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized else {
            call.resolve(["ok": false])
            return
        }

        let config = HKWorkoutConfiguration()
        config.activityType = cardio ? .mixedCardio : .traditionalStrengthTraining
        let builder = HKWorkoutBuilder(healthStore: store, configuration: config, device: nil)
        let energyType = quantity(.activeEnergyBurned)
        let healthStore = store

        builder.beginCollection(withStart: start) { began, _ in
            guard began else {
                call.resolve(["ok": false])
                return
            }
            let finish = {
                builder.endCollection(withEnd: end) { ended, _ in
                    guard ended else {
                        call.resolve(["ok": false])
                        return
                    }
                    builder.finishWorkout { workout, _ in
                        call.resolve(["ok": workout != nil])
                    }
                }
            }
            let addMetadata = {
                builder.addMetadata([HKMetadataKeyWorkoutBrandName: name]) { _, _ in
                    finish()
                }
            }
            if kcal > 0, let type = energyType, healthStore.authorizationStatus(for: type) == .sharingAuthorized {
                let sample = HKQuantitySample(type: type, quantity: HKQuantity(unit: HKUnit.kilocalorie(), doubleValue: kcal), start: start, end: end)
                builder.add([sample]) { _, _ in
                    addMetadata()
                }
            } else {
                addMetadata()
            }
        }
    }
}

/// Collects the answers of the Health queries (they arrive on background threads).
final class FitHealthBox: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Any] = [:]

    func set(_ key: String, _ value: Double) {
        lock.lock()
        values[key] = value
        lock.unlock()
    }

    func snapshot() -> [String: Any] {
        lock.lock()
        let copy = values
        lock.unlock()
        return copy
    }
}
