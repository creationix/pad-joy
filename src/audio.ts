// All sound is synthesised: effects, a gentle generative tune, and the voice.
// Every note comes from one five-note scale, so mashing always sounds fine.
// Each theme has its own scale and key, and its own way of popping, bursting,
// exploding and humming along.

import { settings } from "./settings.ts";
import type { Level, Theme } from "./settings.ts";
import type { OrbKind } from "./dungeon.ts";

const GAIN: Record<Level, number> = { off: 0, soft: 0.22, full: 0.75 };
/**
 * A theme's sound: its scale and key note, the wave its tunes are played on,
 * the wave under the music, how full the melody is, and its button burst.
 */
interface Voice {
  scale: readonly number[];
  base: number;
  lead: OscillatorType;
  pad: OscillatorType;
  busy: number;
  burst: { type: OscillatorType; slide: number; up: number };
}

const VOICES: Record<Theme, Voice> = {
  space: { scale: [0, 2, 4, 7, 9], base: 261.63, lead: "triangle", pad: "sine", busy: 0.65, burst: { type: "square", slide: 1.5, up: 0 } },
  ocean: { scale: [0, 2, 5, 7, 9], base: 220, lead: "sine", pad: "sine", busy: 0.5, burst: { type: "sine", slide: 2.2, up: 0 } },
  garden: { scale: [0, 2, 4, 7, 9], base: 293.66, lead: "triangle", pad: "triangle", busy: 0.8, burst: { type: "triangle", slide: 1.25, up: 5 } },
  // A minor scale, low down.
  lava: { scale: [0, 3, 5, 7, 10], base: 196, lead: "triangle", pad: "sawtooth", busy: 0.6, burst: { type: "sawtooth", slide: 0.6, up: 0 } },
  // Dark and thick, with close, uneasy steps.
  oil: { scale: [0, 1, 5, 7, 8], base: 146.83, lead: "triangle", pad: "triangle", busy: 0.4, burst: { type: "triangle", slide: 0.5, up: 0 } },
  // High and glassy, with a leading note that never quite settles.
  ice: { scale: [0, 2, 4, 7, 11], base: 349.23, lead: "sine", pad: "sine", busy: 0.45, burst: { type: "sine", slide: 1, up: 10 } },
};
/** A dungeon level has a theme of its own, whatever the setting says. */
let themeOverride: Theme | null = null;
export function setTheme(name: Theme | null): void {
  themeOverride = name;
}
const themeName = () => themeOverride || settings.theme;
const voice = () => VOICES[themeName()] || VOICES.space;

/** The audio context and the two buses everything plays into. */
interface Rig {
  ctx: AudioContext;
  sfx: GainNode;
  music: GainNode;
}
type Bus = "sfx" | "music";

let rig: Rig | null = null;
let musicTimer = 0;
let voicePrimed = false;

function ensure(): Rig | null {
  if (rig) {
    return rig;
  }
  const AC = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) {
    return null;
  }
  const ctx = new AC();
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(ctx.destination);
  rig = { ctx, sfx: ctx.createGain(), music: ctx.createGain() };
  rig.sfx.connect(limiter);
  rig.music.connect(limiter);
  applyLevels();
  return rig;
}

/** The rig, when sound can be heard. */
function running(): Rig | null {
  return rig && rig.ctx.state === "running" ? rig : null;
}

/** Call from a touch, click or key press: browsers keep audio shut until one. */
export function unlock(): void {
  const made = ensure();
  if (!made) {
    return;
  }
  if (made.ctx.state !== "running") {
    made.ctx.resume().catch(() => {});
  }
  if (!musicTimer) {
    musicTimer = window.setInterval(musicStep, 300);
  }
  if (!voicePrimed && "speechSynthesis" in window) {
    voicePrimed = true;
    try {
      speechSynthesis.speak(new SpeechSynthesisUtterance(""));
    } catch {
      // No voice on this device.
    }
  }
}

export function locked(): boolean {
  return !running();
}

export function applyLevels(): void {
  if (!rig) {
    return;
  }
  rig.sfx.gain.setTargetAtTime(GAIN[settings.sfx], rig.ctx.currentTime, 0.05);
  rig.music.gain.setTargetAtTime(GAIN[settings.music] * 0.7, rig.ctx.currentTime, 0.3);
}

function freq(step: number): number {
  const octave = Math.floor(step / 5);
  const degree = ((step % 5) + 5) % 5;
  return voice().base * 2 ** (octave + (voice().scale[degree] ?? 0) / 12);
}

interface Tone {
  /** The pitch, in hertz. */
  f: number;
  type?: OscillatorType;
  /** Seconds from now. */
  at?: number;
  dur?: number;
  vol?: number;
  /** What the pitch is multiplied by, by the end. */
  slide?: number;
  attack?: number;
}

function tone(bus: Bus, { f, type = voice().lead, at = 0, dur = 0.3, vol = 0.3, slide = 1, attack = 0.008 }: Tone): void {
  const live = running();
  if (!live) {
    return;
  }
  const { ctx } = live;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (slide !== 1) {
    osc.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
  }
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(vol, t + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp);
  amp.connect(live[bus]);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

let noiseData: AudioBuffer | null = null;

interface Noise {
  at?: number;
  dur?: number;
  vol?: number;
  type?: BiquadFilterType;
  /** The filter's pitch at the start and at the end, in hertz. */
  from?: number;
  to?: number;
  q?: number;
}

/** A burst of filtered noise whose filter sweeps from one pitch to another. */
function noise(bus: Bus, { at = 0, dur = 0.2, vol = 0.3, type = "bandpass", from = 2000, to = 500, q = 1 }: Noise): void {
  const live = running();
  if (!live) {
    return;
  }
  const { ctx } = live;
  if (!noiseData) {
    noiseData = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = noiseData.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
  }
  const t = ctx.currentTime + at;
  const source = ctx.createBufferSource();
  source.buffer = noiseData;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(vol, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  source.connect(filter);
  filter.connect(amp);
  amp.connect(live[bus]);
  source.start(t, Math.random() * 1.5);
  source.stop(t + dur + 0.05);
}

/** The rising whines of triggers being squeezed, by player id. */
interface Whine {
  osc: OscillatorNode;
  wobble: OscillatorNode;
  filter: BiquadFilterNode;
  amp: GainNode;
}
const charging = new Map<string, Whine>();

export const sfx = {
  /** A target popping; `step` walks up the scale. */
  pop(step: number): void {
    const note = 5 + (step % 10);
    if (themeName() === "ocean") {
      // A bubble: a bloop that rises, a soft splash, and little ones after it.
      tone("sfx", { f: 260, type: "sine", dur: 0.16, vol: 0.4, slide: 2.6 });
      noise("sfx", { type: "lowpass", dur: 0.18, vol: 0.2, from: 1400, to: 300 });
      tone("sfx", { f: freq(note), at: 0.05, dur: 0.5, vol: 0.28 });
      for (let i = 0; i < 3; i++) {
        tone("sfx", { f: 500 + Math.random() * 600, type: "sine", at: 0.1 + i * 0.07, dur: 0.08, vol: 0.1, slide: 1.8 });
      }
      return;
    }
    if (themeName() === "garden") {
      // A plucked string, its echo a step up, and a puff of petals.
      noise("sfx", { dur: 0.1, vol: 0.2, from: 1200, to: 2400, q: 0.7 });
      tone("sfx", { f: freq(note), dur: 0.35, vol: 0.34, attack: 0.003 });
      tone("sfx", { f: freq(note) * 2, type: "sine", dur: 0.18, vol: 0.14, attack: 0.003 });
      tone("sfx", { f: freq(note + 2), at: 0.09, dur: 0.3, vol: 0.2 });
      return;
    }
    if (themeName() === "lava") {
      // A gout of fire: a low whump, a hiss, and spitting sparks.
      tone("sfx", { f: 170, type: "sine", dur: 0.22, vol: 0.45, slide: 0.4 });
      noise("sfx", { dur: 0.28, vol: 0.3, from: 900, to: 3800, q: 0.8 });
      tone("sfx", { f: freq(note - 5), dur: 0.4, vol: 0.3 });
      for (let i = 0; i < 4; i++) {
        noise("sfx", { type: "highpass", at: 0.06 + Math.random() * 0.25, dur: 0.03, vol: 0.1, from: 3000 + Math.random() * 3000, to: 7000 });
      }
      return;
    }
    if (themeName() === "oil") {
      // A thick glub: a low note sinking, a slow slop, and a bubble coming up after.
      tone("sfx", { f: 150, type: "sine", dur: 0.3, vol: 0.5, slide: 0.45 });
      noise("sfx", { type: "lowpass", dur: 0.35, vol: 0.3, from: 700, to: 150 });
      tone("sfx", { f: freq(note), dur: 0.5, vol: 0.26, attack: 0.03 });
      tone("sfx", { f: 110, type: "sine", at: 0.22, dur: 0.14, vol: 0.3, slide: 2.4 });
      return;
    }
    if (themeName() === "ice") {
      // Glass: a tick, a bell with a glassy overtone, and shards falling after.
      noise("sfx", { type: "highpass", dur: 0.04, vol: 0.3, from: 6000, to: 9000 });
      tone("sfx", { f: freq(note + 5), dur: 0.7, vol: 0.26, attack: 0.002 });
      tone("sfx", { f: freq(note + 5) * 2.76, dur: 0.35, vol: 0.09, attack: 0.002 });
      for (let i = 0; i < 5; i++) {
        tone("sfx", { f: freq(note + 14 - i + Math.floor(Math.random() * 2)), at: 0.05 + i * 0.05, dur: 0.2, vol: 0.08 });
      }
      return;
    }
    // The pop itself, a bell on the scale, then a little shower of twinkles.
    noise("sfx", { dur: 0.12, vol: 0.35, from: 2600, to: 500, q: 1.2 });
    tone("sfx", { f: 520, type: "sine", dur: 0.09, vol: 0.3, slide: 0.3 });
    tone("sfx", { f: freq(note), dur: 0.45, vol: 0.32 });
    tone("sfx", { f: freq(note + 5), type: "sine", dur: 0.3, vol: 0.12 });
    for (let i = 0; i < 4; i++) {
      tone("sfx", {
        f: freq(note + 10 + Math.floor(Math.random() * 6)),
        type: "sine",
        at: 0.07 + i * 0.06 + Math.random() * 0.03,
        dur: 0.16,
        vol: 0.09 - i * 0.015,
      });
    }
  },
  /** A face button's burst; one pitch per button. */
  burst(index: number): void {
    const { type, slide, up } = voice().burst;
    tone("sfx", { f: freq(index * 2 + up), type, dur: 0.16, vol: type === "sine" ? 0.2 : 0.12, slide });
    tone("sfx", { f: freq(index * 2 + up + 5), dur: 0.3, vol: 0.2 });
    if (themeName() === "lava") {
      noise("sfx", { type: "highpass", dur: 0.07, vol: 0.12, from: 2500, to: 6000 });
    } else if (themeName() === "ice") {
      tone("sfx", { f: freq(index * 2 + up + 5) * 2.76, dur: 0.2, vol: 0.06, attack: 0.002 });
    }
  },
  /** The explosion when a trigger is let go; `power` runs from 0 to 1.5. */
  big(power: number): void {
    const size = Math.min(1, power / 1.5);
    // A deep thump, a roar that closes down, crackles after, and falling chimes.
    tone("sfx", { f: 150 - size * 40, type: "sine", dur: 0.6 + size * 0.7, vol: 0.5 + size * 0.3, slide: 0.22 });
    tone("sfx", { f: 75, type: "triangle", dur: 0.4 + size * 0.5, vol: 0.25 + size * 0.2, slide: 0.4 });
    noise("sfx", { type: "lowpass", dur: 0.5 + size * 0.9, vol: 0.3 + size * 0.35, from: 5000 + size * 3000, to: 120 });
    noise("sfx", { type: "highpass", dur: 0.08, vol: 0.2 + size * 0.2, from: 3000, to: 6000 });
    const crackles = Math.round(5 + size * 16);
    for (let i = 0; i < crackles; i++) {
      noise("sfx", {
        type: "highpass",
        at: 0.15 + Math.random() * (0.5 + size * 1.1),
        dur: 0.03 + Math.random() * 0.04,
        vol: 0.05 + Math.random() * 0.1,
        from: 2500 + Math.random() * 4000,
        to: 7000,
      });
    }
    if (themeName() === "ocean") {
      // A wave breaking, and bubbles rising out of it.
      noise("sfx", { type: "lowpass", dur: 1.2 + size, vol: 0.3 + size * 0.2, from: 300, to: 1800 });
      for (let i = 0; i < 6 + size * 8; i++) {
        tone("sfx", { f: 300 + Math.random() * 700, type: "sine", at: 0.2 + Math.random() * (0.6 + size), dur: 0.09, vol: 0.1, slide: 2 });
      }
    } else if (themeName() === "lava") {
      // An eruption: a long growl underneath, and rocks coming down.
      tone("sfx", { f: 55, type: "sawtooth", dur: 1 + size, vol: 0.2 + size * 0.15, slide: 0.6, attack: 0.05 });
      for (let i = 0; i < 4 + size * 6; i++) {
        tone("sfx", { f: 90 + Math.random() * 60, type: "sine", at: 0.3 + Math.random() * (0.5 + size), dur: 0.12, vol: 0.2, slide: 0.5 });
      }
    } else if (themeName() === "ice") {
      // Ice shattering: a crack, and a long fall of splinters.
      noise("sfx", { type: "highpass", dur: 0.12, vol: 0.35, from: 5000, to: 9000 });
      for (let i = 0; i < 10 + size * 14; i++) {
        tone("sfx", { f: 1800 + Math.random() * 3200, type: "sine", at: 0.05 + Math.random() * (0.6 + size), dur: 0.1 + Math.random() * 0.15, vol: 0.07, attack: 0.002 });
      }
    } else if (themeName() === "oil") {
      // A gusher: a long thick roar, and fat bubbles bursting through it.
      noise("sfx", { type: "lowpass", dur: 1.4 + size, vol: 0.35 + size * 0.2, from: 500, to: 90 });
      for (let i = 0; i < 4 + size * 6; i++) {
        tone("sfx", { f: 80 + Math.random() * 70, type: "sine", at: 0.2 + Math.random() * (0.7 + size), dur: 0.18, vol: 0.25, slide: 2.2 });
      }
    } else if (themeName() === "garden") {
      // A flourish of plucked strings, running upward.
      for (let i = 0; i < 5 + size * 5; i++) {
        tone("sfx", { f: freq(5 + i * 2), at: 0.1 + i * 0.06, dur: 0.3, vol: 0.16, attack: 0.003 });
      }
    }
    const chimes = Math.round(4 + size * 6);
    for (let i = 0; i < chimes; i++) {
      tone("sfx", { f: freq(19 - i * 2), type: "sine", at: 0.12 + i * 0.09, dur: 0.5, vol: 0.13 });
    }
  },
  /** Call each frame a trigger is squeezed: a whine that rises with the charge. */
  charge(id: string, amount: number): void {
    const live = running();
    if (!live) {
      return;
    }
    const { ctx } = live;
    let whine = charging.get(id);
    if (!whine) {
      const osc = ctx.createOscillator();
      const wobble = ctx.createOscillator();
      const depth = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const amp = ctx.createGain();
      osc.type = "sawtooth";
      wobble.frequency.value = 9;
      depth.gain.value = 10;
      filter.type = "lowpass";
      amp.gain.value = 0;
      wobble.connect(depth);
      depth.connect(osc.frequency);
      osc.connect(filter);
      filter.connect(amp);
      amp.connect(live.sfx);
      osc.start();
      wobble.start();
      whine = { osc, wobble, filter, amp };
      charging.set(id, whine);
    }
    const t = ctx.currentTime;
    whine.osc.frequency.setTargetAtTime(90 + amount * 340, t, 0.05);
    whine.wobble.frequency.setTargetAtTime(7 + amount * 12, t, 0.05);
    whine.filter.frequency.setTargetAtTime(500 + amount * 2600, t, 0.05);
    whine.amp.gain.setTargetAtTime(0.05 + amount * 0.07, t, 0.05);
  },
  chargeEnd(id: string): void {
    const whine = charging.get(id);
    if (!whine) {
      return;
    }
    charging.delete(id);
    const t = whine.osc.context.currentTime;
    whine.amp.gain.setTargetAtTime(0, t, 0.02);
    whine.osc.stop(t + 0.2);
    whine.wobble.stop(t + 0.2);
  },
  /** A charge held too long, leaking away. */
  fizzle() {
    noise("sfx", { type: "highpass", dur: 0.35, vol: 0.12, from: 5000, to: 1500 });
    tone("sfx", { f: 300, type: "sine", dur: 0.3, vol: 0.12, slide: 0.4 });
  },
  /** A big one taking a hit; each hit lands a little higher. */
  hit(count: number): void {
    tone("sfx", { f: 110 + count * 22, type: "sine", dur: 0.3, vol: 0.5, slide: 0.5 });
    noise("sfx", { type: "lowpass", dur: 0.15, vol: 0.3, from: 1800, to: 300 });
    tone("sfx", { f: freq(5 + count * 2), dur: 0.25, vol: 0.2 });
  },
  /** The golden one: a quick run up the scale. */
  gold() {
    for (let i = 0; i < 10; i++) {
      tone("sfx", { f: freq(5 + i), type: "sine", at: i * 0.045, dur: 0.35, vol: 0.2 });
    }
    tone("sfx", { f: freq(15), at: 0.45, dur: 0.9, vol: 0.25 });
  },
  /** A buddy hatching: two chirps. */
  hatch() {
    tone("sfx", { f: 700, type: "sine", dur: 0.12, vol: 0.28, slide: 1.6 });
    tone("sfx", { f: 950, type: "sine", at: 0.13, dur: 0.16, vol: 0.28, slide: 1.7 });
    tone("sfx", { f: freq(14), at: 0.13, dur: 0.4, vol: 0.12 });
  },
  dash() {
    noise("sfx", { dur: 0.22, vol: 0.3, from: 600, to: 4500, q: 2 });
    tone("sfx", { f: 260, type: "sine", dur: 0.18, vol: 0.15, slide: 2.4 });
    tone("sfx", { f: 130, type: "sawtooth", dur: 0.2, vol: 0.12, slide: 1.7 });
  },
  /** Hit, and the buddies scatter. */
  ouch() {
    tone("sfx", { f: 520, type: "square", dur: 0.14, vol: 0.14, slide: 0.6 });
    tone("sfx", { f: 330, type: "square", at: 0.14, dur: 0.22, vol: 0.14, slide: 0.5 });
    noise("sfx", { type: "lowpass", dur: 0.2, vol: 0.25, from: 2500, to: 300 });
  },
  /** Knocked out: a slow slide down. */
  ko() {
    tone("sfx", { f: 440, type: "triangle", dur: 0.9, vol: 0.3, slide: 0.2 });
    tone("sfx", { f: 330, type: "sine", at: 0.1, dur: 0.9, vol: 0.2, slide: 0.2 });
    noise("sfx", { type: "lowpass", dur: 0.25, vol: 0.3, from: 2000, to: 200 });
  },
  wake() {
    [5, 7, 9, 10].forEach((step, i) => tone("sfx", { f: freq(step), at: i * 0.06, dur: 0.25, vol: 0.2 }));
  },
  /** A dash bouncing off a chaser's shield. */
  clang() {
    tone("sfx", { f: 1250, type: "square", dur: 0.25, vol: 0.1 });
    tone("sfx", { f: 1870, type: "square", dur: 0.18, vol: 0.07 });
    noise("sfx", { type: "highpass", dur: 0.06, vol: 0.2, from: 4000, to: 7000 });
  },
  /** A chaser finished off. */
  squash() {
    tone("sfx", { f: 500, type: "sawtooth", dur: 0.4, vol: 0.2, slide: 0.15 });
    noise("sfx", { dur: 0.3, vol: 0.4, from: 3000, to: 250, q: 0.8 });
    [10, 12, 14, 15].forEach((step, i) => tone("sfx", { f: freq(step), at: 0.15 + i * 0.07, dur: 0.35, vol: 0.2 }));
  },
  /** A chaser arriving. */
  growl() {
    tone("sfx", { f: 85, type: "sawtooth", dur: 0.7, vol: 0.16, slide: 0.7, attack: 0.15 });
    tone("sfx", { f: 127, type: "sawtooth", dur: 0.7, vol: 0.1, slide: 0.7, attack: 0.15 });
  },
  shoot(kind: OrbKind): void {
    if (kind === "spread") {
      for (let i = 0; i < 3; i++) {
        tone("sfx", { f: 1400 - i * 150, type: "square", at: i * 0.03, dur: 0.1, vol: 0.09, slide: 0.35 });
      }
      noise("sfx", { type: "highpass", dur: 0.08, vol: 0.15, from: 3000, to: 6000 });
    } else if (kind === "bouncer") {
      tone("sfx", { f: 300, type: "sine", dur: 0.25, vol: 0.3, slide: 2.6 });
      tone("sfx", { f: 150, type: "triangle", dur: 0.15, vol: 0.2, slide: 0.6 });
    } else {
      tone("sfx", { f: 900, type: "sawtooth", dur: 0.5, vol: 0.16, slide: 0.15 });
      noise("sfx", { dur: 0.5, vol: 0.3, from: 6000, to: 400, q: 1.5 });
      tone("sfx", { f: 120, type: "sine", dur: 0.35, vol: 0.4, slide: 0.4 });
    }
  },
  /** A bouncer coming off a wall. */
  bounce() {
    tone("sfx", { f: 420, type: "sine", dur: 0.12, vol: 0.2, slide: 1.8 });
  },
  powerup() {
    [5, 7, 9, 10, 12, 14].forEach((step, i) => tone("sfx", { f: freq(step), type: "square", at: i * 0.05, dur: 0.18, vol: 0.09 }));
    tone("sfx", { f: freq(15), at: 0.3, dur: 0.6, vol: 0.22 });
  },
  boing() {
    tone("sfx", { f: 180, type: "sine", dur: 0.25, vol: 0.3, slide: 2.2 });
  },
  sparkle() {
    tone("sfx", { f: freq(12 + Math.floor(Math.random() * 6)), type: "sine", dur: 0.12, vol: 0.08 });
  },
  join() {
    [0, 2, 4, 5].forEach((step, i) => tone("sfx", { f: freq(5 + step), at: i * 0.09, dur: 0.3, vol: 0.25 }));
  },
  fanfare() {
    [0, 2, 4, 5, 7, 9, 10].forEach((step, i) =>
      tone("sfx", { f: freq(5 + step), at: i * 0.11, dur: 0.5, vol: 0.28 }),
    );
    [5, 7, 9].forEach((step) => tone("sfx", { f: freq(step), at: 0.8, dur: 1.4, vol: 0.2 }));
  },
};

// Music: a slow bass note under a wandering melody.
const ROOTS = [0, 3, 2, 4];
let beat = 0;
let melody = 5;

function musicStep(): void {
  if (locked() || settings.music === "off" || document.hidden) {
    return;
  }
  const theme = themeName();
  const { pad, busy } = voice();
  if (beat % 16 === 0) {
    const root = ROOTS[Math.floor(beat / 16) % ROOTS.length] ?? 0;
    // A buzzing wave is far louder than a smooth one, so it is played quieter.
    const level = pad === "sawtooth" ? 0.3 : 1;
    tone("music", { f: freq(root - 10), type: pad, dur: 4.6, vol: 0.3 * level, attack: 0.6 });
    tone("music", { f: freq(root - 5), type: pad, dur: 4.6, vol: 0.14 * level, attack: 1.2 });
    if (theme === "lava") {
      // The ground rumbling.
      noise("music", { type: "lowpass", dur: 3.5, vol: 0.25, from: 90, to: 220 });
    }
  }
  if (beat % 2 === 0 && Math.random() < busy) {
    melody = Math.max(0, Math.min(11, melody + Math.floor(Math.random() * 5) - 2));
    tone("music", { f: freq(melody), type: "sine", dur: theme === "ice" ? 1.6 : 0.9, vol: 0.13, attack: 0.03 });
    if (theme === "ice") {
      // Each note rings on an octave up, like struck glass.
      tone("music", { f: freq(melody + 5), type: "sine", at: 0.15, dur: 1.2, vol: 0.05, attack: 0.01 });
    } else if (theme === "garden" && Math.random() < 0.4) {
      // Now and then the tune is answered a step higher.
      tone("music", { f: freq(melody + 2), type: "triangle", at: 0.15, dur: 0.4, vol: 0.07, attack: 0.005 });
    }
  }
  if (theme === "ocean" && Math.random() < 0.12) {
    // A bubble, somewhere.
    tone("music", { f: 350 + Math.random() * 500, type: "sine", dur: 0.1, vol: 0.06, slide: 1.9 });
  } else if (theme === "space" && beat % 8 === 4 && Math.random() < 0.5) {
    // A far-off ping.
    tone("music", { f: freq(15 + Math.floor(Math.random() * 5)), type: "sine", dur: 1.4, vol: 0.04, attack: 0.02 });
  } else if (theme === "oil" && Math.random() < 0.1) {
    // A bubble coming up through the oil.
    tone("music", { f: 70 + Math.random() * 60, type: "sine", dur: 0.2, vol: 0.12, slide: 2 });
  } else if (theme === "lava" && Math.random() < 0.15) {
    // The fire crackling.
    noise("music", { type: "highpass", dur: 0.04, vol: 0.08, from: 3000 + Math.random() * 3000, to: 7000 });
  }
  beat += 1;
}

let lastSaid = 0;

/**
 * Speaks with the device's own voice. Chatter is dropped while something was
 * said a moment ago; `urgent` cuts in instead, which counting needs.
 */
export function say(text: string, { urgent = false, queue = false } = {}): void {
  if (settings.voice === "off" || !("speechSynthesis" in window)) {
    return;
  }
  const now = performance.now();
  if (!urgent && !queue && now - lastSaid < 900) {
    return;
  }
  lastSaid = now;
  try {
    if (!queue) {
      speechSynthesis.cancel();
    }
    const words = new SpeechSynthesisUtterance(text);
    words.volume = settings.voice === "soft" ? 0.35 : 1;
    words.rate = 0.9;
    words.pitch = 1.2;
    speechSynthesis.speak(words);
  } catch {
    // No voice on this device.
  }
}
