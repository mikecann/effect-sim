import { useState } from "react";
import { Button, Modal, Stack, TextInput } from "@mantine/core";
import { useApp } from "../common/AppContext";

const DEFAULT_NAME = "New Playlist";

export default function NewPlaylistModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  const appModel = useApp();
  const project = appModel.getProject();
  // Just the name until Create: the modal stays mounted, so a playlist made
  // up front would be the same one every time it opens.
  const [name, setName] = useState(DEFAULT_NAME);

  const create = () => {
    if (!name.trim()) return;
    project.addPlaylist(project.newPlaylist({ name }));
    setName(DEFAULT_NAME);
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Create New Playlist"
      size="sm"
    >
      <Stack gap="sm">
        <TextInput
          label="Playlist Name"
          value={name}
          autoFocus
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) {
              e.preventDefault();
              create();
            }
          }}
        />
        <Button disabled={!name.trim()} onClick={create}>
          Create Playlist
        </Button>
      </Stack>
    </Modal>
  );
}
