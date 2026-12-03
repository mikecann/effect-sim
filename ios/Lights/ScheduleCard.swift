import SwiftUI

/// When the lights come on and go off: sunset or a set time, and a set off
/// time. − and + move a time to the next quarter hour. The same times the
/// Cannvas wall sets; Home Assistant switches the plug at them.
struct ScheduleCard: View {
    @EnvironmentObject private var store: DisplayStore
    let schedule: LightsSchedule

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Comes on")
                    .font(.headline)
                    .foregroundStyle(.white)
                Spacer()
                if store.scheduleSaving {
                    ProgressView().controlSize(.small).tint(Palette.amber)
                }
            }
            onAtPicker.padding(.top, 10)
            HStack {
                if schedule.onAt == .sunset {
                    Text(sunsetLabel).foregroundStyle(.white.opacity(0.55))
                    Spacer()
                    Text(store.sunset.map(sunsetTime) ?? "Sunset")
                        .font(.headline.monospacedDigit())
                        .foregroundStyle(Palette.amber)
                } else {
                    Text("At").foregroundStyle(.white.opacity(0.55))
                    Spacer()
                    TimeStepper(time: schedule.onTime, what: "on time") { change(onTime: $0) }
                }
            }
            .frame(minHeight: 36)
            .padding(.top, 14)

            Divider().overlay(Color.white.opacity(0.08)).padding(.vertical, 16)

            HStack {
                Text("Goes off")
                    .font(.headline)
                    .foregroundStyle(.white)
                Spacer()
                TimeStepper(time: schedule.offTime, what: "off time") { change(offTime: $0) }
            }
            if schedule.staysOff {
                Text("Same time on and off, so they stay off")
                    .font(.footnote)
                    .foregroundStyle(Palette.offline)
                    .padding(.top, 10)
            }
        }
        .padding(18)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .animation(.easeInOut(duration: 0.2), value: schedule.onAt)
    }

    private var onAtPicker: some View {
        HStack(spacing: 2) {
            segment("Sunset", .sunset)
            segment("Set time", .time)
        }
        .padding(2)
        .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
    }

    private func segment(_ title: String, _ value: LightsOnAt) -> some View {
        let selected = schedule.onAt == value
        return Button {
            var next = schedule
            next.onAt = value
            store.setSchedule(next)
        } label: {
            Text(title)
                .font(.subheadline.weight(selected ? .semibold : .medium))
                .foregroundStyle(selected ? Color.black.opacity(0.85) : .white.opacity(0.7))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 7)
                .background(
                    selected ? AnyShapeStyle(Palette.amber) : AnyShapeStyle(Color.clear),
                    in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: selected)
    }

    private var sunsetLabel: String {
        guard let sunset = store.sunset else { return "At" }
        return Calendar.current.isDateInToday(sunset) ? "Tonight" : "Tomorrow"
    }

    private func sunsetTime(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return ClockTime.display(minutes: (c.hour ?? 0) * 60 + (c.minute ?? 0))
    }

    private func change(onTime: String? = nil, offTime: String? = nil) {
        var next = schedule
        if let onTime { next.onTime = onTime }
        if let offTime { next.offTime = offTime }
        store.setSchedule(next)
    }
}

/// − 7:00pm +, a quarter hour per tap.
private struct TimeStepper: View {
    let time: String
    /// For VoiceOver: "on time" or "off time".
    let what: String
    let onChange: (String) -> Void

    var body: some View {
        HStack(spacing: 10) {
            stepButton("minus", -1)
            Text(ClockTime.display(time))
                .font(.headline.monospacedDigit())
                .foregroundStyle(.white)
                .frame(minWidth: 78)
                .contentTransition(.numericText())
                .animation(.snappy(duration: 0.15), value: time)
            stepButton("plus", 1)
        }
        .sensoryFeedback(.selection, trigger: time)
    }

    private func stepButton(_ symbol: String, _ direction: Int) -> some View {
        Button {
            onChange(ClockTime.step(time, by: direction))
        } label: {
            Image(systemName: symbol)
                .font(.system(size: 15, weight: .bold))
                .foregroundStyle(Palette.amber)
                .frame(width: 36, height: 36)
                .background(Palette.amber.opacity(0.14), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(direction > 0 ? "Later" : "Earlier") \(what)")
    }
}
