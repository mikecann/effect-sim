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
  const writes: {
    schedule: LightsSchedule;
    from: LightsSchedule | null;
    finish: (ok: boolean) => void;
  }[] = [];
  const log: string[] = [];
  // Convex delivers a mutation's change to the subscription.
  const setRow = (next: ScheduleRow) => {
    row = next;
    return sync.changed(row);
  };
  const sync = new ScheduleSync({
    read: async () => ha,
    write: (schedule, from) =>
      new Promise<void>((resolve, reject) =>
        writes.push({
          schedule,
          from,
          finish: (ok) => {
            if (!ok) return reject(new Error("502"));
            ha = { schedule, sunsetAt: ha?.sunsetAt ?? null };
            resolve();
          },
        }),
      ),
    seen: async (r) => {
      log.push(`seen ${r.schedule.offTime}`);
      void setRow({ ...r, status: "synced", requestedAt: null });
    },
    saved: async (at, r) => {
      log.push(`saved ${at} ${r.schedule.offTime}`);
      if (row?.requestedAt === at)
        void setRow({ ...r, status: "synced", requestedAt: null });
    },
    notSaved: async (at, error) => {
      log.push(`notSaved ${at} ${error}`);
    },
  });
  void sync.changed(row);
  /** Finishes the nth Home Assistant write. */
  const finish = (n: number, ok: boolean) => {
    const write = writes[n];
    if (!write) throw new Error(`No write ${n} yet`);
    write.finish(ok);
  };
  return {
    sync,
    writes,
    finish,
    log,
    setHa: (r: ScheduleReading) => (ha = r),
    request: (at: number, schedule: LightsSchedule) =>
      setRow({ schedule, sunsetAt: 5, status: "saving", requestedAt: at }),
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
    const done = f.request(100, { ...sunset, offTime: "23:00" });
    await flush();
    // The 10 s read waits while a save is out.
    await f.sync.check();
    f.finish(0, true);
    await done;
    expect(f.log).toEqual(["saved 100 23:00"]);
    await f.sync.check();
    expect(f.writes).toHaveLength(1);
    expect(f.log).toEqual(["saved 100 23:00"]);
  });

  it("ends on the latest change when one arrives mid-save", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    const done = f.request(100, { ...sunset, offTime: "23:00" });
    await flush();
    // Returns at once: the running save picks it up when it's done.
    await f.request(200, { ...sunset, offTime: "23:15" });
    f.finish(0, true);
    await flush();
    f.finish(1, true);
    await done;
    expect(f.writes.map((w) => w.schedule.offTime)).toEqual(["23:00", "23:15"]);
    expect(f.log).toEqual(["saved 100 23:00", "saved 200 23:15"]);
  });

  it("writes with Home Assistant's times read just before, so only changes are sent", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    // The wall changed Home Assistant since the row last heard.
    const wall = { ...sunset, onAt: "time" as const, onTime: "18:00" };
    f.setHa({ schedule: wall, sunsetAt: 5 });
    const done = f.request(100, { ...sunset, offTime: "23:00" });
    await flush();
    expect(f.writes[0]?.from).toEqual(wall);
    f.finish(0, true);
    await done;
  });

  it("skips a 10 s check while the last one is still waiting on Home Assistant", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    f.setHa({ schedule: { ...sunset, offTime: "21:00" }, sunsetAt: 5 });
    await Promise.all([f.sync.check(), f.sync.check(), f.sync.check()]);
    expect(f.log).toEqual(["seen 21:00"]);
  });

  it("reports a refused save with the reason", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    const done = f.request(100, { ...sunset, offTime: "23:00" });
    await flush();
    f.finish(0, false);
    await done;
    expect(f.log).toEqual(["notSaved 100 Couldn't save to Home Assistant: 502"]);
  });

  it("doesn't report Home Assistant's old times while a save is out", async () => {
    const f = fake({ schedule: sunset, sunsetAt: 5 });
    const done = f.request(100, { ...sunset, offTime: "23:00" });
    await flush();
    await f.sync.check();
    expect(f.log).toEqual([]);
    f.finish(0, true);
    await done;
    await f.sync.check();
    expect(f.log).toEqual(["saved 100 23:00"]);
  });
});
