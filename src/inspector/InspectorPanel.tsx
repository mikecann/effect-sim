import { Stack, Text } from "@mantine/core";
import { useApp } from "../common/AppContext";
import { NodesInspector } from "./NodesInspector";
import { NodeInspector } from "./NodeInspector";
import { TrackInspectorWrapper } from "../sequencer/inspector/inspector/TrackInspectorWrapper";
import { EventInspectorWrapper } from "../sequencer/inspector/inspector/EventInspectorWrapper";
import { LoadingState } from "../sequencer/inspector/inspector/LoadingState";
import PlaylistInspector from "./playlist/PlaylistInspector";
import type { AllTrackEventModels } from "../../shared/models/sequencer";
import type { SequenceModel } from "../../shared/models/sequencer/SequenceModel";

export default function InspectorPanel() {
  const app = useApp();

  // Early return if nothing selected
  const selectedEntity = app.selectedEntity;
  if (!selectedEntity)
    return (
      <Stack gap="md" p="md" style={{ height: "100%" }}>
        <Text c="dimmed" size="sm" ta="center" py="xl">
          Select something to inspect it
        </Text>
      </Stack>
    );

  if (selectedEntity.kind === "event") {
    const event = liveEvent(app, selectedEntity.event, selectedEntity.sequence);
    if (!event)
      return (
        <Stack gap="md" p="md" style={{ height: "100%" }}>
          <Text c="dimmed" size="sm" ta="center" py="xl">
            Select something to inspect it
          </Text>
        </Stack>
      );
    return <EventInspectorWrapper event={event} />;
  }

  if (selectedEntity.kind === "track") {
    // As the project has it now, like the event below.
    const track = app.project
      ?.findSequence(selectedEntity.track.sequence.key)
      ?.trackModels.find((t) => t.id === selectedEntity.track.id);
    if (!track)
      return (
        <Stack gap="md" p="md" style={{ height: "100%" }}>
          <Text c="dimmed" size="sm" ta="center" py="xl">
            Select something to inspect it
          </Text>
        </Stack>
      );
    return <TrackInspectorWrapper track={track} />;
  }

  // Single node selection
  if (selectedEntity.kind === "node")
    return <NodeInspector node={selectedEntity.node} />;

  // Virtual string selection (with optional segment selection)
  if (selectedEntity.kind === "virtual_string")
    return <NodeInspector node={selectedEntity.node} />;

  // Multiple nodes selection
  if (selectedEntity.kind === "nodes") {
    const nodes = selectedEntity.nodes;

    if (nodes.length === 0)
      return (
        <Stack gap="md" p="md" style={{ height: "100%" }}>
          <Text c="dimmed" size="sm" ta="center" py="xl">
            Select something to inspect it
          </Text>
        </Stack>
      );

    if (nodes.length === 1) return <NodeInspector node={nodes[0]} />;

    return <NodesInspector nodes={nodes} />;
  }

  // Playlist selection
  if (selectedEntity.kind === "playlist")
    return <PlaylistInspector playlist={selectedEntity.playlist} />;

  return null;
}

/**
 * The selected event (or track, above) as the project has it now. Taking the server's copy of
 * a sequence (a save it changed, an edit from elsewhere) replaces its doc,
 * which leaves the selected event model wrapping the old data: edits through
 * it would never be saved or shown on the lights.
 */
const liveEvent = (
  app: ReturnType<typeof useApp>,
  event: AllTrackEventModels,
  selectedSequence: SequenceModel,
): AllTrackEventModels | null => {
  const sequence = app.project?.findSequence(selectedSequence.key);
  if (!sequence) return null;
  // On any track: dragging an event to another track keeps it selected.
  for (const track of sequence.trackModels) {
    const data = track.data.events.find((e) => e.id === event.id);
    if (!data) continue;
    if (data === event.data) return event;
    return track.findEvent(event.id);
  }
  return null;
};
