import { afterEach, expect, it, vi } from "vitest";
import { FrameCatchUp } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps running later catch-ups after one effect throws", () => {
  // The first slice is queued as a microtask; run it by hand so the throw
  // is caught here rather than failing the test run as unhandled.
  const microtasks: (() => void)[] = [];
  vi.stubGlobal("queueMicrotask", (task: () => void) => {
    microtasks.push(task);
  });
  const slices: (() => void)[] = [];
  const catchUp = new FrameCatchUp(
    () => 0,
    (slice) => slices.push(slice),
  );
  const drain = () => {
    for (;;) {
      const next = microtasks.shift() ?? slices.shift();
      if (!next) return;
      next();
    }
  };

  catchUp.add(0, 0, 0, () => {
    throw new Error("a broken effect");
  });
  expect(drain).toThrow("a broken effect");

  // An effect that starts later queues its first frame here too.
  const ran: number[] = [];
  catchUp.add(0, 0, 2, (frame) => ran.push(frame));
  drain();
  expect(
    ran,
    "after one effect threw, the catch-up stayed 'scheduled' for good, so later effects never drew",
  ).toEqual([0, 1, 2]);
});

it("stops a task whose effect throws, so a broken replay throws once, not once a frame", () => {
  const microtasks: (() => void)[] = [];
  vi.stubGlobal("queueMicrotask", (task: () => void) => {
    microtasks.push(task);
  });
  const slices: (() => void)[] = [];
  const catchUp = new FrameCatchUp(
    () => 0,
    (slice) => slices.push(slice),
  );
  let throws = 0;
  const drainCounting = () => {
    for (;;) {
      const next = microtasks.shift() ?? slices.shift();
      if (!next) return;
      try {
        next();
      } catch {
        throws++;
      }
    }
  };
  const ran: number[] = [];
  catchUp.add(0, 0, 9, () => {
    throw new Error("a broken effect");
  });
  catchUp.add(0, 0, 2, (frame) => ran.push(frame));
  drainCounting();
  expect(throws).toBe(1);
  expect(ran).toEqual([0, 1, 2]);
});
