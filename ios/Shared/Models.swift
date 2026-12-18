import Foundation

// The shapes convex/display.ts returns. Shared by the app (websocket client)
// and the widgets and intents (plain HTTP API).

enum ModeKind: String, Codable, Hashable, Sendable {
    case playlist
    case sequence
    /// The editor is camera mapping the LEDs; the phone can't pick this.
    case mapping
}

/// Which playlist or sequence is playing, as the backend stores it. `id` is
/// the playlist's or sequence's key (for mapping, the session's id).
struct ModeRef: Codable, Hashable, Sendable {
    var kind: ModeKind
    var id: String
}

/// A mode the phone can pick, from `display:modes`.
struct DisplayMode: Codable, Hashable, Identifiable, Sendable {
    var kind: ModeKind
    var id: String
    var name: String

    var ref: ModeRef { ModeRef(kind: kind, id: id) }
}

struct DisplaySettings: Codable, Hashable, Sendable {
    var isOn: Bool
    /// 0...1
    var brightness: Double
    var mode: ModeRef
}

/// Whether the lights runtime (HWIR) has confirmed the settings.
enum DisplayStatus: String, Codable, Hashable, Sendable {
    /// The phone asked for these settings and HWIR hasn't confirmed yet.
    case applying
    /// HWIR is playing them.
    case live
    /// HWIR didn't confirm within 15 s: it's offline.
    case unreachable

    // An unknown status from a newer backend reads as live rather than
    // failing to decode the whole display.
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = DisplayStatus(rawValue: raw) ?? .live
    }
}

/// `display:get`.
struct DisplayState: Codable, Hashable, Sendable {
    var settings: DisplaySettings
    var status: DisplayStatus
    /// ms since the epoch
    var changedAt: Double
    /// When the unconfirmed request was made; null when live.
    var requestedAt: Double?
}

/// `display:request` returns `{status: "done", from, to}` or
/// `{status: "rejected", code, reasons}`. It throws instead when the lights
/// runtime has never booted for the project.
struct RequestOutcome: Decodable, Sendable {
    var status: String
    var reasons: [String]?

    /// Throws on a rejection, with the server's reasons.
    func check() throws {
        guard status == "rejected" else { return }
        let why = reasons?.joined(separator: " ") ?? ""
        throw LightsAPI.ServerError(message: why.isEmpty ? "The lights didn't accept that change." : why)
    }
}

extension Array where Element == DisplayMode {
    func named(_ ref: ModeRef?) -> DisplayMode? {
        guard let ref else { return nil }
        return first { $0.kind == ref.kind && $0.id == ref.id }
    }
}

// MARK: - On and off times

/// Whether the lights come on at sunset or at `onTime`.
enum LightsOnAt: String, Codable, Hashable, Sendable {
    case sunset
    case time
}

/// When Home Assistant switches the lights on and off. Times are 24-hour "HH:MM".
struct LightsSchedule: Codable, Hashable, Sendable {
    var onAt: LightsOnAt
    var onTime: String
    var offTime: String

    /// Equal times mean Home Assistant leaves the lights off.
    var staysOff: Bool { onAt == .time && onTime == offTime }
}

/// Whether the times shown are Home Assistant's, or the phone's change on its way there.
enum ScheduleStatus: String, Codable, Hashable, Sendable {
    case synced
    case saving
    case notSaved

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ScheduleStatus(rawValue: raw) ?? .synced
    }
}

/// `display:schedule`.
struct ScheduleState: Codable, Hashable, Sendable {
    var schedule: LightsSchedule
    /// Home Assistant's next sunset, ms since the epoch.
    var sunsetAt: Double?
    var status: ScheduleStatus
    var requestedAt: Double?
    /// Why the last change wasn't saved.
    var error: String?
}

/// "HH:MM" as minutes after midnight, and back.
enum ClockTime {
    static func minutes(_ time: String) -> Int {
        let parts = time.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2 else { return 0 }
        return parts[0] * 60 + parts[1]
    }

    static func string(_ minutes: Int) -> String {
        let m = ((minutes % 1440) + 1440) % 1440
        return String(format: "%02d:%02d", m / 60, m % 60)
    }

    /// The next quarter hour up or down, wrapping past midnight.
    static func step(_ time: String, by direction: Int) -> String {
        let m = minutes(time)
        let next = direction > 0 ? (m / 15 + 1) * 15 : ((m + 14) / 15 - 1) * 15
        return string(next)
    }

    /// "19:00" as "7:00pm".
    static func display(_ time: String) -> String {
        display(minutes: minutes(time))
    }

    static func display(minutes m: Int) -> String {
        let h = m / 60
        return "\(h % 12 == 0 ? 12 : h % 12):\(String(format: "%02d", m % 60))\(h < 12 ? "am" : "pm")"
    }
}
