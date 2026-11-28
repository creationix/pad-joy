// All sound is synthesised: effects, a gentle generative tune, and the voice.
// Every note comes from one pentatonic scale, so mashing always sounds fine.

import { settings } from "./settings.js";

const GAIN = { off: 0, soft: 0.22, full: 0.75 };
const SCALE = [0, 2, 4, 7, 9];

let ctx = null;
let sfxBus = null;
let musicBus = null;
let musicTimer = 0;
let voicePrimed = false;

function ensure() {
  if (ctx) {
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    return null;
  }
  ctx = new AC();
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(ctx.destination);
  sfxBus = ctx.createGain();
  musicBus = ctx.createGain();
  sfxBus.connect(limiter);
  musicBus.connect(limiter);
  applyLevels();
  return ctx;
}

/** Call from a touch, click or key press: browsers keep audio shut until one. */
export function unlock() {
  if (!ensure()) {
    return;
  }
  if (ctx.state !== "running") {
    ctx.resume().catch(() => {});
  }
  if (!musicTimer) {
    musicTimer = setInterval(musicStep, 300);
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

export function locked() {
  return !ctx || ctx.state !== "running";
}

export function applyLevels() {
  if (!ctx) {
    return;
  }
  sfxBus.gain.setTargetAtTime(GAIN[settings.sfx], ctx.currentTime, 0.05);
  musicBus.gain.setTargetAtTime(GAIN[settings.music] * 0.7, ctx.currentTime, 0.3);
}

function freq(step, base = 261.63) {
  const octave = Math.floor(step / 5);
  const degree = ((step % 5) + 5) % 5;
  return base * 2 ** (octave + SCALE[degree] / 12);
}

function tone(bus, { f, type = "triangle", at = 0, dur = 0.3, vol = 0.3, slide = 1, attack = 0.008 }) {
  if (locked()) {
    return;
  }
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
  amp.connect(bus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

let noiseData = null;

/** A burst of filtered noise whose filter sweeps from one pitch to another. */
function noise(bus, { at = 0, dur = 0.2, vol = 0.3, type = "bandpass", from = 2000, to = 500, q = 1 }) {
  if (locked()) {
    return;
  }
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
  amp.connect(bus);
  source.start(t, Math.random() * 1.5);
  source.stop(t + dur + 0.05);
}

/** The rising whines of triggers being squeezed, by player id. */
const charging = new Map();

export const sfx = {
  /** A target popping; `step` walks up the scale. */
  pop(step) {
    const note = 5 + (step % 10);
    // The pop itself, a bell on the scale, then a little shower of twinkles.
    noise(sfxBus, { dur: 0.12, vol: 0.35, from: 2600, to: 500, q: 1.2 });
    tone(sfxBus, { f: 520, type: "sine", dur: 0.09, vol: 0.3, slide: 0.3 });
    tone(sfxBus, { f: freq(note), dur: 0.45, vol: 0.32 });
    tone(sfxBus, { f: freq(note + 5), type: "sine", dur: 0.3, vol: 0.12 });
    for (let i = 0; i < 4; i++) {
      tone(sfxBus, {
        f: freq(note + 10 + Math.floor(Math.random() * 6)),
        type: "sine",
        at: 0.07 + i * 0.06 + Math.random() * 0.03,
        dur: 0.16,
        vol: 0.09 - i * 0.015,
      });
    }
  },
  /** A face button's burst; one pitch per button. */
  burst(index) {
    tone(sfxBus, { f: freq(index * 2), type: "square", dur: 0.16, vol: 0.12, slide: 1.5 });
    tone(sfxBus, { f: freq(index * 2 + 5), dur: 0.3, vol: 0.2 });
  },
  /** A trigger let go after charging. */
  /** The explosion when a trigger is let go; `power` runs from 0 to 1.5. */
  big(power) {
    const size = Math.min(1, power / 1.5);
    // A deep thump, a roar that closes down, crackles after, and falling chimes.
    tone(sfxBus, { f: 150 - size * 40, type: "sine", dur: 0.6 + size * 0.7, vol: 0.5 + size * 0.3, slide: 0.22 });
    tone(sfxBus, { f: 75, type: "triangle", dur: 0.4 + size * 0.5, vol: 0.25 + size * 0.2, slide: 0.4 });
    noise(sfxBus, { type: "lowpass", dur: 0.5 + size * 0.9, vol: 0.3 + size * 0.35, from: 5000 + size * 3000, to: 120 });
    noise(sfxBus, { type: "highpass", dur: 0.08, vol: 0.2 + size * 0.2, from: 3000, to: 6000 });
    const crackles = Math.round(5 + size * 16);
    for (let i = 0; i < crackles; i++) {
      noise(sfxBus, {
        type: "highpass",
        at: 0.15 + Math.random() * (0.5 + size * 1.1),
        dur: 0.03 + Math.random() * 0.04,
        vol: 0.05 + Math.random() * 0.1,
        from: 2500 + Math.random() * 4000,
        to: 7000,
      });
    }
    const chimes = Math.round(4 + size * 6);
    for (let i = 0; i < chimes; i++) {
      tone(sfxBus, { f: freq(19 - i * 2), type: "sine", at: 0.12 + i * 0.09, dur: 0.5, vol: 0.13 });
    }
  },
  /** Call each frame a trigger is squeezed: a whine that rises with the charge. */
  charge(id, amount) {
    if (locked()) {
      return;
    }
    let voice = charging.get(id);
    if (!voice) {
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
      amp.connect(sfxBus);
      osc.start();
      wobble.start();
      voice = { osc, wobble, filter, amp };
      charging.set(id, voice);
    }
    const t = ctx.currentTime;
    voice.osc.frequency.setTargetAtTime(90 + amount * 340, t, 0.05);
    voice.wobble.frequency.setTargetAtTime(7 + amount * 12, t, 0.05);
    voice.filter.frequency.setTargetAtTime(500 + amount * 2600, t, 0.05);
    voice.amp.gain.setTargetAtTime(0.05 + amount * 0.07, t, 0.05);
  },
  chargeEnd(id) {
    const voice = charging.get(id);
    if (!voice) {
      return;
    }
    charging.delete(id);
    const t = ctx.currentTime;
    voice.amp.gain.setTargetAtTime(0, t, 0.02);
    voice.osc.stop(t + 0.2);
    voice.wobble.stop(t + 0.2);
  },
  /** A charge held too long, leaking away. */
  fizzle() {
    noise(sfxBus, { type: "highpass", dur: 0.35, vol: 0.12, from: 5000, to: 1500 });
    tone(sfxBus, { f: 300, type: "sine", dur: 0.3, vol: 0.12, slide: 0.4 });
  },
  /** A big one taking a hit; each hit lands a little higher. */
  hit(count) {
    tone(sfxBus, { f: 110 + count * 22, type: "sine", dur: 0.3, vol: 0.5, slide: 0.5 });
    noise(sfxBus, { type: "lowpass", dur: 0.15, vol: 0.3, from: 1800, to: 300 });
    tone(sfxBus, { f: freq(5 + count * 2), dur: 0.25, vol: 0.2 });
  },
  /** The golden one: a quick run up the scale. */
  gold() {
    for (let i = 0; i < 10; i++) {
      tone(sfxBus, { f: freq(5 + i), type: "sine", at: i * 0.045, dur: 0.35, vol: 0.2 });
    }
    tone(sfxBus, { f: freq(15), at: 0.45, dur: 0.9, vol: 0.25 });
  },
  /** A buddy hatching: two chirps. */
  hatch() {
    tone(sfxBus, { f: 700, type: "sine", dur: 0.12, vol: 0.28, slide: 1.6 });
    tone(sfxBus, { f: 950, type: "sine", at: 0.13, dur: 0.16, vol: 0.28, slide: 1.7 });
    tone(sfxBus, { f: freq(14), at: 0.13, dur: 0.4, vol: 0.12 });
  },
  dash() {
    noise(sfxBus, { dur: 0.22, vol: 0.3, from: 600, to: 4500, q: 2 });
    tone(sfxBus, { f: 260, type: "sine", dur: 0.18, vol: 0.15, slide: 2.4 });
    tone(sfxBus, { f: 130, type: "sawtooth", dur: 0.2, vol: 0.12, slide: 1.7 });
  },
  /** Hit, and the buddies scatter. */
  ouch() {
    tone(sfxBus, { f: 520, type: "square", dur: 0.14, vol: 0.14, slide: 0.6 });
    tone(sfxBus, { f: 330, type: "square", at: 0.14, dur: 0.22, vol: 0.14, slide: 0.5 });
    noise(sfxBus, { type: "lowpass", dur: 0.2, vol: 0.25, from: 2500, to: 300 });
  },
  /** Knocked out: a slow slide down. */
  ko() {
    tone(sfxBus, { f: 440, type: "triangle", dur: 0.9, vol: 0.3, slide: 0.2 });
    tone(sfxBus, { f: 330, type: "sine", at: 0.1, dur: 0.9, vol: 0.2, slide: 0.2 });
    noise(sfxBus, { type: "lowpass", dur: 0.25, vol: 0.3, from: 2000, to: 200 });
  },
  wake() {
    [5, 7, 9, 10].forEach((step, i) => tone(sfxBus, { f: freq(step), at: i * 0.06, dur: 0.25, vol: 0.2 }));
  },
  /** A dash bouncing off a chaser's shield. */
  clang() {
    tone(sfxBus, { f: 1250, type: "square", dur: 0.25, vol: 0.1 });
    tone(sfxBus, { f: 1870, type: "square", dur: 0.18, vol: 0.07 });
    noise(sfxBus, { type: "highpass", dur: 0.06, vol: 0.2, from: 4000, to: 7000 });
  },
  /** A chaser finished off. */
  squash() {
    tone(sfxBus, { f: 500, type: "sawtooth", dur: 0.4, vol: 0.2, slide: 0.15 });
    noise(sfxBus, { dur: 0.3, vol: 0.4, from: 3000, to: 250, q: 0.8 });
    [10, 12, 14, 15].forEach((step, i) => tone(sfxBus, { f: freq(step), at: 0.15 + i * 0.07, dur: 0.35, vol: 0.2 }));
  },
  /** A chaser arriving. */
  growl() {
    tone(sfxBus, { f: 85, type: "sawtooth", dur: 0.7, vol: 0.16, slide: 0.7, attack: 0.15 });
    tone(sfxBus, { f: 127, type: "sawtooth", dur: 0.7, vol: 0.1, slide: 0.7, attack: 0.15 });
  },
  shoot(kind) {
    if (kind === "spread") {
      for (let i = 0; i < 3; i++) {
        tone(sfxBus, { f: 1400 - i * 150, type: "square", at: i * 0.03, dur: 0.1, vol: 0.09, slide: 0.35 });
      }
      noise(sfxBus, { type: "highpass", dur: 0.08, vol: 0.15, from: 3000, to: 6000 });
    } else if (kind === "bouncer") {
      tone(sfxBus, { f: 300, type: "sine", dur: 0.25, vol: 0.3, slide: 2.6 });
      tone(sfxBus, { f: 150, type: "triangle", dur: 0.15, vol: 0.2, slide: 0.6 });
    } else {
      tone(sfxBus, { f: 900, type: "sawtooth", dur: 0.5, vol: 0.16, slide: 0.15 });
      noise(sfxBus, { dur: 0.5, vol: 0.3, from: 6000, to: 400, q: 1.5 });
      tone(sfxBus, { f: 120, type: "sine", dur: 0.35, vol: 0.4, slide: 0.4 });
    }
  },
  /** A bouncer coming off a wall. */
  bounce() {
    tone(sfxBus, { f: 420, type: "sine", dur: 0.12, vol: 0.2, slide: 1.8 });
  },
  powerup() {
    [5, 7, 9, 10, 12, 14].forEach((step, i) => tone(sfxBus, { f: freq(step), type: "square", at: i * 0.05, dur: 0.18, vol: 0.09 }));
    tone(sfxBus, { f: freq(15), at: 0.3, dur: 0.6, vol: 0.22 });
  },
  boing() {
    tone(sfxBus, { f: 180, type: "sine", dur: 0.25, vol: 0.3, slide: 2.2 });
  },
  sparkle() {
    tone(sfxBus, { f: freq(12 + Math.floor(Math.random() * 6)), type: "sine", dur: 0.12, vol: 0.08 });
  },
  join() {
    [0, 2, 4, 5].forEach((step, i) => tone(sfxBus, { f: freq(5 + step), at: i * 0.09, dur: 0.3, vol: 0.25 }));
  },
  fanfare() {
    [0, 2, 4, 5, 7, 9, 10].forEach((step, i) =>
      tone(sfxBus, { f: freq(5 + step), at: i * 0.11, dur: 0.5, vol: 0.28 }),
    );
    [5, 7, 9].forEach((step) => tone(sfxBus, { f: freq(step), at: 0.8, dur: 1.4, vol: 0.2 }));
  },
};

// Music: a slow bass note under a wandering melody.
const ROOTS = [0, 3, 2, 4];
let beat = 0;
let melody = 5;

function musicStep() {
  if (locked() || settings.music === "off" || document.hidden) {
    return;
  }
  if (beat % 16 === 0) {
    const root = ROOTS[Math.floor(beat / 16) % ROOTS.length];
    tone(musicBus, { f: freq(root - 10), type: "sine", dur: 4.6, vol: 0.3, attack: 0.6 });
    tone(musicBus, { f: freq(root - 5), type: "sine", dur: 4.6, vol: 0.14, attack: 1.2 });
  }
  if (beat % 2 === 0 && Math.random() < 0.65) {
    melody = Math.max(0, Math.min(11, melody + Math.floor(Math.random() * 5) - 2));
    tone(musicBus, { f: freq(melody), type: "sine", dur: 0.9, vol: 0.13, attack: 0.03 });
  }
  beat += 1;
}

let lastSaid = 0;

/**
 * Speaks with the device's own voice. Chatter is dropped while something was
 * said a moment ago; `urgent` cuts in instead, which counting needs.
 */
export function say(text, { urgent = false, queue = false } = {}) {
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
