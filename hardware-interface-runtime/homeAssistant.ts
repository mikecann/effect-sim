import { reachOut } from "../shared/outsideWorld";
import type { PlugReading } from "./display/plug";
import type { ScheduleReading } from "./display/schedule";
import type { LightsSchedule } from "../convex/schema";

// The display's mains power is a smart plug in Home Assistant ("Xmas Lights
// Plug - Main"). With these set in .env.local, the remote's on/off switches
// that plug, and HWIR follows it when Home Assistant switches it (its sunset
// and 10pm automations). Without them, on/off only blacks the LEDs out.
const url = process.env.HA_URL;
const token = process.env.HA_TOKEN;
const entityId = process.env.HA_PLUG_ENTITY;

export const plugConfigured = Boolean(url && token && entityId);

/** Resolves to null when the outside world is blocked (dry runs). */
const call = (method: string, path: string, body?: unknown) =>
  reachOut(
    `calling Home Assistant ${method} ${path}`,
    () => send(method, path, body),
    Promise.resolve(null),
  );

const send = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok)
    throw new Error(`Home Assistant ${method} ${path}: ${res.status}`);
  return res.json();
};

/**
 * Whether the plug is on (null if Home Assistant doesn't know right now:
 * "unavailable", "unknown", or no answer), and when its state last changed.
 */
export const readPlug = async (): Promise<PlugReading> => {
  const state = (await call("GET", `/api/states/${entityId}`)) as {
    state: string;
    last_changed?: string;
  } | null;
  if (!state) return { on: null, changedAt: null };
  const on = state.state === "on" ? true : state.state === "off" ? false : null;
  const changedAt = state.last_changed ? Date.parse(state.last_changed) : NaN;
  return { on, changedAt: Number.isFinite(changedAt) ? changedAt : null };
};

/** Throws if Home Assistant refuses or doesn't answer (display/plug.ts retries). */
export const switchPlug = async (on: boolean) => {
  await call("POST", `/api/services/switch/turn_${on ? "on" : "off"}`, {
    entity_id: entityId,
  });
};

// When Home Assistant switches the plug on and off: the input helpers in
// Cannvas's deploy/home-assistant/outside_lights.yaml, which the Cannvas wall
// also sets. The phone's changes reach them through HWIR (display/schedule.ts).
const ON_AT = "input_select.outside_lights_on_at";
const ON_TIME = "input_datetime.outside_lights_on_time";
const OFF_TIME = "input_datetime.outside_lights_off_time";

type HaState = { state?: string; attributes?: Record<string, unknown> } | null;

/** An input_datetime's "19:00:00" as "19:00", or null. */
const clockTime = (value: string | undefined) =>
  /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/.exec(value ?? "")
    ?.slice(1, 3)
    .join(":") ?? null;

/**
 * Home Assistant's on and off times and its next sunset, or null if it
 * doesn't answer, the helpers aren't installed, or this is a dry run.
 */
export const readSchedule = async (): Promise<ScheduleReading | null> => {
  if (!url || !token) return null;
  const [onAt, onTime, offTime] = (await Promise.all(
    [ON_AT, ON_TIME, OFF_TIME].map((id) => call("GET", `/api/states/${id}`)),
  )) as HaState[];
  const mode = onAt?.state;
  const on = clockTime(onTime?.state);
  const off = clockTime(offTime?.state);
  if ((mode !== "sunset" && mode !== "time") || !on || !off) return null;
  // The next sunset only labels "Sunset" on the phone, so it's optional.
  const sun = (await call("GET", "/api/states/sun.sun").catch(
    () => null,
  )) as HaState;
  const setting = Date.parse(String(sun?.attributes?.next_setting ?? ""));
  return {
    schedule: { onAt: mode, onTime: on, offTime: off },
    sunsetAt: Number.isFinite(setting) ? setting : null,
  };
};

/**
 * Writes only the helpers that differ from `from` (Home Assistant's times
 * just read), so a phone change is usually one call. Home Assistant has no
 * all-or-nothing update: if a later call fails, the earlier ones stay, and
 * the 10 s read shows the phone what Home Assistant really has. Throws if
 * Home Assistant refuses or doesn't answer.
 */
export const writeSchedule = async (
  schedule: LightsSchedule,
  from: LightsSchedule | null,
) => {
  if (schedule.onAt !== from?.onAt)
    await call("POST", "/api/services/input_select/select_option", {
      entity_id: ON_AT,
      option: schedule.onAt,
    });
  for (const [entity_id, time, was] of [
    [ON_TIME, schedule.onTime, from?.onTime],
    [OFF_TIME, schedule.offTime, from?.offTime],
  ])
    if (time !== was)
      await call("POST", "/api/services/input_datetime/set_datetime", {
        entity_id,
        time: `${time}:00`,
      });
};
