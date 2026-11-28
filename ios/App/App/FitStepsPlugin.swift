import Capacitor
import CoreMotion
import Foundation

/// Step counting from the phone itself (CMPedometer). See docs/NATIVE-CONTRACT.md §4b.
/// Apple Watch steps arrive through Apple Health: when FitHealth is connected, today() prefers that total.
/// Fail-soft everywhere: no sensor or no permission means available:false / granted:false, never a crash.
/// JavaScript name: FitSteps
@objc(FitStepsPlugin)
public class FitStepsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FitStepsPlugin"
    public let jsName = "FitSteps"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "today", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private let pedometer = CMPedometer()
    private let lock = NSLock()
    private var live = false
    private var sessionSteps = 0
    private var sessionDistance: Double? = nil
    private var lastEvent = Date.distantPast

    private static var hasSensor: Bool { CMPedometer.isStepCountingAvailable() }

    private static var denied: Bool {
        let status = CMPedometer.authorizationStatus()
        return status == .denied || status == .restricted
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": FitStepsPlugin.hasSensor])
    }

    /// Shows the "Motion & Fitness" question the first time (iOS asks when the first query runs).
    @objc func requestAccess(_ call: CAPPluginCall) {
        guard FitStepsPlugin.hasSensor else {
            call.resolve(["granted": false])
            return
        }
        switch CMPedometer.authorizationStatus() {
        case .authorized:
            call.resolve(["granted": true])
        case .denied, .restricted:
            call.resolve(["granted": false])
        default:
            let now = Date()
            pedometer.queryPedometerData(from: Calendar.current.startOfDay(for: now), to: now) { _, error in
                call.resolve(["granted": error == nil && CMPedometer.authorizationStatus() == .authorized])
            }
        }
    }

    /// Steps since local midnight. Health total when connected (iPhone + Apple Watch), else the phone's pedometer.
    @objc func today(_ call: CAPPluginCall) {
        let finish: ([String: Any]) -> Void = { fromPhone in
            FitHealthPlugin.stepsToday { healthSteps in
                var out = fromPhone
                if let h = healthSteps {
                    out["steps"] = Int(h)
                    out["source"] = "health"
                }
                call.resolve(out)
            }
        }
        let empty: [String: Any] = ["steps": 0, "source": "pedometer"]
        guard FitStepsPlugin.hasSensor, !FitStepsPlugin.denied else {
            finish(empty)
            return
        }
        let now = Date()
        pedometer.queryPedometerData(from: Calendar.current.startOfDay(for: now), to: now) { data, _ in
            var out = empty
            if let d = data {
                out["steps"] = d.numberOfSteps.intValue
                if let m = d.distance?.doubleValue, m.isFinite { out["distanceM"] = m.rounded() }
                if let f = d.floorsAscended?.intValue { out["floors"] = f }
            }
            finish(out)
        }
    }

    /// Begin a live session (a walk or run). Emits "steps" events, counted since this call.
    @objc func start(_ call: CAPPluginCall) {
        guard FitStepsPlugin.hasSensor, !FitStepsPlugin.denied else {
            call.resolve(["ok": false])
            return
        }
        lock.lock()
        let wasLive = live
        live = true
        sessionSteps = 0
        sessionDistance = nil
        lastEvent = Date.distantPast
        lock.unlock()
        if wasLive { pedometer.stopUpdates() }

        pedometer.startUpdates(from: Date()) { [weak self] data, error in
            guard let self = self, let d = data, error == nil else { return }
            let steps = d.numberOfSteps.intValue
            let distance = d.distance?.doubleValue
            var event: [String: Any] = ["steps": steps]
            if let m = distance, m.isFinite { event["distanceM"] = m.rounded() }
            // CMPedometer gives steps per second; the app shows steps per minute
            if let c = d.currentCadence?.doubleValue, c.isFinite, c > 0 { event["cadence"] = (c * 60).rounded() }

            self.lock.lock()
            let stillLive = self.live
            let now = Date()
            let due = now.timeIntervalSince(self.lastEvent) >= 1
            if stillLive {
                self.sessionSteps = steps
                if let m = distance, m.isFinite { self.sessionDistance = m }
                if due { self.lastEvent = now }
            }
            self.lock.unlock()

            if stillLive && due {
                self.notifyListeners("steps", data: event)
            }
        }
        call.resolve(["ok": true])
    }

    /// End the session and return its totals.
    @objc func stop(_ call: CAPPluginCall) {
        lock.lock()
        let wasLive = live
        live = false
        let steps = sessionSteps
        let distance = sessionDistance
        sessionSteps = 0
        sessionDistance = nil
        lock.unlock()
        if wasLive { pedometer.stopUpdates() }
        var out: [String: Any] = ["steps": steps]
        if let m = distance { out["distanceM"] = m.rounded() }
        call.resolve(out)
    }
}
