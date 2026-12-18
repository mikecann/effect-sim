import { z } from "zod";
import { defineEffect } from "../defineEffect";
import { useEffectFrame } from "../api";
import { inspectableProps } from "../inspectableProps";
import { sampleThreeColor } from "./color3";

// Volumetric 3D colour field computed from every LED's real (x, y, z) position
// so organic waves drift seamlessly across steps, pillars, porch, and jetty as
// one unified 3D space.

export const plasma3d = defineEffect({
  id: "plasma3d",
  name: "3D Colour Field",
  icon: "🌌",
  props: z.object({
    color1: inspectableProps.color,
    color2: inspectableProps.color,
    color3: inspectableProps.color,
    /** Spatial frequency in radians per metre. */
    scale: inspectableProps.bounded(0.05, 5),
    /** Temporal cycles over the event. */
    speed: inspectableProps.bounded(-10, 10),
    /** Extra vertical emphasis so step height tiers show distinct bands. */
    heightWeight: inspectableProps.bounded(0, 5),
    /** 0 = smooth organic blend, 1 = bolder colour regions. */
    sharpness: inspectableProps.bounded(0, 1),
  }),
  defaults: {
    color1: [255, 175, 15],
    color2: [225, 15, 110],
    color3: [0, 225, 255],
    scale: 0.45,
    speed: 2,
    heightWeight: 2.0,
    sharpness: 0.2,
  },
  render: function Plasma3D({ string, props }) {
    useEffectFrame((f) => {
      const { min, max } = string.bounds;
      const cx = (min.x + max.x) * 0.5;
      const cy = (min.y + max.y) * 0.5;
      const cz = (min.z + max.z) * 0.5;
      const k = props.scale;
      const t = f.ratio * props.speed * Math.PI * 2;

      for (let i = 0; i < string.ledCount; i++) {
        const p = string.getPosition(i);
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dz = p.z - cz;
        const dist = Math.hypot(dx, dy * props.heightWeight, dz);

        const w1 = Math.sin(dx * k + t);
        const w2 = Math.sin(dy * k * props.heightWeight - t * 1.3);
        const w3 = Math.sin(dz * k * 1.4 + t * 0.9);
        const w4 = Math.sin(dist * k * 1.15 - t * 1.5);

        // Map combined interference [-4, 4] smoothly across the 3-colour cycle.
        const phase = (w1 + w2 + w3 + w4) * 0.16 + f.ratio * props.speed * 0.25;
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
