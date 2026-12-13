import SwiftUI
import WidgetKit

// MARK: - Timeline

struct DayEntry: TimelineEntry {
    let date: Date
    let events: [DayEvent]
    let tomorrowCount: Int
    let hasData: Bool

    var dayKey: String { DayMath.key(for: date) }
    var nowMin: Int { DayMath.minuteOfDay(date) }
    var current: DayEvent? { events.first { $0.startMin <= nowMin && nowMin < $0.endMin } }
    var upcoming: [DayEvent] { events.filter { $0.endMin > nowMin }.sorted { $0.startMin < $1.startMin } }
    var next: DayEvent? { events.filter { $0.startMin > nowMin }.min { $0.startMin < $1.startMin } }
    var freeLeft: Int { DayMath.freeMinutes(events, from: max(DayMath.dayStart, nowMin)) }
    var freeTotal: Int { DayMath.freeMinutes(events) }
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> DayEntry { DayEntry.sample(Date()) }

    func getSnapshot(in context: Context, completion: @escaping (DayEntry) -> Void) {
        let snapshot = SharedStore.loadSnapshot()
        completion(context.isPreview && snapshot == nil ? DayEntry.sample(Date()) : entry(at: Date(), snapshot: snapshot))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<DayEntry>) -> Void) {
        let snapshot = SharedStore.loadSnapshot()
        let now = Date()
        let cal = Calendar.current
        var dates: Set<Date> = [now]
        // Every 5 minutes for the next 3 hours…
        let aligned = cal.date(bySetting: .second, value: 0, of: now) ?? now
        for i in 1...36 { dates.insert(aligned.addingTimeInterval(TimeInterval(i * 300))) }
        // …plus every start and end of today's plans and the next midnight.
        let todays = snapshot?.days[DayMath.key(for: now)] ?? []
        for e in todays {
            for m in [e.startMin, e.endMin] {
                let d = DayMath.date(at: m, on: now)
                if d > now { dates.insert(d) }
            }
        }
        let midnight = cal.startOfDay(for: now).addingTimeInterval(86_400)
        dates.insert(midnight)
        let sorted = dates.filter { $0 <= midnight.addingTimeInterval(1) }.sorted()
        let entries = sorted.map { entry(at: $0, snapshot: snapshot) }
        completion(Timeline(entries: entries, policy: .after(sorted.last ?? now.addingTimeInterval(1800))))
    }

    private func entry(at date: Date, snapshot: WidgetSnapshot?) -> DayEntry {
        let key = DayMath.key(for: date)
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: date) ?? date
        let events = (snapshot?.days[key] ?? []).sorted { $0.startMin < $1.startMin }
        return DayEntry(date: date, events: events, tomorrowCount: snapshot?.days[DayMath.key(for: tomorrow)]?.count ?? 0, hasData: snapshot != nil)
    }
}

extension DayEntry {
    static func sample(_ date: Date) -> DayEntry {
        let now = DayMath.minuteOfDay(date)
        let base = max(DayMath.dayStart, min(now - 30, DayMath.dayEnd - 240)) / 5 * 5
        let events = [
            DayEvent(id: "1", title: "Утренний фокус", note: nil, startMin: base, endMin: base + 55, themeId: "emerald", category: "Глубокий фокус"),
            DayEvent(id: "2", title: "Созвон по проекту", note: nil, startMin: base + 85, endMin: base + 135, themeId: "cyan", category: "Созвон / Встреча"),
            DayEvent(id: "3", title: "Прогулка", note: nil, startMin: base + 170, endMin: base + 220, themeId: "lime", category: "Спорт / Прогулка"),
        ]
        return DayEntry(date: date, events: events, tomorrowCount: 2, hasData: true)
    }
}

// MARK: - Style

enum Palette {
    static func neon(_ id: String) -> Color {
        switch id {
        case "cyan": return Color(hex: 0x00F2C3)
        case "lime": return Color(hex: 0xCCFF00)
        case "yellow": return Color(hex: 0xFFE100)
        case "orange": return Color(hex: 0xFF6200)
        case "crimson": return Color(hex: 0xFF1E5A)
        default: return Color(hex: 0x00F56B)
        }
    }
    static let rose = Color(hex: 0xC24F7A)
    static let roseDark = Color(hex: 0xF08BB0)
    static let free = Color(hex: 0x0D7A4E)
    static let freeDark = Color(hex: 0x4ADE9B)
    static let obsidianTop = Color(hex: 0x15181E)
    static let obsidianBottom = Color(hex: 0x0A0B0E)
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }
}

struct GlassBackground: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        ZStack {
            LinearGradient(colors: scheme == .dark
                           ? [Color(hex: 0x2B2329), Color(hex: 0x1C171D), Color(hex: 0x121014)]
                           : [Color(hex: 0xF7ECF1), Color(hex: 0xE8D6DF), Color(hex: 0xCDB8C4)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            RadialGradient(colors: [Color(hex: 0xFF8A3D, opacity: scheme == .dark ? 0.22 : 0.16), .clear],
                           center: .bottomTrailing, startRadius: 0, endRadius: 260)
            RadialGradient(colors: [Color.white.opacity(scheme == .dark ? 0.05 : 0.55), .clear],
                           center: .topLeading, startRadius: 0, endRadius: 220)
        }
    }
}

// MARK: - Building blocks

struct DayBar: View {
    let events: [DayEvent]
    let nowMin: Int
    var showHours = false
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(spacing: 4) {
            GeometryReader { geo in
                let w = geo.size.width, h = geo.size.height
                let span = CGFloat(DayMath.dayEnd - DayMath.dayStart)
                ZStack(alignment: .leading) {
                    Capsule().fill((scheme == .dark ? Palette.freeDark : Palette.free).opacity(0.18))
                    ForEach(events) { e in
                        let x0 = CGFloat(max(e.startMin, DayMath.dayStart) - DayMath.dayStart) / span * w
                        let x1 = CGFloat(min(e.endMin, DayMath.dayEnd) - DayMath.dayStart) / span * w
                        RoundedRectangle(cornerRadius: h / 2)
                            .fill(Palette.obsidianTop)
                            .overlay(alignment: .bottom) { Rectangle().fill(Palette.neon(e.themeId)).frame(height: max(2, h * 0.28)) }
                            .clipShape(RoundedRectangle(cornerRadius: h / 2))
                            .frame(width: max(3, x1 - x0), height: h)
                            .offset(x: x0)
                    }
                    if nowMin >= DayMath.dayStart && nowMin <= DayMath.dayEnd {
                        let x = CGFloat(nowMin - DayMath.dayStart) / span * w
                        Capsule().fill(Color(hex: 0xE13D68))
                            .frame(width: 2.5, height: h + 6)
                            .offset(x: x - 1.25)
                            .shadow(color: Color(hex: 0xE13D68, opacity: 0.6), radius: 3)
                    }
                }
            }
            if showHours {
                HStack {
                    ForEach(["8", "12", "16", "20", "0"], id: \.self) { label in
                        Text(label).font(.system(size: 9, weight: .semibold, design: .rounded)).foregroundStyle(.secondary)
                        if label != "0" { Spacer() }
                    }
                }
            }
        }
    }
}

struct PinRow: View {
    let event: DayEvent
    let nowMin: Int
    var compact = false

    var body: some View {
        let live = event.startMin <= nowMin && nowMin < event.endMin
        HStack(spacing: 8) {
            Capsule().fill(Palette.neon(event.themeId))
                .frame(width: 4)
                .shadow(color: Palette.neon(event.themeId).opacity(0.8), radius: 4)
            VStack(alignment: .leading, spacing: 1) {
                Text(event.displayTitle)
                    .font(.system(size: compact ? 12 : 13, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                Text("\(DayMath.time(event.startMin)) — \(DayMath.time(event.endMin))")
                    .font(.system(size: 10.5, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.62))
                    .monospacedDigit()
            }
            Spacer(minLength: 4)
            if live {
                Text("сейчас")
                    .font(.system(size: 9, weight: .bold))
                    .textCase(.uppercase)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Capsule().fill(Color(hex: 0xE13D68)))
                    .foregroundStyle(.white)
            } else {
                Text(DayMath.duration(event.endMin - event.startMin))
                    .font(.system(size: 10.5, weight: .semibold, design: .rounded))
                    .foregroundStyle(Palette.neon(event.themeId))
            }
        }
        .padding(.horizontal, 9)
        .padding(.vertical, compact ? 6 : 7)
        .background(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(LinearGradient(colors: [Palette.obsidianTop, Palette.obsidianBottom], startPoint: .top, endPoint: .bottom))
                .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).strokeBorder(.white.opacity(0.12), lineWidth: 0.5))
        )
    }
}

struct FreeRow: View {
    let start: Int
    let end: Int
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        let tint = scheme == .dark ? Palette.freeDark : Palette.free
        HStack(spacing: 6) {
            Circle().fill(tint).frame(width: 6, height: 6)
            Text("Свободно \(DayMath.duration(end - start))")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(tint)
            Spacer()
            Text("\(DayMath.time(start))–\(DayMath.time(end))")
                .font(.system(size: 10.5, weight: .medium, design: .rounded))
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(tint.opacity(0.1)))
    }
}

struct DateHeader: View {
    let date: Date
    var big = false
    @Environment(\.colorScheme) private var scheme
    private static let weekday: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "ru_RU"); f.dateFormat = "EEEE"; return f }()
    private static let month: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "ru_RU"); f.dateFormat = "d MMMM"; return f }()
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(Self.weekday.string(from: date).uppercased())
                .font(.system(size: 10, weight: .heavy))
                .tracking(0.6)
                .foregroundStyle(scheme == .dark ? Palette.roseDark : Palette.rose)
            Text(Self.month.string(from: date))
                .font(.system(size: big ? 22 : 17, weight: .bold, design: .rounded))
                .foregroundStyle(.primary)
        }
    }
}

// MARK: - Families

struct SmallView: View {
    let entry: DayEntry
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            DateHeader(date: entry.date)
            Spacer(minLength: 0)
            if let cur = entry.current {
                Text("Сейчас").font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary)
                HStack(spacing: 6) {
                    Capsule().fill(Palette.neon(cur.themeId)).frame(width: 4, height: 30)
                        .shadow(color: Palette.neon(cur.themeId).opacity(0.8), radius: 4)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(cur.displayTitle).font(.system(size: 13, weight: .semibold)).lineLimit(2)
                        Text("до \(DayMath.time(cur.endMin))").font(.system(size: 11, weight: .medium, design: .rounded)).foregroundStyle(.secondary)
                    }
                }
            } else if let next = entry.next {
                Text("Свободно \(DayMath.duration(next.startMin - max(entry.nowMin, DayMath.dayStart)))")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(scheme == .dark ? Palette.freeDark : Palette.free)
                Text("Дальше: \(next.displayTitle)").font(.system(size: 11.5, weight: .semibold)).lineLimit(2)
                Text(DayMath.time(next.startMin)).font(.system(size: 11, weight: .medium, design: .rounded)).foregroundStyle(.secondary)
            } else {
                Text(entry.events.isEmpty ? "День свободен" : "Планы на сегодня закончились")
                    .font(.system(size: 13, weight: .semibold)).lineLimit(2)
                Text("Свободно \(DayMath.duration(entry.freeLeft))")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(scheme == .dark ? Palette.freeDark : Palette.free)
            }
            Spacer(minLength: 0)
            DayBar(events: entry.events, nowMin: entry.nowMin).frame(height: 8)
        }
    }
}

struct MediumView: View {
    let entry: DayEntry
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                DateHeader(date: entry.date)
                Spacer(minLength: 0)
                Text("Свободно").font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary)
                Text(DayMath.duration(entry.freeLeft))
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .foregroundStyle(scheme == .dark ? Palette.freeDark : Palette.free)
                    .minimumScaleFactor(0.7).lineLimit(1)
                DayBar(events: entry.events, nowMin: entry.nowMin).frame(height: 8)
            }
            .frame(width: 118)
            VStack(spacing: 6) {
                let list = Array(entry.upcoming.prefix(2))
                let more = max(0, entry.upcoming.count - list.count)
                if list.isEmpty {
                    Spacer()
                    Text(entry.events.isEmpty ? "На сегодня планов нет.\nДобавьте пин в ChronoGlass" : "Все планы на сегодня выполнены")
                        .font(.system(size: 12, weight: .medium)).multilineTextAlignment(.center).foregroundStyle(.secondary)
                    Spacer()
                } else {
                    ForEach(list) { e in
                        Link(destination: URL(string: "chronoglass://day/\(entry.dayKey)")!) {
                            PinRow(event: e, nowMin: entry.nowMin, compact: true)
                        }
                    }
                    Spacer(minLength: 0)
                    if more > 0 {
                        Text("и ещё \(more) \(DayMath.plural(more, "план", "плана", "планов"))")
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                }
            }
        }
    }
}

struct LargeView: View {
    let entry: DayEntry
    @Environment(\.colorScheme) private var scheme

    private enum Item: Identifiable {
        case pin(DayEvent)
        case free(Int, Int)
        var id: String {
            switch self {
            case .pin(let e): return "p" + e.id
            case .free(let a, let b): return "f\(a)-\(b)"
            }
        }
    }

    private var items: [Item] {
        let from = max(DayMath.dayStart, entry.nowMin)
        var out: [Item] = []
        let pins = entry.upcoming
        var cursor = from
        for e in pins {
            if e.startMin - cursor >= 15 { out.append(.free(cursor, e.startMin)) }
            out.append(.pin(e))
            cursor = max(cursor, e.endMin)
        }
        if DayMath.dayEnd - cursor >= 15, !pins.isEmpty { out.append(.free(cursor, DayMath.dayEnd)) }
        // Fit the list into the large widget: plan rows ≈ 50 pt, free-time rows ≈ 30 pt.
        var budget = 196.0
        var fitted: [Item] = []
        for item in out {
            let cost: Double
            if case .pin = item { cost = 50 } else { cost = 30 }
            if cost > budget { break }
            budget -= cost
            fitted.append(item)
        }
        return fitted
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .bottom) {
                DateHeader(date: entry.date, big: true)
                Spacer()
                VStack(alignment: .trailing, spacing: 0) {
                    Text("Свободно").font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary)
                    Text(DayMath.duration(entry.freeLeft))
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .foregroundStyle(scheme == .dark ? Palette.freeDark : Palette.free)
                }
            }
            DayBar(events: entry.events, nowMin: entry.nowMin, showHours: true).frame(height: 26)
            VStack(spacing: 6) {
                if items.isEmpty {
                    Spacer()
                    Text(entry.events.isEmpty ? "На сегодня планов нет — весь день свободен" : "Все планы на сегодня выполнены")
                        .font(.system(size: 13, weight: .medium)).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                    Spacer()
                } else {
                    ForEach(items) { item in
                        switch item {
                        case .pin(let e):
                            Link(destination: URL(string: "chronoglass://day/\(entry.dayKey)")!) { PinRow(event: e, nowMin: entry.nowMin) }
                        case .free(let a, let b):
                            FreeRow(start: a, end: b)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }
            HStack {
                Text(entry.tomorrowCount > 0
                     ? "Завтра: \(entry.tomorrowCount) \(DayMath.plural(entry.tomorrowCount, "план", "плана", "планов"))"
                     : "Завтра пока свободно")
                Spacer()
                Text("ChronoGlass")
            }
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(.secondary)
        }
    }
}

struct TodayView: View {
    let entry: DayEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if !entry.hasData {
                VStack(spacing: 6) {
                    Image(systemName: "calendar.badge.clock").font(.system(size: 26, weight: .semibold)).foregroundStyle(Palette.rose)
                    Text("Откройте ChronoGlass").font(.system(size: 13, weight: .semibold))
                    Text("чтобы виджет увидел ваши планы").font(.system(size: 11)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
            } else {
                switch family {
                case .systemMedium: MediumView(entry: entry)
                case .systemLarge: LargeView(entry: entry)
                default: SmallView(entry: entry)
                }
            }
        }
        .widgetURL(URL(string: "chronoglass://day/\(entry.dayKey)"))
        .containerBackground(for: .widget) { GlassBackground() }
    }
}

// MARK: - Widget

struct TodayWidget: Widget {
    let kind = "ChronoGlassToday"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: Provider()) { entry in
            TodayView(entry: entry)
        }
        .configurationDisplayName("ChronoGlass · Сегодня")
        .description("Планы на сегодня, текущее дело и свободное время.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct ChronoGlassWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
    }
}
