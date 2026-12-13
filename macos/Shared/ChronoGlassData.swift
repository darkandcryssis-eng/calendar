import Foundation

/// One planned block of the day, exactly as the web app stores it.
struct DayEvent: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let note: String?
    let startMin: Int
    let endMin: Int
    let themeId: String
    let category: String?

    var displayTitle: String {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { return t }
        return (category?.isEmpty == false ? category! : "Без названия")
    }
}

/// What the widget reads: today's neighbourhood of days.
struct WidgetSnapshot: Codable {
    var updatedAt: Date
    var days: [String: [DayEvent]]
}

/// The part of the web app's saved state the native side cares about.
struct StoredState: Decodable {
    var eventsByDate: [String: [DayEvent]]?
}

/// Files shared between the app and the widget. The widget is sandboxed and reads this
/// folder through a read-only temporary exception, so no App Group (and no Apple team) is needed.
enum SharedStore {
    static var realHome: URL {
        if let pw = getpwuid(getuid()), let dir = pw.pointee.pw_dir {
            return URL(fileURLWithPath: String(cString: dir), isDirectory: true)
        }
        return FileManager.default.homeDirectoryForCurrentUser
    }

    static var folder: URL { realHome.appendingPathComponent("Library/Application Support/ChronoGlass", isDirectory: true) }
    static var stateFile: URL { folder.appendingPathComponent("state.json") }
    static var widgetFile: URL { folder.appendingPathComponent("widget.json") }

    static func loadSnapshot() -> WidgetSnapshot? {
        guard let data = try? Data(contentsOf: widgetFile) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(WidgetSnapshot.self, from: data)
    }

    static func makeSnapshot(fromStateJSON json: String, now: Date = Date()) -> WidgetSnapshot? {
        guard let data = json.data(using: .utf8),
              let state = try? JSONDecoder().decode(StoredState.self, from: data) else { return nil }
        let all = state.eventsByDate ?? [:]
        var days: [String: [DayEvent]] = [:]
        let cal = Calendar.current
        for offset in -1...14 {
            guard let date = cal.date(byAdding: .day, value: offset, to: now) else { continue }
            let key = DayMath.key(for: date)
            if let list = all[key], !list.isEmpty { days[key] = list.sorted { $0.startMin < $1.startMin } }
        }
        return WidgetSnapshot(updatedAt: now, days: days)
    }

    static func write(snapshot: WidgetSnapshot) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try encoder.encode(snapshot).write(to: widgetFile, options: .atomic)
    }
}

/// Day maths shared by the app and the widget (the web app's day runs 08:00 → 00:00).
enum DayMath {
    static let dayStart = 8 * 60
    static let dayEnd = 24 * 60

    static func key(for date: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 2000, c.month ?? 1, c.day ?? 1)
    }

    static func minuteOfDay(_ date: Date) -> Int {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return (c.hour ?? 0) * 60 + (c.minute ?? 0)
    }

    static func date(at minute: Int, on day: Date) -> Date {
        let start = Calendar.current.startOfDay(for: day)
        return start.addingTimeInterval(TimeInterval(minute * 60))
    }

    /// Merged busy intervals clamped to the visible day.
    static func busy(_ events: [DayEvent]) -> [(Int, Int)] {
        let parts = events
            .map { (max(dayStart, min(dayEnd, $0.startMin)), max(dayStart, min(dayEnd, $0.endMin))) }
            .filter { $0.1 > $0.0 }
            .sorted { $0.0 < $1.0 }
        var merged: [(Int, Int)] = []
        for p in parts {
            if let last = merged.last, p.0 <= last.1 { merged[merged.count - 1].1 = max(last.1, p.1) }
            else { merged.append(p) }
        }
        return merged
    }

    static func freeWindows(_ events: [DayEvent], from: Int = dayStart) -> [(Int, Int)] {
        var out: [(Int, Int)] = []
        var cursor = max(dayStart, from)
        for b in busy(events) {
            if b.1 <= cursor { continue }
            if b.0 > cursor { out.append((cursor, b.0)) }
            cursor = max(cursor, b.1)
        }
        if cursor < dayEnd { out.append((cursor, dayEnd)) }
        return out
    }

    static func freeMinutes(_ events: [DayEvent], from: Int = dayStart) -> Int {
        freeWindows(events, from: from).reduce(0) { $0 + ($1.1 - $1.0) }
    }

    static func time(_ m: Int) -> String {
        if m >= dayEnd { return "00:00" }
        return String(format: "%d:%02d", m / 60, m % 60)
    }

    static func duration(_ m: Int) -> String {
        let h = m / 60, mm = m % 60
        if h == 0 { return "\(mm) мин" }
        if mm == 0 { return "\(h) ч" }
        return "\(h) ч \(String(format: "%02d", mm)) мин"
    }

    static func plural(_ n: Int, _ one: String, _ few: String, _ many: String) -> String {
        let a = abs(n) % 100, b = a % 10
        if a > 10 && a < 20 { return many }
        if b > 1 && b < 5 { return few }
        if b == 1 { return one }
        return many
    }
}
