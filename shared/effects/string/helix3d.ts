import { z } from "zod";
import { defineEffect } from "../defineEffect";
import { useEffectFrame } from "../api";
import { inspectableProps } from "../inspectableProps";
import { sampleThreeColor } from "./color3";

// True 3D corkscrew / DNA helix twisting along the house axis and wrapping
// through height (Y) and depth (Z) so strands spiral over the porch roof,
// down the steps, and across the jetty in 3D perspective.

export const helix3d = defineEffect({
  id: "helix3d",
  name: "3D Helix",
  icon: "🧬",
  props: z.object({
    color1: inspectableProps.color,
    color2: inspectableProps.color,
    color3: inspectableProps.color,
    /** Horizontal direction of the helix axis in degrees (0 = along X). */
    angle: inspectableProps.bounded(0, 360),
    /** Number of intertwined helix strands around the tube. */
    strands: inspectableProps.bounded(1, 8),
    /** Distance in metres for one full corkscrew turn along the axis. */
    pitch: inspectableProps.bounded(0.5, 40),
    /** Full corkscrew turns advanced over the event (negative reverses). */
    speed: inspectableProps.bounded(-20, 20),
    /** 0 = smooth colour blend, 1 = crisp distinct helix bands. */
    sharpness: inspectableProps.bounded(0, 1),
  }),
  defaults: {
    color1: [0, 235, 255],
    color2: [255, 18, 130],
    color3: [255, 185, 20],
    angle: 0,
    strands: 2,
    pitch: 8,
    speed: 3,
    sharpness: 0.4,
  },
  render: function Helix3D({ string, props }) {
    useEffectFrame((f) => {
      const { min, max } = string.bounds;
      const midX = (min.x + max.x) * 0.5;
      const midY = (min.y + max.y) * 0.5;
      const midZ = (min.z + max.z) * 0.5;
      // Normalise Y and perpendicular horizontal extents so the cross-section
      // stays circular on non-square X/Z layouts at any rotation angle.
      const halfX = Math.max(0.25, (max.x - min.x) * 0.5);
      const halfY = Math.max(0.25, (max.y - min.y) * 0.5);
      const halfZ = Math.max(0.25, (max.z - min.z) * 0.5);
      const rad = (props.angle * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const halfPerp = Math.max(
        0.25,
        halfX * Math.abs(sinA) + halfZ * Math.abs(cosA),
      );
      const twoPi = Math.PI * 2;
      const shift = f.ratio * props.speed;

      for (let i = 0; i < string.ledCount; i++) {
        const p = string.getPosition(i);
        const dx = p.x - midX;
        const dy = p.y - midY;
        const dz = p.z - midZ;
        // Distance along the helix axis and perpendicular depth.
        const along = dx * cosA + dz * sinA;
        const perp = -dx * sinA + dz * cosA;
        const phi = Math.atan2(dy / halfY, perp / halfPerp);
        const phase = (phi / twoPi) * props.strands + along / props.pitch - shift;
        const [r, g, b] = sampleThreeColor(
          phase,
          props.color1,
          props.color2,
          props.color3,
          props.sharpness,
        );
        string.setPixel(i, r, g, b);
      }
    });
    return null;
  },
});
