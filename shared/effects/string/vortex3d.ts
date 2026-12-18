import { z } from "zod";
import { defineEffect } from "../defineEffect";
import { useEffectFrame } from "../api";
import { inspectableProps } from "../inspectableProps";
import { sampleThreeColor } from "./color3";

// Spinning 3D pinwheel / spiral vortex rotating around a vertical axis in real
// metres. With twist = 0 it sweeps straight radial beams around the yard; with
// non-zero twist the arms curl into a spinning galaxy.

export const vortex3d = defineEffect({
  id: "vortex3d",
  name: "3D Vortex",
  icon: "🌀",
  props: z.object({
    color1: inspectableProps.color,
    color2: inspectableProps.color,
    color3: inspectableProps.color,
    /** Axis position across the house: 0 left, 1 right. */
    centerX: inspectableProps.bounded(0, 1),
    /** Axis position front-to-back: 0 back, 1 front. */
    centerZ: inspectableProps.bounded(0, 1),
    /** Number of coloured spiral arms around the circle. */
    arms: inspectableProps.bounded(1, 12),
    /** Full rotations over the event (negative spins the other way). */
    rotations: inspectableProps.bounded(-20, 20),
    /** Spiral curl in cycles per metre of horizontal distance from the axis. */
    twist: inspectableProps.bounded(-2, 2),
    /** Vertical shear in cycles per metre of height. */
    verticalTwist: inspectableProps.bounded(-2, 2),
    /** 0 = smooth gradient between arms, 1 = crisp contrasting beams. */
    sharpness: inspectableProps.bounded(0, 1),
  }),
  defaults: {
    color1: [255, 180, 18],
    color2: [255, 20, 130],
    color3: [0, 230, 255],
    centerX: 0.6,
    centerZ: 0.48,
    arms: 3,
    rotations: 2,
    twist: 0.12,
    verticalTwist: 0.08,
    sharpness: 0.35,
  },
  render: function Vortex3D({ string, props }) {
    useEffectFrame((f) => {
      const { min, max } = string.bounds;
      const cx = min.x + (max.x - min.x) * props.centerX;
      const cy = (min.y + max.y) * 0.5;
      const cz = min.z + (max.z - min.z) * props.centerZ;
      const spin = f.ratio * props.rotations;
      const twoPi = Math.PI * 2;

      for (let i = 0; i < string.ledCount; i++) {
        const p = string.getPosition(i);
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dz = p.z - cz;
        const theta = Math.atan2(dz, dx);
        const dist = Math.hypot(dx, dz);
        const phase =
          (theta / twoPi) * props.arms +
          dist * props.twist +
          dy * props.verticalTwist -
          spin;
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
