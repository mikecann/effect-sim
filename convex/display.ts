import { v } from "convex/values";
import { query, type DatabaseReader } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { displayControl, lightsSchedule } from "./machines";
import { checkClockTime } from "./lightsSchedule";
import {
  displaySettingsValidator,
  lightsScheduleValidator,
  playbackModeValidator,
} from "./schema";
import { hwirMutation, remoteMutation } from "./auth";

// The phone remote (ios/) and HWIR talk to the display through these. The
// queries are public; each mutation takes its client's token (convex/roles.ts).

const findControl = async (
  ctx: { db: DatabaseReader },
  projectId: Id<"projects">,
) =>
  await ctx.db
    .query("displayControls")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/** What the display should be doing, and whether HWIR has confirmed it. */
export const get = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const row = await ctx.db
      .query("displayControls")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .unique();
    if (!row) return null;
    const { state } = row;
    return {
      settings: state.settings,
      status: state.kind,
      changedAt: state.kind === "live" ? state.appliedAt : state.requestedAt,
      requestedAt: state.kind === "live" ? null : state.requestedAt,
    };
  },
});

/** The modes the phone can pick: playlists, then single sequences. `id` is the row's key. */
export const modes = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const playlists = await ctx.db
      .query("playlists")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(1000);
    const sequences = await ctx.db
      .query("sequences")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(1000);
    return [
      ...playlists.map((p) => ({
        kind: "playlist" as const,
        id: p.key,
        name: p.name,
      })),
      ...sequences.map((s) => ({
        kind: "sequence" as const,
        id: s.key,
        name: s.name,
      })),
    ];
  },
});

/** The phone changes any of on/off, brightness and mode. */
export const request = remoteMutation({
  args: {
    projectId: v.id("projects"),
    isOn: v.optional(v.boolean()),
    brightness: v.optional(v.number()),
    mode: v.optional(playbackModeValidator),
  },
  handler: async (ctx, { projectId, ...patch }) => {
    const row = await findControl(ctx, projectId);
    if (!row) throw new Error("The lights runtime hasn't started yet.");
    return await displayControl.send(ctx, row._id, {
      type: "REQUEST",
      ...patch,
    });
  },
});

/** HWIR starts: makes the row from its startup flags if there isn't one. */
export const boot = hwirMutation({
  args: { projectId: v.id("projects"), settings: displaySettingsValidator },
  handler: async (ctx, { projectId, settings }) => {
    const row = await findControl(ctx, projectId);
    if (row) return null;
    await displayControl.create(
      ctx,
      { projectId },
      {
        type: "BOOT",
        settings,
      },
    );
    return null;
  },
});

/** HWIR is now playing the settings that were requested at `requestedAt`. */
export const applied = hwirMutation({
  args: { projectId: v.id("projects"), requestedAt: v.number() },
  handler: async (ctx, { projectId, requestedAt }) => {
    const row = await findControl(ctx, projectId);
    if (!row) return null;
    return await displayControl.send(ctx, row._id, {
      type: "APPLIED",
      requestedAt,
    });
  },
});

/** The lights' power plug was switched outside the app; on/off follows it. */
export const plugSwitched = hwirMutation({
  args: { projectId: v.id("projects"), isOn: v.boolean() },
  handler: async (ctx, { projectId, isOn }) => {
    const row = await findControl(ctx, projectId);
    if (!row) return null;
    return await displayControl.send(ctx, row._id, {
      type: "PLUG_SWITCHED",
      isOn,
    });
  },
});

// When the lights come on and go off (convex/lightsSchedule.ts). Home
// Assistant holds the times; HWIR keeps this row in step with it.

const findSchedule = async (
  ctx: { db: DatabaseReader },
  projectId: Id<"projects">,
) =>
  await ctx.db
    .query("lightsSchedules")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();

/** The on and off times, or null before HWIR has read them from Home Assistant. */
export const schedule = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const row = await findSchedule(ctx, projectId);
    if (!row) return null;
    const { state } = row;
    return {
      schedule: state.schedule,
      sunsetAt: state.sunsetAt,
      status: state.kind,
      requestedAt: state.kind === "saving" ? state.requestedAt : null,
      error: state.kind === "notSaved" ? state.error : null,
    };
  },
});

/** The phone changes any of when the lights come on and when they go off. */
export const requestSchedule = remoteMutation({
  args: {
    projectId: v.id("projects"),
    onAt: v.optional(v.union(v.literal("sunset"), v.literal("time"))),
    onTime: v.optional(v.string()),
    offTime: v.optional(v.string()),
  },
  handler: async (ctx, { projectId, ...patch }) => {
    checkClockTime(patch.onTime);
    checkClockTime(patch.offTime);
    const row = await findSchedule(ctx, projectId);
    if (!row)
      throw new Error("The lights runtime hasn't read the times yet.");
    return await lightsSchedule.send(ctx, row._id, {
      type: "REQUEST",
      ...patch,
    });
  },
});

/** HWIR read Home Assistant's times, and they differ from this row's. */
export const scheduleSeen = hwirMutation({
  args: {
    projectId: v.id("projects"),
    schedule: lightsScheduleValidator,
    sunsetAt: v.union(v.number(), v.null()),
  },
  handler: async (ctx, { projectId, schedule, sunsetAt }) => {
    checkClockTime(schedule.onTime);
    checkClockTime(schedule.offTime);
    const row = await findSchedule(ctx, projectId);
    const event = { type: "SEEN" as const, schedule, sunsetAt };
    if (row) return await lightsSchedule.send(ctx, row._id, event);
    await lightsSchedule.create(ctx, { projectId }, event);
    return null;
  },
});

/** HWIR saved the phone's change to Home Assistant, and read back these. */
export const scheduleSaved = hwirMutation({
  args: {
    projectId: v.id("projects"),
    requestedAt: v.number(),
    schedule: lightsScheduleValidator,
    sunsetAt: v.union(v.number(), v.null()),
  },
  handler: async (ctx, { projectId, ...saved }) => {
    checkClockTime(saved.schedule.onTime);
    checkClockTime(saved.schedule.offTime);
    const row = await findSchedule(ctx, projectId);
    if (!row) return null;
    return await lightsSchedule.send(ctx, row._id, {
      type: "SAVED",
      ...saved,
    });
  },
});

/** HWIR couldn't save the phone's change to Home Assistant. */
export const scheduleNotSaved = hwirMutation({
  args: {
    projectId: v.id("projects"),
    requestedAt: v.number(),
    error: v.string(),
  },
  handler: async (ctx, { projectId, requestedAt, error }) => {
    const row = await findSchedule(ctx, projectId);
    if (!row) return null;
    return await lightsSchedule.send(ctx, row._id, {
      type: "NOT_SAVED",
      requestedAt,
      error,
    });
  },
});
