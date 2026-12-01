import { expect, it } from "vitest";
import { MappingUIModel } from "./MappingUIModel";
import type { CameraPose } from "./solvePose";

const pose: CameraPose = {
  position: { x: 1, y: 2, z: 3 },
  quaternion: { x: 0, y: 0, z: 0, w: 1 },
  fovDeg: 50,
  aspect: 1.5,
};

it("keeps a view's camera only for the photo it was lined up on", () => {
  const mapping = new MappingUIModel();
  mapping.setView({ readPose: () => pose });
  mapping.useView({ name: "front", photo: "photo-1" }, 1.5);
  expect(mapping.alignmentOf({ name: "front", photo: "photo-1" })?.pose).toBe(
    pose,
  );
  // Re-uploaded, recaptured or a new session's "front": a new photo file.
  expect(
    mapping.alignmentOf({ name: "front", photo: "photo-2" }),
    "a new photo of the same view name was shown as lined up with the old photo's camera",
  ).toBeNull();
  expect(mapping.alignmentOf({ name: "back", photo: "photo-1" })).toBeNull();
});
