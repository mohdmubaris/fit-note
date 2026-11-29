import Foundation

// summary.json, read tolerantly (docs/NATIVE-CONTRACT.md §2 and §2b).
// Every field is optional and read on its own: one bad or missing field never blanks a widget.
// Widget extension only.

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

    /// a string with the spaces around it removed, nil when empty
    func text(_ name: String) -> String? {
        guard let s = str(name) else { return nil }
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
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

func fitNum(_ v: Double) -> String {
    if v == v.rounded() { return String(Int(v)) }
    return String(format: "%.1f", v)
}

/// 6240 -> "6,240" (whole numbers, grouped the way the phone's region does it)
func fitGroup(_ v: Double) -> String {
    let f = NumberFormatter()
    f.numberStyle = .decimal
    f.maximumFractionDigits = 0
    return f.string(from: NSNumber(value: v.rounded())) ?? fitNum(v.rounded())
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
        name = c.text("name") ?? "Workout"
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
        unit = c.text("unit") ?? "kg"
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

/// calories (and protein, grams) eaten today against the target
struct FitFood {
    var kcal: Double = 0
    var goal: Double = 0
    var protein: Double? = nil
    var proteinGoal: Double? = nil
    var pct: Double { goal > 0 ? min(1, max(0, kcal / goal)) : 0 }
    var proteinPct: Double {
        guard let p = protein, let g = proteinGoal, g > 0 else { return 0 }
        return min(1, max(0, p / g))
    }
}

extension FitFood: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        kcal = max(0, c.num("kcal") ?? 0)
        goal = max(0, c.num("goal") ?? 0)
        if let p = c.num("protein") { protein = max(0, p) }
        if let g = c.num("proteinGoal") { proteinGoal = max(0, g) }
    }
}

/// the next meal of the active diet that is not ticked yet
struct FitMeal {
    var name: String = "Next meal"
    var text: String = ""
    var kcal: Double? = nil
}

extension FitMeal: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        name = c.text("name") ?? "Next meal"
        text = c.text("text") ?? ""
        if let k = c.num("kcal"), k > 0 { kcal = k }
    }
}

/// the workout in progress
struct FitActive {
    var name: String = "Workout"
    var exercise: String = ""
    var setsDone: Int = 0
    var setsTotal: Int = 0
    /// start of the workout clock (already shifted for pauses); nil when the clock was never started
    var startedAt: Date? = nil
    var paused: Bool = false
    var pct: Double { setsTotal > 0 ? min(1, max(0, Double(setsDone) / Double(setsTotal))) : 0 }
    /// "5 of 18 sets"
    var setsText: String {
        if setsTotal > 0 { return "\(setsDone) of \(setsTotal) sets" }
        return setsDone == 1 ? "1 set done" : "\(setsDone) sets done"
    }
    /// "5/18"
    var setsShort: String {
        setsTotal > 0 ? "\(setsDone)/\(setsTotal)" : "\(setsDone)"
    }
}

extension FitActive: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        name = c.text("name") ?? "Workout"
        exercise = c.text("exercise") ?? ""
        setsDone = max(0, min(9999, c.int("setsDone") ?? 0))
        setsTotal = max(0, min(9999, c.int("setsTotal") ?? 0))
        if let ms = c.num("startedAt"), ms > 0 {
            startedAt = Date(timeIntervalSince1970: ms / 1000)
        }
        paused = c.bool("paused") ?? false
    }
}

/// the most recent finished workout
struct FitLast {
    var name: String = "Workout"
    var date: String? = nil
    var minutes: Int? = nil
    var volume: Double? = nil
    var unit: String = "kg"
}

extension FitLast: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        name = c.text("name") ?? "Workout"
        date = c.text("date")
        if let m = c.int("minutes"), m > 0 { minutes = m }
        if let v = c.num("volume"), v > 0 { volume = v }
        unit = c.text("unit") ?? "kg"
    }
}

/// walked / run today
struct FitDistance {
    var value: Double = 0
    var unit: String = "km"
}

extension FitDistance: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        value = max(0, c.num("value") ?? 0)
        unit = c.text("unit") ?? "km"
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
    // summary v2 (§2b)
    var food: FitFood? = nil
    var meal: FitMeal? = nil
    var active: FitActive? = nil
    var last: FitLast? = nil
    var prsWeek: Int? = nil
    var bmi: Double? = nil
    var distance: FitDistance? = nil
}

extension FitSummary: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: FitKey.self)
        date = c.text("date")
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
        food = c.obj("food", FitFood.self)
        meal = c.obj("meal", FitMeal.self)
        active = c.obj("active", FitActive.self)
        last = c.obj("last", FitLast.self)
        if let p = c.int("prsWeek") { prsWeek = max(0, p) }
        if let b = c.num("bmi"), b > 0, b < 200 { bmi = b }
        distance = c.obj("distance", FitDistance.self)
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
        s.food = FitFood(kcal: 1450, goal: 2200, protein: 96, proteinGoal: 140)
        s.meal = FitMeal(name: "Lunch", text: "Rice, chicken, salad", kcal: 620)
        s.active = FitActive(name: "Push day", exercise: "Bench Press", setsDone: 5, setsTotal: 18, startedAt: Date().addingTimeInterval(-754), paused: false)
        s.last = FitLast(name: "Pull day", date: nil, minutes: 52, volume: 8400, unit: "kg")
        s.prsWeek = 2
        s.bmi = 24.1
        s.distance = FitDistance(value: 4.2, unit: "km")
        return s
    }()

    /// What the app last saved, adjusted for the moment it is shown: on a new day the daily numbers
    /// start at zero, and water logged from a widget is shown before the app has run.
    static func load(at moment: Date = Date()) -> FitSummary? {
        guard let json = FitShared.summaryJSON(), let data = json.data(using: .utf8),
              var s = try? JSONDecoder().decode(FitSummary.self, from: data) else { return nil }
        let day = FitShared.day(moment)
        if let d = s.date, d != day {
            s.move?.value = 0
            s.workout?.value = 0
            s.steps?.value = 0
            s.water?.value = 0
            s.food?.kcal = 0
            if s.food?.protein != nil { s.food?.protein = 0 }
            s.distance?.value = 0
        }
        // water logged from a widget today, not yet added by the app
        if day == FitShared.today() {
            let pending = FitShared.pendingWater()
            if pending > 0 {
                var w = s.water ?? FitRing(value: 0, goal: 2000, unit: "ml")
                if w.unit.isEmpty || w.unit.lowercased() == "ml" {
                    w.value += Double(pending)
                    s.water = w
                }
            }
        }
        return s
    }

    /// "220 / 400 kcal", or dots when numbers are hidden
    func text(_ ring: FitRing?) -> String {
        guard let r = ring else { return "–" }
        if hideNumbers { return fitHidden }
        let unit = r.unit.isEmpty ? "" : " " + r.unit
        if r.goal > 0 { return fitGroup(r.value) + " / " + fitGroup(r.goal) + unit }
        return fitGroup(r.value) + unit
    }

    /// "6,240", or dots when numbers are hidden
    func value(_ ring: FitRing?) -> String {
        guard let r = ring else { return "–" }
        return hideNumbers ? fitHidden : fitGroup(r.value)
    }

    func percent(_ ring: FitRing?) -> String {
        guard let r = ring else { return "–" }
        return "\(Int((r.pct * 100).rounded()))%"
    }

    /// "4.2 km", nil when unknown or hidden
    var distanceText: String? {
        guard !hideNumbers, let d = distance, d.value > 0 else { return nil }
        return fitNum((d.value * 10).rounded() / 10) + " " + d.unit
    }

    /// "1,450 / 2,200 kcal"
    var foodText: String {
        guard let f = food else { return "–" }
        if hideNumbers { return fitHidden }
        if f.goal > 0 { return fitGroup(f.kcal) + " / " + fitGroup(f.goal) + " kcal" }
        return fitGroup(f.kcal) + " kcal"
    }

    /// "Protein 96 / 140 g", nil when the app sent no protein
    var proteinText: String? {
        guard let f = food, let p = f.protein else { return nil }
        if hideNumbers { return "Protein " + fitHidden }
        if let g = f.proteinGoal, g > 0 { return "Protein " + fitGroup(p) + " / " + fitGroup(g) + " g" }
        return "Protein " + fitGroup(p) + " g"
    }

    /// "6 exercises · 40 min"
    var nextDetail: String {
        var parts: [String] = []
        if let n = next {
            if let x = n.exercises, x > 0 { parts.append("\(x) exercise\(x == 1 ? "" : "s")") }
            if let m = n.minutes, m > 0 { parts.append("\(m) min") }
        }
        return parts.joined(separator: " · ")
    }

    var weekText: String {
        weekTarget > 0 ? "\(weekDone) of \(weekTarget) workouts this week" : "\(weekDone) workouts this week"
    }

    var streakText: String {
        streak == 1 ? "1 day streak" : "\(streak) days in a row"
    }

    /// the rest that is still running at this moment of the timeline
    func activeRest(at date: Date) -> FitRest? {
        guard let r = rest, r.endsAt > date else { return nil }
        return r
    }
}

let fitHidden = "•••"

/// "2026-11-27" -> "Today", "Yesterday", or "Fri 27 Nov"
func fitDayLabel(_ ymd: String?, now: Date) -> String? {
    guard let ymd = ymd else { return nil }
    let parse = DateFormatter()
    parse.calendar = Calendar(identifier: .gregorian)
    parse.locale = Locale(identifier: "en_US_POSIX")
    parse.dateFormat = "yyyy-MM-dd"
    guard let date = parse.date(from: String(ymd.prefix(10))) else { return nil }
    let cal = Calendar.current
    let days = cal.dateComponents([.day], from: cal.startOfDay(for: date), to: cal.startOfDay(for: now)).day ?? 0
    if days == 0 { return "Today" }
    if days == 1 { return "Yesterday" }
    if days > 1 && days < 7 { return "\(days) days ago" }
    let out = DateFormatter()
    out.dateFormat = "EEE d MMM"
    return out.string(from: date)
}
