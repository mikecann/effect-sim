import { describe, expect, it } from "vitest";
import type { LightsSchedule } from "../../convex/schema";
import {
  ScheduleSync,
  type ScheduleReading,
  type ScheduleRow,
} from "./schedule";

const sunset: LightsSchedule = {
  onAt: "sunset",
  onTime: "19:00",
  offTime: "22:00",
};

/** A fake Home Assistant and Convex row; writes wait until the test finishes them. */
const fake = (initial: ScheduleReading | null) => {
  let ha = initial;
  let row: ScheduleRow | undefined = initial
    ? { ...initial, status: "synced", requestedAt: null }
    : null;
  const writes: { schedule: LightsSchedule; finish: (ok: boolean) => void }[] =
    [];
  const log: string[] = [];
  const sync = new ScheduleSync({
    row: () => row,
    read: async () => ha,
    write: (schedule) =>
      new Promise<void>((resolve, reject) =>
        writes.push({
          schedule,
          finish: (ok) => {
            if (!ok) return reject(new Error("502"));
            ha = { schedule, sunsetAt: ha?.sunsetAt ?? null };
            resolve();
          },
        }),
      ),
    seen: async (r) => {
      log.push(`seen ${r.schedule.offTime}`);
      row = { ...r, status: "synced", requestedAt: null };
    },
    saved: async (at, r) => {
      log.push(`saved ${at} ${r.schedule.offTime}`);
      if (row?.requestedAt === at)
        row = { ...r, status: "synced", requestedAt: null };
    },
    notSaved: async (at, error) => {
      log.push(`notSaved ${at} ${error}`);
    },
  });
  return {
    sync,
    writes,
    log,
    setHa: (r: ScheduleReading) => (ha = r),
    request: (at: number, schedule: LightsSchedule) => {
      row = { schedule, sunsetAt: 5, status: "saving", requestedAt: at };
    },
  };
};

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

describe("ScheduleSync", () => {
  it("reports Home Assistant's times only when they differ from the row", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    await f.sync.check();
    expect(f.log).toEqual([]);
    f.setHa({ schedule: { ...sunset, offTime: "21:00" }, sunsetAt: 5 });
    await f.sync.check();
    f.setHa({ schedule: { ...sunset, offTime: "21:00" }, sunsetAt: 6 });
    await f.sync.check();
    await f.sync.check();
    expect(f.log).toEqual(["seen 21:00", "seen 21:00"]);
  });

  it("saves the phone's change and reports what Home Assistant read back", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    f.request(100, { ...sunset, offTime: "23:00" });
    const done = f.sync.changed();
    await flush();
    // The 10 s read waits while a save is out.
    await f.sync.check();
    f.writes[0]!.finish(true);
    await done;
    expect(f.log).toEqual(["saved 100 23:00"]);
    await f.sync.changed();
    expect(f.writes).toHaveLength(1);
  });

  it("ends on the latest change when one arrives mid-save", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    f.request(100, { ...sunset, offTime: "23:00" });
    const done = f.sync.changed();
    await flush();
    f.request(200, { ...sunset, offTime: "23:15" });
    void f.sync.changed(); // ignored: the running save picks it up
    f.writes[0]!.finish(true);
    await flush();
    f.writes[1]!.finish(true);
    await done;
    expect(f.writes.map((w) => w.schedule.offTime)).toEqual(["23:00", "23:15"]);
    expect(f.log).toEqual(["saved 100 23:00", "saved 200 23:15"]);
  });

  it("reports a refused save with the reason", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    f.request(100, { ...sunset, offTime: "23:00" });
    const done = f.sync.changed();
    await flush();
    f.writes[0]!.finish(false);
    await done;
    expect(f.log).toEqual(["notSaved 100 Couldn't save to Home Assistant: 502"]);
  });

  it("a save missed while the row changed is picked up by the 10 s check", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    f.request(100, { ...sunset, offTime: "23:00" });
    const done = f.sync.check();
    await flush();
    f.writes[0]!.finish(true);
    await done;
    expect(f.log).toEqual(["saved 100 23:00"]);
  });
});
