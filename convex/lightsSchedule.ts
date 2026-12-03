import { defineMachine } from "@convex-dev/state-machines";
import { v } from "convex/values";
import schema, { lightsScheduleValidator, type LightsSchedule } from "./schema";
import { isRole } from "./roles";

/** How long HWIR has to save a change before the phone says it wasn't saved. */
export const SAVE_TIMEOUT_MS = 15_000;

const sunsetAt = v.union(v.number(), v.null());

// When the lights' plug comes on and goes off. Home Assistant holds the real
// times (input helpers in Cannvas's outside_lights.yaml, which the Cannvas wall
// also sets), so this row mirrors them for the phone. HWIR reads them every
// 10 s and reports a change (SEEN). The phone asks for new times (REQUEST);
// HWIR writes them to Home Assistant and answers with what it reads back
// (SAVED), or with the error (NOT_SAVED).
export const lightsSchedule = defineMachine(
  schema,
  {
    name: "lightsSchedule",
    table: "lightsSchedules",
    description:
      "When the Christmas lights come on and go off, as Home Assistant has it, and whether a change from the phone has been saved there.",
    callers: {
      remote: "Only the phone remote can change the times.",
      player: "Only the lights runtime reads and saves Home Assistant's times.",
    },
    events: {
      remote: {
        REQUEST: {
          onAt: v.optional(v.union(v.literal("sunset"), v.literal("time"))),
          onTime: v.optional(v.string()),
          offTime: v.optional(v.string()),
        },
      },
      player: {
        SEEN: { schedule: lightsScheduleValidator, sunsetAt },
        SAVED: {
          requestedAt: v.number(),
          schedule: lightsScheduleValidator,
          sunsetAt,
        },
        NOT_SAVED: { requestedAt: v.number(), error: v.string() },
      },
    },
    guards: {
      isLatestRequest: "That answer is for an older change.",
    },
    states: {
      start: {
        on: {
          SEEN: {
            to: "synced",
            effect: "seen",
            description:
              "The lights runtime reads Home Assistant's times for the first time.",
          },
        },
      },
      synced: {
        description: "The phone shows Home Assistant's times.",
        on: {
          SEEN: {
            effect: "seen",
            description:
              "Home Assistant's times changed (set from the Cannvas wall), or its next sunset moved on.",
          },
          REQUEST: {
            to: "saving",
            effect: "request",
            description: "The phone changes the times.",
          },
        },
      },
      saving: {
        description:
          "The phone changed the times and the lights runtime hasn't saved them to Home Assistant yet.",
        timers: {
          TIMED_OUT: {
            at: "timeoutAt",
            description:
              "15 seconds passed with no answer, so the runtime is probably offline.",
          },
        },
        on: {
          REQUEST: {
            effect: "request",
            description:
              "Another change arrives before the last was saved; it replaces it and the 15 seconds start again.",
          },
          SAVED: {
            to: "synced",
            guard: "isLatestRequest",
            effect: "saved",
            description:
              "The runtime saved the times and read back what Home Assistant has.",
          },
          NOT_SAVED: {
            to: "notSaved",
            guard: "isLatestRequest",
            effect: "notSaved",
            description: "Home Assistant refused the times or didn't answer.",
          },
          TIMED_OUT: {
            to: "notSaved",
            effect: "timedOut",
            description: "Nobody saved the change in time.",
          },
        },
      },
      notSaved: {
        description:
          "The last change wasn't saved, so the phone shows Home Assistant's times again, with the reason.",
        on: {
          REQUEST: {
            to: "saving",
            effect: "request",
            description: "The phone tries again.",
          },
          SEEN: {
            to: "synced",
            effect: "seen",
            description: "Home Assistant's times changed from somewhere else.",
          },
        },
      },
    },
  },
  {
    callers: {
      remote: (ctx) => isRole(ctx, "remote"),
      player: (ctx) => isRole(ctx, "hwir"),
    },
    guards: {
      isLatestRequest: (_ctx, { state, event }) =>
        "requestedAt" in state && state.requestedAt === event.requestedAt,
    },
    effects: {
      seen: async (_ctx, { event }) => ({
        kind: "synced",
        schedule: event.schedule,
        sunsetAt: event.sunsetAt,
        seenAt: Date.now(),
      }),
      request: async (_ctx, { state, event }) => ({
        kind: "saving",
        schedule: {
          onAt: event.onAt ?? state.schedule.onAt,
          onTime: event.onTime ?? state.schedule.onTime,
          offTime: event.offTime ?? state.schedule.offTime,
        },
        was: "was" in state ? state.was : state.schedule,
        sunsetAt: state.sunsetAt,
        requestedAt: Date.now(),
        timeoutAt: Date.now() + SAVE_TIMEOUT_MS,
      }),
      saved: async (_ctx, { event }) => ({
        kind: "synced",
        schedule: event.schedule,
        sunsetAt: event.sunsetAt,
        seenAt: Date.now(),
      }),
      notSaved: async (_ctx, { state, event }) => ({
        kind: "notSaved",
        schedule: state.was,
        sunsetAt: state.sunsetAt,
        error: event.error,
        failedAt: Date.now(),
      }),
      timedOut: async (_ctx, { state }) => ({
        kind: "notSaved",
        schedule: state.was,
        sunsetAt: state.sunsetAt,
        error: "The lights controller didn't answer, so the times weren't saved.",
        failedAt: Date.now(),
      }),
    },
  },
);

/** Throws, with a message the phone can show, unless it's a 24-hour "HH:MM". */
export const checkClockTime = (time: string | undefined) => {
  if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new Error(`"${time}" isn't a 24-hour time like 22:00.`);
};

export const sameSchedule = (a: LightsSchedule, b: LightsSchedule) =>
  a.onAt === b.onAt && a.onTime === b.onTime && a.offTime === b.offTime;
