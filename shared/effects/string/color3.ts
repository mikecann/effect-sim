export type Rgb = readonly [number, number, number];

const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);

/** Smoothstep-like S-curve controlled by sharpness in [0, 1]. */
const shapeT = (t: number, sharpness: number): number => {
  if (sharpness <= 0) return t;
  // Blend linear t towards a crisp step at 0.5 as sharpness approaches 1.
  const k = 1 + sharpness * 10;
  const centered = (t - 0.5) * k;
  const s = 0.5 + 0.5 * Math.tanh(centered);
  const edge = 0.5 * Math.tanh(0.5 * k);
  return Math.max(0, Math.min(1, (s - (0.5 - edge)) / (2 * edge)));
};

/**
 * Samples a cyclic 3-colour palette (color1 -> color2 -> color3 -> color1)
 * for any real phase value. Higher sharpness makes bands crisper with narrower
 * transitions between colours.
 */
export function sampleThreeColor(
  phase: number,
  color1: Rgb,
  color2: Rgb,
  color3: Rgb,
  sharpness = 0,
): [number, number, number] {
  const norm = ((phase % 1) + 1) % 1;
  const seg = norm * 3;
  const idx = Math.floor(seg);
  const t = shapeT(seg - idx, sharpness);
  const [from, to]: [Rgb, Rgb] =
    idx === 0 ? [color1, color2] : idx === 1 ? [color2, color3] : [color3, color1];
  return [
    lerp(from[0], to[0], t),
    lerp(from[1], to[1], t),
    lerp(from[2], to[2], t),
  ];
}
