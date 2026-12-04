import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { render } from "react-nil";
import { makeAutoObservable, runInAction } from "mobx";
import { EffectScopeContext, type EffectString, type EffectTiming } from "./api";
import { hashSeed } from "../random";
import { boundsOf, normaliseInBounds, type Bounds, type Point3 } from "../geometry/stringLayout";
import { vortex3d } from "./string/vortex3d";
import { helix3d } from "./string/helix3d";
import { plasma3d } from "./string/plasma3d";
import { orbs3d } from "./string/orbs3d";
import { sampleThreeColor } from "./string/color3";
import type { StringEffect } from "./defineEffect";

class Timing implements EffectTiming {
  effectFrame = 0;
  loopCount = 0;
  duration = 90;
  seed = hashSeed("effects-3d-test");
  constructor() {
    makeAutoObservable(this);
  }
  get effectPlaybackRatio() {
    return this.effectFrame / this.duration;
  }
  setFrame(f: number) {
    this.effectFrame = f;
  }
}

class BoxString implements EffectString {
  readonly key = "box-3d";
  readonly ledCount: number;
  readonly bounds: Bounds;
  readonly pixels: Array<[number, number, number]>;
  constructor(private readonly positions: Point3[]) {
    this.ledCount = positions.length;
    this.bounds = boundsOf(positions) ?? {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 1, y: 1, z: 1 },
    };
    this.pixels = Array.from({ length: this.ledCount }, () => [0, 0, 0]);
  }
  setPixel(i: number, r: number, g: number, b: number) {
    this.pixels[i] = [r, g, b];
  }
  setAllPixels(r: number, g: number, b: number) {
    for (let i = 0; i < this.ledCount; i++) this.pixels[i] = [r, g, b];
  }
  getPixel(i: number): [number, number, number] {
    return this.pixels[i] ?? [0, 0, 0];
  }
  clear() {
    this.setAllPixels(0, 0, 0);
  }
  multiplyAll(by: number) {
    for (let i = 0; i < this.ledCount; i++) {
      const [r, g, b] = this.pixels[i];
      this.pixels[i] = [Math.floor(r * by), Math.floor(g * by), Math.floor(b * by)];
    }
  }
  getPosition(i: number): Point3 {
    return this.positions[i] ?? { x: 0, y: 0, z: 0 };
  }
  getNormalisedPosition(i: number): Point3 {
    return normaliseInBounds(this.getPosition(i), this.bounds);
  }
}

const makeGardenGrid = (): Point3[] => {
  const pts: Point3[] = [];
  for (let xi = 0; xi < 10; xi++)
    for (let yi = 0; yi < 3; yi++)
      for (let zi = 0; zi < 3; zi++)
        pts.push({ x: -10 + xi * 2.2, y: -3 + yi * 1.8, z: -4 + zi * 4.5 });
  return pts;
};

const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

const runFrames = async (
  effect: StringEffect,
  string: BoxString,
  frames: number[],
  rawProps: Record<string, unknown> = {},
) => {
  const timing = new Timing();
  timing.setFrame(frames[0]);
  render(
    createElement(
      EffectScopeContext.Provider,
      { value: { timing, target: string.key } },
      createElement(effect.Run, {
        string,
        rawProps: { ...effect.defaults, ...rawProps },
      }),
    ),
  );
  await settle();
  const snapshots: Array<Array<[number, number, number]>> = [
    string.pixels.map((p) => [...p] as [number, number, number]),
  ];
  for (const f of frames.slice(1)) {
    runInAction(() => timing.setFrame(f));
    await settle();
    snapshots.push(string.pixels.map((p) => [...p] as [number, number, number]));
  }
  render(null);
  await settle();
  return snapshots;
};

describe("sampleThreeColor", () => {
  it("wraps negative and >1 phases cleanly with valid RGB bytes", () => {
    const c1 = [255, 0, 0] as const;
    const c2 = [0, 255, 0] as const;
    const c3 = [0, 0, 255] as const;
    expect(sampleThreeColor(0, c1, c2, c3, 0)).toEqual([255, 0, 0]);
    expect(sampleThreeColor(1 / 3, c1, c2, c3, 0)).toEqual([0, 255, 0]);
    expect(sampleThreeColor(4 / 3, c1, c2, c3, 0)).toEqual([0, 255, 0]);
    expect(sampleThreeColor(-1 / 3, c1, c2, c3, 0)).toEqual([0, 0, 255]);
    const sharp = sampleThreeColor(0.5, c1, c2, c3, 1);
    for (const ch of sharp) expect(ch).toBeGreaterThanOrEqual(0);
    for (const ch of sharp) expect(ch).toBeLessThanOrEqual(255);
  });
});

describe("3D spatial effects", () => {
  it("vortex3d varies across 3D azimuth and rotates over time", async () => {
    const string = new BoxString(makeGardenGrid());
    const [f0, f30] = await runFrames(vortex3d, string, [0, 30]);
    expect(new Set(f0.map((p) => p.join(","))).size).toBeGreaterThan(10);
    expect(f30).not.toEqual(f0);
  });

  it("helix3d wraps through Y and Z depth and advances over time", async () => {
    const string = new BoxString(makeGardenGrid());
    const [f0, f25] = await runFrames(helix3d, string, [0, 25]);
    // LEDs at the same X but different (Y, Z) get different helix strand colours.
    const sameXCols = new Set(f0.slice(0, 9).map((p) => p.join(",")));
    expect(sameXCols.size).toBeGreaterThan(3);
    expect(f25).not.toEqual(f0);
  });

  it("plasma3d produces spatially coherent 3D colours that animate cleanly", async () => {
    const string = new BoxString(makeGardenGrid());
    const [f0, f20] = await runFrames(plasma3d, string, [0, 20]);
    expect(new Set(f0.map((p) => p.join(","))).size).toBeGreaterThan(10);
    expect(f20).not.toEqual(f0);
  });

  it("orbs3d renders cleanly over background without leaving stale trails across frames", async () => {
    const string = new BoxString(makeGardenGrid());
    const [f0, f45] = await runFrames(orbs3d, string, [0, 45], {
      background: [10, 20, 40],
      radius: 2.5,
    });
    // Some LEDs are lit brightly by the orbs, distant LEDs hold exact background, and moving orbs don't leave trails.
    expect(f0.some(([r, g, b]) => r > 60 || g > 60 || b > 80)).toBe(true);
    expect(f0.some(([r, g, b]) => r === 10 && g === 20 && b === 40)).toBe(true);
    expect(f45.some(([r, g, b]) => r === 10 && g === 20 && b === 40)).toBe(true);
    expect(f45).not.toEqual(f0);
  });

  it("handles degenerate zero-span bounds without NaN", async () => {
    const flat = new BoxString([{ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }]);
    for (const effect of [vortex3d, helix3d, plasma3d, orbs3d]) {
      const [snap] = await runFrames(effect, flat, [10]);
      for (const [r, g, b] of snap)
        expect(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)).toBe(true);
    }
  });
});
