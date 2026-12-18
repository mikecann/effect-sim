import type { Infer } from "convex/values";
import type {
  nodeFieldsValidator,
  playlistFieldsValidator,
  projectFieldsValidator,
  sequenceFieldsValidator,
} from "./schema";
import {
  findEffectPropsProblem,
  parseEffectProps,
} from "../shared/effects/props";

export { stableStringify } from "../shared/stableStringify";

// The rules editor.sync (convex/editor.ts) applies, as plain functions over a
// project's rows held in memory: what a change may contain, and how
// references are repaired once rows are deleted. No database here.

export type NodeFields = Infer<typeof nodeFieldsValidator>;
export type SequenceFields = Infer<typeof sequenceFieldsValidator>;
export type PlaylistFields = Infer<typeof playlistFieldsValidator>;
export type ProjectFields = Infer<typeof projectFieldsValidator>;

export type EditorTable = "nodes" | "sequences" | "playlists";

export type ProjectRows = {
  nodes: Map<string, NodeFields>;
  sequences: Map<string, SequenceFields>;
  playlists: Map<string, PlaylistFields>;
};

/** A row the sync changed without being asked, and why. */
export type Repair = {
  table: EditorTable | "projects";
  key: string;
  reason: string;
};

const MAX_LEDS = 10_000;
// LED spacing, in metres: a real string's is a few centimetres. Outside this
// the layout would place nothing (or, unchecked, sample without end).
const SPACING_M = { min: 0.005, max: 10 };

/**
 * Limits on what one row may hold. Convex refuses a document over 1 MiB,
 * which would fail the whole batch, so a row near that is refused on its own
 * first; the rest keep arrays and strings to sizes a house never needs.
 */
export const LIMITS = {
  rowBytes: 900_000,
  key: 100,
  name: 200,
  ipAddress: 100,
  emoji: 32,
  id: 100,
  pathPoints: 10_000,
  segments: 1000,
  tracks: 500,
  eventsPerTrack: 5000,
  appliesTo: 1000,
  // 30 minutes at 120 fps. An effect that starts part-way through replays
  // from its event's start (shared/effects/api.ts), so frames stay bounded.
  numFrames: 216_000,
  sequenceIds: 1000,
};

const isIndex = (n: number) => Number.isInteger(n) && n >= 0;

const tooLong = (what: string, value: string, max: number) =>
  value.length > max
    ? `${what} is ${value.length} characters; the most is ${max}.`
    : null;

const tooMany = (what: string, list: readonly unknown[], max: number) =>
  list.length > max
    ? `It has ${list.length} ${what}; the most is ${max}.`
    : null;

/** A row's size as JSON, or null if it can't be JSON at all (a BigInt, say). */
const rowBytes = (doc: unknown): number | null => {
  try {
    return new TextEncoder().encode(JSON.stringify(doc)).length;
  } catch {
    return null;
  }
};

/** Project settings HWIR and the editor can run with. */
const findProjectProblem = (project: ProjectFields): string | null => {
  const { defaultFramerate, stringLedSize } = project.settings;
  if (
    defaultFramerate !== undefined &&
    !(defaultFramerate >= 1 && defaultFramerate <= 120)
  )
    return `The frame rate is 1 to 120 frames a second, not ${defaultFramerate}.`;
  if (
    stringLedSize !== undefined &&
    !(stringLedSize >= 0.001 && stringLedSize <= 10)
  )
    return `The LED size is 0.001 to 10 metres, not ${stringLedSize}.`;
  return tooLong("The name", project.name, LIMITS.name);
};

/** Why a row can't be saved as it is, judged on its own; null when it can. */
export const findRowProblem = (
  table: EditorTable | "projects",
  doc: NodeFields | SequenceFields | PlaylistFields | ProjectFields,
): string | null => {
  const bytes = rowBytes(doc);
  if (bytes === null) return "It can't be stored: it isn't plain JSON.";
  if (bytes > LIMITS.rowBytes)
    return `It's ${Math.round(bytes / 1000)} KB; a row can be at most ${LIMITS.rowBytes / 1000} KB.`;

  if (table === "projects") return findProjectProblem(doc as ProjectFields);

  if (table === "nodes") {
    const node = doc as NodeFields;
    const problem =
      tooLong(
        "The name",
        node.kind === "folder" ? node.label : node.name,
        LIMITS.name,
      ) ??
      (node.kind === "folder"
        ? null
        : tooLong("The icon", node.icon.emoji, LIMITS.emoji)) ??
      (node.parentId === null
        ? null
        : tooLong("The parent key", node.parentId, LIMITS.key));
    if (problem) return problem;
    if (node.kind === "string") {
      if (
        !Number.isInteger(node.ledCount) ||
        node.ledCount < 1 ||
        node.ledCount > MAX_LEDS
      )
        return `A string has 1 to ${MAX_LEDS} LEDs, not ${node.ledCount}.`;
      if (!(
        node.spacingMeters >= SPACING_M.min &&
        node.spacingMeters <= SPACING_M.max
      ))
        return `LED spacing is ${SPACING_M.min} to ${SPACING_M.max} m, not ${node.spacingMeters}.`;
      if (node.ledPositions && node.ledPositions.length !== node.ledCount)
        return `The string has ${node.ledCount} LEDs but ${node.ledPositions.length} mapped positions.`;
      const more =
        tooLong("The IP address", node.ipAddress, LIMITS.ipAddress) ??
        tooMany("path points", node.pathPoints, LIMITS.pathPoints);
      if (more) return more;
    }
    if (node.kind === "switch") {
      const more = tooLong("The IP address", node.ipAddress, LIMITS.ipAddress);
      if (more) return more;
    }
    if (node.kind === "virtual_string") {
      const more = tooMany("segments", node.segments, LIMITS.segments);
      if (more) return more;
      for (const segment of node.segments)
        if (
          !isIndex(segment.fromIndex) ||
          !isIndex(segment.toIndex) ||
          segment.fromIndex > segment.toIndex
        )
          return `A segment runs from LED ${segment.fromIndex} to ${segment.toIndex}: it needs whole numbers, from no more than to.`;
    }
    return null;
  }

  if (table === "sequences") {
    const sequence = doc as SequenceFields;
    if (
      !Number.isInteger(sequence.numFrames) ||
      !(sequence.numFrames >= 1 && sequence.numFrames <= LIMITS.numFrames)
    )
      return `A sequence has 1 to ${LIMITS.numFrames} frames, not ${sequence.numFrames}.`;
    const problem =
      tooLong("The name", sequence.name, LIMITS.name) ??
      tooMany("tracks", sequence.tracks, LIMITS.tracks);
    if (problem) return problem;
    for (const track of sequence.tracks) {
      const trackProblem =
        tooLong("A track's id", track.id, LIMITS.id) ??
        tooLong("A track's name", track.name, LIMITS.name) ??
        tooMany("effects on one track", track.events, LIMITS.eventsPerTrack);
      if (trackProblem) return trackProblem;
      for (const event of track.events) {
        if (
          !Number.isInteger(event.startFrame) ||
          !Number.isInteger(event.endFrame) ||
          !(
            event.startFrame >= 0 &&
            event.startFrame < event.endFrame &&
            event.endFrame <= sequence.numFrames
          )
        )
          return `An effect runs from frame ${event.startFrame} to ${event.endFrame}: it needs whole frames with 0 <= start < end <= ${sequence.numFrames}.`;
        const problem =
          tooLong("An effect's id", event.id, LIMITS.id) ??
          tooLong("An effect's name", event.effectDefinitionId, LIMITS.id) ??
          (event.appliesTo.kind === "nodes"
            ? tooMany(
                "nodes on one effect",
                event.appliesTo.nodeIds,
                LIMITS.appliesTo,
              )
            : null) ??
          findEffectPropsProblem(
            event.kind,
            event.effectDefinitionId,
            event.props,
          );
        if (problem) return problem;
      }
    }
    return null;
  }

  const playlist = doc as PlaylistFields;
  return (
    tooLong("The name", playlist.name, LIMITS.name) ??
    tooMany("sequences", playlist.sequenceIds, LIMITS.sequenceIds)
  );
};

/**
 * A row as it's stored: each effect's props parsed by its schema (so only the
 * fields the effect takes are kept). Call after findRowProblem passes.
 */
export const normalizeRow = <
  D extends NodeFields | SequenceFields | PlaylistFields,
>(
  table: EditorTable,
  doc: D,
): D => {
  if (table !== "sequences") return doc;
  const sequence = doc as SequenceFields;
  return {
    ...sequence,
    tracks: sequence.tracks.map((track) => ({
      ...track,
      events: track.events.map((event) => {
        const parsed = parseEffectProps(
          event.kind,
          event.effectDefinitionId,
          event.props,
        );
        if (!parsed.ok || parsed.props === undefined) {
          const { props: _props, ...rest } = event;
          return rest;
        }
        return { ...event, props: parsed.props };
      }),
    })),
  } as D;
};

/** Why a virtual string's segments don't fit the strings they point at, or null. */
export const findSegmentRangeProblem = (
  node: NodeFields,
  nodes: ProjectRows["nodes"],
): string | null => {
  if (node.kind !== "virtual_string") return null;
  for (const segment of node.segments) {
    const target = nodes.get(segment.nodeId);
    if (target?.kind !== "string") continue; // dropped by repairReferences
    if (segment.toIndex > target.ledCount - 1)
      return `A segment runs to LED ${segment.toIndex}, past the end of '${target.name}' (${target.ledCount} LEDs, 0 to ${target.ledCount - 1}).`;
  }
  return null;
};

/** Whether following parents from this node comes back to it. */
export const hasParentCycle = (key: string, nodes: ProjectRows["nodes"]) => {
  const seen = new Set<string>([key]);
  let parent = nodes.get(key)?.parentId ?? null;
  while (parent !== null) {
    if (parent === key) return true;
    // A loop further up that this node only hangs below.
    if (seen.has(parent)) return false;
    seen.add(parent);
    parent = nodes.get(parent)?.parentId ?? null;
  }
  return false;
};

/**
 * Fixes every reference that points at nothing, in place, and says what it
 * changed. `formerParents` has the parent each deleted node had, so a deleted
 * folder's children move up to its parent (or further, if that's gone too).
 * - a node whose parent isn't a folder any more moves to the nearest folder
 *   above it that's still there, or the top level;
 * - a segment on a string that's gone is dropped, and one that runs past the
 *   end of its string (it got shorter) is cut to fit, or dropped if nothing's
 *   left;
 * - appliesTo entries and playlist entries for missing rows are dropped.
 */
export const repairReferences = (
  rows: ProjectRows,
  formerParents: Map<string, string | null>,
): Repair[] => {
  const repairs: Repair[] = [];
  const { nodes, sequences, playlists } = rows;

  const isFolder = (key: string) => nodes.get(key)?.kind === "folder";
  // The nearest folder above a deleted one that's still there, never the
  // node being moved itself.
  const nearestFolder = (start: string | null, self: string) => {
    const seen = new Set<string>();
    let key = start;
    while (key !== null && (key === self || !isFolder(key)) && !seen.has(key)) {
      seen.add(key);
      key = formerParents.get(key) ?? null;
    }
    return key !== null && key !== self && isFolder(key) ? key : null;
  };

  for (const [key, node] of nodes)
    if (node.parentId !== null && !isFolder(node.parentId)) {
      const parentId = nearestFolder(node.parentId, key);
      nodes.set(key, { ...node, parentId });
      repairs.push({
        table: "nodes",
        key,
        reason: parentId
          ? `Its folder was deleted, so it moved to ${parentId}.`
          : "Its folder was deleted, so it moved to the top level.",
      });
    }

  // Moving children up can close a loop (A moved under B while B, A's old
  // child, is deleted). Break any loop at the top level.
  for (const [key, node] of nodes)
    if (hasParentCycle(key, nodes)) {
      nodes.set(key, { ...node, parentId: null });
      repairs.push({
        table: "nodes",
        key,
        reason: "Its folders went in a loop, so it moved to the top level.",
      });
    }

  for (const [key, node] of nodes) {
    if (node.kind !== "virtual_string") continue;
    const segments = node.segments.flatMap((segment) => {
      const target = nodes.get(segment.nodeId);
      if (target?.kind !== "string") return [];
      const last = target.ledCount - 1;
      if (segment.fromIndex > last) return [];
      return [{ ...segment, toIndex: Math.min(segment.toIndex, last) }];
    });
    if (JSON.stringify(segments) !== JSON.stringify(node.segments)) {
      nodes.set(key, { ...node, segments });
      repairs.push({
        table: "nodes",
        key,
        reason:
          "A string it used was deleted or got shorter, so its segments were trimmed.",
      });
    }
  }

  for (const [key, sequence] of sequences) {
    let dropped = 0;
    const tracks = sequence.tracks.map((track) => ({
      ...track,
      events: track.events.map((event) => {
        if (event.appliesTo.kind !== "nodes") return event;
        const nodeIds = event.appliesTo.nodeIds.filter((id) => nodes.has(id));
        dropped += event.appliesTo.nodeIds.length - nodeIds.length;
        return nodeIds.length === event.appliesTo.nodeIds.length
          ? event
          : { ...event, appliesTo: { kind: "nodes" as const, nodeIds } };
      }),
    }));
    if (dropped > 0) {
      sequences.set(key, { ...sequence, tracks });
      repairs.push({
        table: "sequences",
        key,
        reason: `${dropped} of its effects' nodes were deleted, so they were taken off.`,
      });
    }
  }

  for (const [key, playlist] of playlists) {
    const sequenceIds = playlist.sequenceIds.filter((id) => sequences.has(id));
    if (sequenceIds.length !== playlist.sequenceIds.length) {
      playlists.set(key, { ...playlist, sequenceIds });
      repairs.push({
        table: "playlists",
        key,
        reason: "A sequence on it was deleted, so it came off the playlist.",
      });
    }
  }

  return repairs;
};
