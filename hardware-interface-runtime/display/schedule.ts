// When the lights come on and go off: keeps Convex's lightsSchedule row
// (convex/lightsSchedule.ts) in step with Home Assistant, which holds the
// times. Home Assistant is the truth: HWIR reports what it reads there, and
// saves the phone's changes there and reports what it reads back.

import type { LightsSchedule } from "../../convex/schema";

/** What Home Assistant says: the times, and its next sunset (ms) if it knows. */
export type ScheduleReading = {
  schedule: LightsSchedule;
  sunsetAt: number | null;
};

/** The row as `display.schedule` returns it (null before the first report). */
export type ScheduleRow = ScheduleReading & {
  status: "synced" | "saving" | "notSaved";
  requestedAt: number | null;
} | null;

type SyncState =
  | { kind: "idle" }
  /** Writing a phone change to Home Assistant; the 10 s read waits. */
  | { kind: "saving"; requestedAt: number };

export const sameReading = (a: ScheduleReading, b: ScheduleReading) =>
  a.schedule.onAt === b.schedule.onAt &&
  a.schedule.onTime === b.schedule.onTime &&
  a.schedule.offTime === b.schedule.offTime &&
  a.sunsetAt === b.sunsetAt;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Saves one phone change at a time, always ending on the latest, and reports
 * Home Assistant's times when they change. `changed(row)` runs whenever the
 * row does, `check()` every 10 s.
 */
export class ScheduleSync {
  state: SyncState = { kind: "idle" };
  /** The last change answered, so one isn't saved twice. */
  private answered: number | null = null;
  /** The row as last delivered; undefined until the query loads. */
  private row: ScheduleRow | undefined = undefined;
  /** The 10 s read under way, so a slow Home Assistant can't overlap the next. */
  private reading: Promise<void> | null = null;

  constructor(
    private readonly deps: {
      read: () => Promise<ScheduleReading | null>;
      write: (
        schedule: LightsSchedule,
        from: LightsSchedule | null,
      ) => Promise<void>;
      seen: (reading: ScheduleReading) => Promise<unknown>;
      saved: (requestedAt: number, reading: ScheduleReading) => Promise<unknown>;
      notSaved: (requestedAt: number, error: string) => Promise<unknown>;
    },
  ) {}

  /** The row changed: save the phone's change if there's a new one. */
  async changed(row: ScheduleRow | undefined) {
    this.row = row;
    return this.saveWaiting();
  }

  private async saveWaiting() {
    if (this.state.kind === "saving") return; // it re-reads the row when done
    for (let row = this.waiting(); row; row = this.waiting()) {
      const requestedAt = row.requestedAt;
      this.state = { kind: "saving", requestedAt };
      this.answered = requestedAt;
      try {
        const current = await this.deps.read();
        await this.deps.write(row.schedule, current?.schedule ?? null);
        const reading = await this.deps.read();
        if (!reading)
          throw new Error("Home Assistant didn't give the times back.");
        await this.deps.saved(requestedAt, reading);
      } catch (e) {
        await this.deps
          .notSaved(requestedAt, `Couldn't save to Home Assistant: ${message(e)}`)
          .catch(() => undefined);
      }
    }
    this.state = { kind: "idle" };
  }

  /** Every 10 s: report Home Assistant's times if they differ from the row's. */
  async check() {
    if (this.reading) return;
    this.reading = this.readAndReport();
    try {
      await this.reading;
    } finally {
      this.reading = null;
    }
  }

  private async readAndReport() {
    const row = this.row;
    if (row === undefined || this.state.kind === "saving") return;
    if (row?.status === "saving") return this.saveWaiting();
    const reading = await this.deps.read();
    // A save may have started while Home Assistant was answering.
    if (!reading || this.state.kind !== "idle") return;
    const now = this.row;
    if (now?.status === "saving") return;
    if (now && sameReading(now, reading)) return;
    await this.deps.seen(reading);
  }

  /** The row's change, if it's one HWIR hasn't answered yet. */
  private waiting() {
    const row = this.row;
    if (row?.status !== "saving" || row.requestedAt === null) return null;
    if (row.requestedAt === this.answered) return null;
    return { schedule: row.schedule, requestedAt: row.requestedAt };
  }
}
