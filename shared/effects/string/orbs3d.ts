import { z } from "zod";
import { defineEffect } from "../defineEffect";
import { useEffectFrame } from "../api";
import { inspectableProps } from "../inspectableProps";
import { distance } from "../../geometry/stringLayout";

// Three glowing 3D coloured orbs weaving on smooth Lissajous orbits through the
// real 3D volume of the house. Uses additive blending so lower tracks show
// through outside the orbs and overlapping orbs mix brightly where they cross.

export const orbs3d = defineEffect({
  id: "orbs3d",
  name: "3D Orbiting Orbs",
  icon: "🔮",
  props: z.object({
    color1: inspectableProps.color,
    color2: inspectableProps.color,
    color3: inspectableProps.color,
    /** Glowing sphere radius in metres. */
    radius: inspectableProps.bounded(0.25, 20),
    /** Full orbit cycles over the event. */
    speed: inspectableProps.bounded(-10, 10),
    /** Brightness multiplier for each orb glow. */
    intensity: inspectableProps.bounded(0.1, 3),
  }),
  defaults: {
    color1: [255, 180, 15],
    color2: [255, 20, 145],
    color3: [0, 235, 255],
    radius: 4.8,
    speed: 1.5,
    intensity: 1.25,
  },
  render: function Orbs3D({ string, props }) {
    useEffectFrame((f) => {
      const { min, max } = string.bounds;
      const sx = max.x - min.x;
      const sy = max.y - min.y;
      const sz = max.z - min.z;
      const t = f.ratio * props.speed * Math.PI * 2;

      const point = (nx: number, ny: number, nz: number) => ({
        x: min.x + sx * nx,
        y: min.y + sy * ny,
        z: min.z + sz * nz,
      });

      const orbs = [
        {
          center: point(
            0.5 + 0.42 * Math.sin(t),
            0.48 + 0.42 * Math.cos(t * 2),
            0.5 + 0.42 * Math.sin(t + 1.1),
          ),
          color: props.color1,
        },
        {
          center: point(
            0.5 + 0.42 * Math.cos(t + 2.1),
            0.48 + 0.42 * Math.sin(t * 2 + 0.7),
            0.5 + 0.42 * Math.cos(t - 0.8),
          ),
          color: props.color2,
        },
        {
          center: point(
            0.5 + 0.42 * Math.sin(-t + 4.2),
            0.48 + 0.42 * Math.cos(t * 1.5 + 2.4),
            0.5 + 0.42 * Math.sin(t * 2 + 2.0),
          ),
          color: props.color3,
        },
      ] as const;

      for (let i = 0; i < string.ledCount; i++) {
        const pos = string.getPosition(i);
        let addR = 0;
        let addG = 0;
        let addB = 0;
        for (const orb of orbs) {
          const d = distance(pos, orb.center);
          if (d >= props.radius) continue;
          // Smooth quadratic falloff for a glowing spherical spotlight look.
          const u = 1 - d / props.radius;
          const level = u * u * props.intensity;
          addR += orb.color[0] * level;
          addG += orb.color[1] * level;
          addB += orb.color[2] * level;
        }
        if (addR <= 0 && addG <= 0 && addB <= 0) continue;
        const [cr, cg, cb] = string.getPixel(i);
        string.setPixel(
          i,
          Math.min(255, Math.round(cr + addR)),
          Math.min(255, Math.round(cg + addG)),
          Math.min(255, Math.round(cb + addB)),
        );
      }
    });
    return null;
  },
});
