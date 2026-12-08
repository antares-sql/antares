/*
 * Waves drawn in a tab while the AI agent works on it: filled sine humps that start and end on the baseline
 * (the amplitude follows an envelope that is zero at both edges, so nothing is ever cut off), slowly changing
 * phase and height like a lava lamp.
 */

export interface WaveParams {
   /** Humps across the width */
   cycles: number;
   /** Phase speed (radians per second) */
   speed: number;
   /** Peak height, fraction of the box */
   height: number;
   /** Speed of the slow "breathing" of the height (radians per second) */
   breath: number;
   /** Phase offset, so the waves don't move together */
   offset: number;
}

export const AI_WAVES: WaveParams[] = [
   { cycles: 1.5, speed: 0.55, height: 0.85, breath: 0.31, offset: 0 },
   { cycles: 2.2, speed: -0.4, height: 0.65, breath: 0.23, offset: 2.1 },
   { cycles: 1.1, speed: 0.28, height: 0.5, breath: 0.17, offset: 4.4 }
];

const SAMPLES = 48;

/** Points of the top edge of a wave at time `t` (seconds), in a `width` × `height` box with the baseline at the bottom */
export function wavePoints (wave: WaveParams, t: number, width: number, height: number): [number, number][] {
   const points: [number, number][] = [];
   const breathing = 0.75 + 0.25 * Math.sin(t * wave.breath + wave.offset);
   for (let i = 0; i <= SAMPLES; i++) {
      const x = i / SAMPLES;
      // Zero at both edges, full in the middle
      const envelope = Math.sin(Math.PI * x) ** 0.9;
      // 0..1: the humps never dip below the baseline
      const sine = 0.5 + 0.5 * Math.sin(2 * Math.PI * wave.cycles * x + t * wave.speed + wave.offset);
      const y = height - height * wave.height * breathing * envelope * sine;
      points.push([round(x * width), round(Math.min(height, Math.max(0, y)))]);
   }
   return points;
}

/** SVG path of the filled wave */
export function wavePath (wave: WaveParams, t: number, width: number, height: number): string {
   const points = wavePoints(wave, t, width, height);
   return `M0 ${height} ${points.map(([x, y]) => `L${x} ${y}`).join(' ')} L${width} ${height} Z`;
}

const round = (n: number) => Math.round(n * 100) / 100;
