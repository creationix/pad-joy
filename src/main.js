// Pad Joy: a shared glowing playground. Every gamepad, finger and key does
// something pretty, and nothing can be lost.

import { settings, onChange } from "./settings.js";
import * as audio from "./audio.js";
import { admin } from "./admin.js";

const canvas = document.getElementById("stage");
const g = canvas.getContext("2d");

let W = 0;
let H = 0;
/** One hundredth of the screen's short side: all sizes are in these. */
let U = 1;
let background = null;

const THEMES = {
  space: { bg: ["#04020c", "#150b33"], ambient: "stars", target: "star", hues: [50, 190, 300, 130, 20] },
  ocean: { bg: ["#010c14", "#053049"], ambient: "bubbles", target: "bubble", hues: [180, 205, 160, 300, 45] },
  garden: { bg: ["#04100a", "#10301c"], ambient: "fireflies", target: "flower", hues: [330, 50, 280, 10, 200] },
};

const STYLES = {
  neon: { sat: 100, light: 62, additive: true, outline: false, size: 1 },
  pastel: { sat: 70, light: 78, additive: false, outline: false, size: 1.15 },
  chunky: { sat: 95, light: 56, additive: false, outline: true, size: 1.5 },
};

const DIFFICULTY = {
  easy: { speed: 0.5, size: 1.4, magnet: 1, touchPops: true, count: 7, chase: 13, turn: 1.4, drift: 8, ko: 2, cool: 0.9, guard: "none" },
  medium: { speed: 1, size: 1, magnet: 0, touchPops: true, count: 9, chase: 19, turn: 2, drift: 13, ko: 3, cool: 1.4, guard: "front" },
  hard: { speed: 1.7, size: 0.75, magnet: 0, touchPops: false, count: 11, chase: 26, turn: 2.6, drift: 19, ko: 4, cool: 2, guard: "back" },
};

// Xbox face buttons, in Gamepad API order: A, B, X, Y.
const BUTTONS = [
  { hue: 130, name: "green" },
  { hue: 0, name: "red" },
  { hue: 215, name: "blue" },
  { hue: 50, name: "yellow" },
];
const PLAYER_HUES = [275, 28, 180, 325, 95, 240];
const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const RUMBLE = { off: 0, soft: 0.4, full: 1 };
const SLEEP_AFTER = 25;
const LEAVE_AFTER = 90;
const COMBO_SECONDS = 2;
const AUTO_AFTER = 2.5;
const MAX_CHARGE = 1.5;
/** How long a full charge can be held before it leaks away. */
const FULL_HOLD = 1;
/** A charge let go below this, half of full, only fizzles. */
const MIN_CHARGE = MAX_CHARGE / 2;
const FULL_CHARGE = MAX_CHARGE - 0.05;
/** How long a finger rests before it starts to charge, and how far it may wander. */
const HOLD_AFTER = 0.35;
const HOLD_SLOP = 4;
const MAX_PARTICLES = 700;
/** Pops that hatch a buddy, and buddies that make a parade. */
const FEED = 4;
const PARADE = 6;
/** Button bursts a big one takes; a full charge does it in one. */
const BIG_HITS = 5;
const GOLD_HUE = 48;
const DANGER = {
  off: { chasers: 0, drifters: 0 },
  some: { chasers: 1, drifters: 2 },
  lots: { chasers: 2, drifters: 4 },
};
/**
 * Weapons, picked up as floating orbs. One replaces the dash until its shots
 * run out. Shots obey a chaser's shield as a dash does, except the comet.
 */
const WEAPONS = {
  // A fan of short-range bolts.
  spread: { name: "Multi shot", hue: 25, ammo: 6, shots: 5, fan: 0.26, speed: 115, life: 0.55, r: 1.3, bounces: 0, pierce: false },
  // One slow ball that bounces off the walls, and so can come at a chaser from behind.
  bouncer: { name: "Bouncer", hue: 165, ammo: 4, shots: 1, fan: 0, speed: 75, life: 7, r: 2.3, bounces: 6, pierce: false },
  // One fast shot that goes through everything, shields included.
  comet: { name: "Comet", hue: 275, ammo: 3, shots: 1, fan: 0, speed: 175, life: 1.6, r: 2.8, bounces: 0, pierce: true },
};
const PICKUP_LIFE = 20;
/** How many of one weapon stack, and the most shots a player can bank. */
const MAX_STACK = 3;
const MAX_AMMO = 12;
/** A fully charged explosion's ring of shots, and what it costs in ammo. */
const NOVA_SHOTS = 12;
const NOVA_COST = 3;
/** How much of its speed a player keeps while charging. */
const CHARGE_PACE = 0.3;
const DASH_TIME = 0.2;
const DASH_SPEED = 200;
/** How long a hit or a waking player can't be hurt again. */
const SAFE_AFTER = 2;
const STRAY_LIFE = 10;

const players = new Map();
const particles = [];
const targets = [];
const floaters = [];
const ambient = [];
let joined = 0;
let popStep = 0;
let tapStep = 0;
let spawnWait = 0;
let spawned = 0;
const rockets = [];
const chasers = [];
const drifters = [];
/** Buddies knocked loose, for anyone to gather up before they fade. */
const strays = [];
let chaserWait = 4;
const pickups = [];
const shots = [];
let pickupWait = 8;
/** Fingers come and go, so everything touch earns is kept by one crew. */
const crew = { kind: "crew", x: 0, y: 0, r: 3, hue: 0, feed: 0, buddies: [], level: 0, paradeIn: 0, pad: null };
let jar = [];
let celebrating = 0;
let celebrateTick = 0;
let cornerHold = 0;
let cornerLatch = false;
let clock = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const theme = () => THEMES[settings.theme];
const style = () => STYLES[settings.style];
const difficulty = () => DIFFICULTY[settings.difficulty];

function color(hue, alpha = 1, lighter = 0) {
  const s = style();
  return `hsla(${hue}, ${s.sat}%, ${Math.min(96, s.light + lighter)}%, ${alpha})`;
}

function resize() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  U = Math.min(W, H) / 100;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintBackground();
}

function paintBackground() {
  background = g.createLinearGradient(0, 0, 0, H);
  background.addColorStop(0, theme().bg[0]);
  background.addColorStop(1, theme().bg[1]);
}

function applySettings() {
  paintBackground();
  audio.applyLevels();
  canvas.style.opacity = settings.brightness === "dim" ? "0.5" : "1";
  if (settings.play === "poke") {
    targets.length = 0;
  }
  if (settings.play !== "count") {
    jar = [];
    celebrating = 0;
  }
}

// ---------------------------------------------------------------- effects

function spark(x, y, hue, speed, life, radius) {
  if (particles.length >= MAX_PARTICLES) {
    particles.shift();
  }
  const angle = rand(0, Math.PI * 2);
  const v = rand(0.3, 1) * speed * U;
  particles.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life, max: life, hue, r: radius });
}

function floater(text, x, y, hue, size = 12) {
  floaters.push({ text, x, y, hue, size, life: 1.6, max: 1.6 });
}

/** A burst of colour that also pops any target it reaches. */
function burst(x, y, hue, power = 1, player = null) {
  const count = Math.round(16 * power);
  for (let i = 0; i < count; i++) {
    spark(x, y, hue + rand(-18, 18), 55 * Math.sqrt(power), rand(0.5, 1.1), rand(0.8, 1.8) * Math.sqrt(power));
  }
  const reach = (9 + 6 * power) * U;
  shove(x, y, reach, power);
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    if (Math.hypot(t.x - x, t.y - y) < reach + t.r * U) {
      hitTarget(i, player, Math.max(1, Math.round(power)));
    }
  }
}

function rumble(player, strong, weak, ms) {
  const level = RUMBLE[settings.rumble];
  const motor = player?.pad?.vibrationActuator;
  if (!level || !motor?.playEffect) {
    return;
  }
  try {
    const playing = motor.playEffect("dual-rumble", {
      startDelay: 0,
      duration: ms,
      strongMagnitude: Math.min(1, strong * level),
      weakMagnitude: Math.min(1, weak * level),
    });
    playing?.catch?.(() => {});
  } catch {
    // This pad or browser can't rumble.
  }
}

// ---------------------------------------------------------------- targets

function spawnTarget() {
  const d = difficulty();
  const angle = rand(0, Math.PI * 2);
  // Most are ordinary. Now and then comes a golden one, which sets off all
  // the others, or a big one, which takes several hits or one full charge.
  spawned += 1;
  let kind = "normal";
  if (spawned % 37 === 0 && !targets.some((t) => t.kind === "big")) {
    kind = "big";
  } else if (spawned % 25 === 0 && !targets.some((t) => t.kind === "gold")) {
    kind = "gold";
  }
  targets.push({
    kind,
    hits: kind === "big" ? BIG_HITS : 1,
    shake: 0,
    x: rand(0.2, 0.8) * W,
    y: rand(0.2, 0.75) * H,
    vx: Math.cos(angle),
    vy: Math.sin(angle),
    r: kind === "big" ? 11 : kind === "gold" ? 5.5 * d.size : 4.5 * d.size,
    hue: kind === "gold" ? GOLD_HUE : pick(theme().hues),
    age: 0,
    turn: rand(-0.6, 0.6),
    phase: rand(0, 6),
  });
}

/** A burst reached a target: a big one takes it as a hit, the rest pop. */
function hitTarget(index, player, strength) {
  const t = targets[index];
  if (t.kind === "big") {
    t.hits -= strength;
    t.shake = 1;
    if (t.hits > 0) {
      for (let i = 0; i < 14; i++) {
        spark(t.x, t.y, t.hue + rand(-20, 20), 50, rand(0.4, 0.9), rand(0.8, 1.6));
      }
      audio.sfx.hit(BIG_HITS - t.hits);
      rumble(player, 0.8, 0.3, 120);
      return;
    }
  }
  popTarget(index, player);
}

function popTarget(index, player) {
  const [t] = targets.splice(index, 1);
  for (let i = 0; i < 22; i++) {
    spark(t.x, t.y, t.hue + rand(-15, 15), 45, rand(0.5, 1.2), rand(0.8, 2));
  }
  audio.sfx.pop(popStep++);
  rumble(player, 0.5, 0.8, 110);
  if (t.kind === "gold") {
    // A chain reaction: every ordinary target goes off, one after another.
    audio.sfx.gold();
    audio.say("Wow!");
    for (let i = 0; i < 40; i++) {
      spark(t.x, t.y, GOLD_HUE + rand(-10, 10), 80, rand(0.7, 1.5), rand(0.8, 2.2));
    }
    let delay = 0.2;
    for (const other of targets) {
      if (other.kind === "normal" && other.fuse === undefined) {
        other.fuse = delay;
        other.by = player;
        delay += 0.13;
      }
    }
  } else if (t.kind === "big") {
    audio.sfx.big(MAX_CHARGE);
    for (let i = 0; i < 80; i++) {
      spark(t.x, t.y, rand(0, 360), 95, rand(0.8, 1.8), rand(1, 2.6));
    }
    for (const p of players.values()) {
      rumble(p, 1, 0.7, 400);
    }
  }
  feed(player?.kind === "touch" ? crew : player, t.hue, t.kind === "big" ? FEED : 1);
  if (settings.play === "count" && celebrating <= 0) {
    jar.push(t.hue);
    floater(String(jar.length), t.x, t.y, t.hue, 16);
    audio.say(NUMBERS[jar.length - 1], { urgent: true });
    if (jar.length >= 10) {
      celebrating = 4;
      celebrateTick = 0.7;
      audio.sfx.fanfare();
      audio.say("Hooray!", { queue: true });
      for (const p of players.values()) {
        rumble(p, 1, 1, 600);
      }
    }
  }
}

/** Credits pops to whoever made them; enough of them hatch a buddy. */
function feed(owner, hue, amount) {
  if (!owner) {
    return;
  }
  owner.feed += amount;
  while (owner.feed >= FEED) {
    owner.feed -= FEED;
    owner.buddies.push({ x: owner.x, y: owner.y, hue, phase: rand(0, 6) });
    audio.sfx.hatch();
    rumble(owner, 0.4, 0.9, 180);
    for (let i = 0; i < 18; i++) {
      spark(owner.x, owner.y, hue + rand(-15, 15), 40, rand(0.5, 1), rand(0.7, 1.5));
    }
    if (owner.buddies.length >= PARADE && owner.paradeIn <= 0) {
      owner.paradeIn = 0.9;
    }
  }
}

/** Everyone who can keep buddies: each avatar, and the touch crew. */
function owners() {
  const list = [crew];
  for (const p of players.values()) {
    if (p.kind !== "touch") {
      list.push(p);
    }
  }
  return list;
}

function updateBuddies(dt) {
  for (const owner of owners()) {
    // A full line of buddies takes off as fireworks, and leaves a gold star.
    if (owner.paradeIn > 0) {
      owner.paradeIn -= dt;
      if (owner.paradeIn <= 0) {
        owner.buddies.forEach((b, i) => {
          rockets.push({ x: b.x, y: b.y, vx: rand(-30, 30) * U, vy: -rand(45, 75) * U, hue: b.hue, fuse: 0.45 + i * 0.2 });
        });
        owner.buddies = [];
        owner.level += 1;
        owner.boing = 1;
        audio.sfx.fanfare();
        audio.say("Hooray!", { queue: true });
        rumble(owner, 1, 1, 700);
      }
    }
    let leader = owner;
    let gap = (owner.r * 0.8 + 2.4) * U;
    for (const b of owner.buddies) {
      const dx = leader.x - b.x;
      const dy = leader.y - b.y;
      const distance = Math.hypot(dx, dy);
      if (distance > gap) {
        const pull = (1 - gap / distance) * Math.min(1, dt * 10);
        b.x += dx * pull;
        b.y += dy * pull;
      }
      leader = b;
      gap = 4.6 * U;
    }
  }
  const drag = Math.exp(-dt * 1.5);
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.fuse -= dt;
    r.vx *= drag;
    r.vy *= drag;
    r.x = Math.max(6 * U, Math.min(W - 6 * U, r.x + r.vx * dt));
    r.y = Math.max(8 * U, r.y + r.vy * dt);
    spark(r.x, r.y, r.hue, 8, rand(0.3, 0.6), rand(0.5, 1));
    if (r.fuse <= 0) {
      rockets.splice(i, 1);
      for (let n = 0; n < 45; n++) {
        spark(r.x, r.y, r.hue + rand(-25, 25), 85, rand(0.7, 1.6), rand(0.8, 2.2));
      }
      audio.sfx.pop(popStep++);
    }
  }
}

function updateTargets(dt) {
  const d = difficulty();
  if (settings.play === "poke") {
    return;
  }
  spawnWait -= dt;
  if (targets.length < d.count && spawnWait <= 0) {
    spawnTarget();
    spawnWait = 0.5;
  }
  const speed = d.speed * 7 * U;
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    t.age += dt;
    t.shake = Math.max(0, t.shake - dt * 3);
    if (t.fuse !== undefined) {
      t.fuse -= dt;
      if (t.fuse <= 0) {
        popTarget(i, t.by);
        continue;
      }
    }
    if (t.kind === "gold" && Math.random() < dt * 14) {
      spark(t.x + rand(-1, 1) * t.r * U, t.y + rand(-1, 1) * t.r * U, GOLD_HUE, 6, rand(0.4, 0.8), rand(0.4, 0.9));
    }
    // Wander: the heading turns slowly, and now and then picks a new curve.
    const heading = Math.atan2(t.vy, t.vx) + t.turn * dt;
    if (Math.random() < dt * 0.4) {
      t.turn = rand(-0.8, 0.8);
    }
    t.vx = Math.cos(heading);
    t.vy = Math.sin(heading);
    let pullX = 0;
    let pullY = 0;
    for (const p of players.values()) {
      const dx = p.x - t.x;
      const dy = p.y - t.y;
      const distance = Math.hypot(dx, dy);
      const reach = (p.r + t.r) * U;
      if (t.age > 0.4 && distance < reach && !p.auto && t.kind !== "big" && !(p.ko > 0) && (d.touchPops || p.charge > 0.2 || p.dash > 0)) {
        popTarget(i, p);
        pullX = NaN;
        break;
      }
      if (d.magnet && t.kind !== "big" && !p.asleep && distance < 32 * U && distance > 1) {
        pullX += (dx / distance) * d.magnet * 9 * U;
        pullY += (dy / distance) * d.magnet * 9 * U;
      }
    }
    if (Number.isNaN(pullX)) {
      continue;
    }
    const pace = t.kind === "big" ? speed * 0.4 : speed;
    t.x += (t.vx * pace + pullX) * dt;
    t.y += (t.vy * pace + pullY) * dt;
    const edge = t.r * U;
    if (t.x < edge) { t.x = edge; t.vx = Math.abs(t.vx); }
    if (t.x > W - edge) { t.x = W - edge; t.vx = -Math.abs(t.vx); }
    if (t.y < edge) { t.y = edge; t.vy = Math.abs(t.vy); }
    if (t.y > H - edge) { t.y = H - edge; t.vy = -Math.abs(t.vy); }
  }
}

// ---------------------------------------------------------------- baddies

function danger() {
  return settings.play === "poke" ? DANGER.off : DANGER[settings.danger];
}

/**
 * Baddies leave alone anyone who isn't steering: a player on auto-move, one
 * asleep, or the grown-up in the settings panel. So a toddler who only
 * presses buttons is never chased or hurt.
 */
function canBeChased(p) {
  return p.kind !== "touch" && !p.auto && !p.asleep && !p.driving && p.ko <= 0;
}

function canBeHurt(p) {
  return canBeChased(p) && p.safe <= 0 && p.dash <= 0;
}

function score(p) {
  return p.level * PARADE + p.buddies.length + p.feed / FEED;
}

/** A spot on the edge of the screen, as far from the players as it can find. */
function edgeSpot() {
  let best = null;
  let bestDistance = -1;
  for (let i = 0; i < 8; i++) {
    const side = Math.floor(rand(0, 4));
    const spot =
      side === 0 ? { x: rand(0, W), y: 0 }
      : side === 1 ? { x: W, y: rand(0, H) }
      : side === 2 ? { x: rand(0, W), y: H }
      : { x: 0, y: rand(0, H) };
    let nearest = Infinity;
    for (const p of players.values()) {
      nearest = Math.min(nearest, Math.hypot(p.x - spot.x, p.y - spot.y));
    }
    if (nearest > bestDistance) {
      bestDistance = nearest;
      best = spot;
    }
  }
  return best;
}

/** A short, fast lunge. Nothing can hurt a dashing player, and it can strike a chaser. */
function startDash(p) {
  if (p.cool > 0 || p.ko > 0) {
    return;
  }
  if (p.weapon) {
    shoot(p);
    return;
  }
  const push = Math.hypot(p.moveX, p.moveY);
  p.dashX = push > 0.3 ? p.moveX / push : p.faceX;
  p.dashY = push > 0.3 ? p.moveY / push : p.faceY;
  p.dash = DASH_TIME;
  p.strike = DASH_TIME + 0.1;
  p.cool = difficulty().cool;
  p.coolMax = p.cool;
  p.boing = 0.4;
  p.fierce = 0.5;
  audio.sfx.dash();
  rumble(p, 0.2, 0.8, 90);
}

/** A baddie got a player: its buddies scatter, or with none to lose, it's out cold. */
/** How many power-ups a player holds, counting each level of a stack. */
function held(p) {
  return Object.values(p.mods).reduce((sum, level) => sum + level, 0);
}

/**
 * A player knocked out another who held more power-ups: half of them, picked
 * at random and rounded down, go to the winner. One more always falls as an
 * orb for anyone to take.
 */
function plunder(winner, loser) {
  const total = held(loser);
  if (winner === loser || total <= held(winner)) {
    return;
  }
  const pile = Object.keys(loser.mods).flatMap((kind) => Array(loser.mods[kind]).fill(kind));
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(rand(0, i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  const stolen = pile.splice(0, Math.floor(total / 2));
  const dropped = pile.splice(0, 1);
  // What's left in the pile, the loser keeps, with its share of the shots.
  loser.mods = {};
  for (const kind of pile) {
    loser.mods[kind] = (loser.mods[kind] || 0) + 1;
  }
  loser.ammo = pile.length ? Math.max(1, Math.round((loser.ammo * pile.length) / total)) : 0;
  loser.weapon = pile.length ? (pile.includes(loser.weapon) ? loser.weapon : pile[0]) : null;
  for (const kind of stolen) {
    winner.mods[kind] = Math.min(MAX_STACK, (winner.mods[kind] || 0) + 1);
    winner.weapon = kind;
    winner.ammo = Math.min(MAX_AMMO, winner.ammo + WEAPONS[kind].ammo);
    for (let n = 0; n < 14; n++) {
      spark(winner.x, winner.y, WEAPONS[kind].hue + rand(-15, 15), 50, rand(0.4, 0.9), rand(0.7, 1.5));
    }
  }
  for (const kind of dropped) {
    pickups.push({ kind, x: loser.x + rand(-8, 8) * U, y: loser.y + rand(-8, 8) * U, age: 0, phase: rand(0, 6) });
  }
  if (stolen.length) {
    winner.boing = 1;
    audio.sfx.powerup();
    rumble(winner, 0.5, 1, 250);
  }
}

function hurt(p, fromX, fromY, by = null) {
  const dx = p.x - fromX;
  const dy = p.y - fromY;
  const distance = Math.hypot(dx, dy) || 1;
  p.vx = (dx / distance) * 70 * U;
  p.vy = (dy / distance) * 70 * U;
  for (let i = 0; i < 20; i++) {
    spark(p.x, p.y, 355 + rand(-10, 10), 55, rand(0.4, 0.9), rand(0.8, 1.6));
  }
  if (p.buddies.length) {
    for (const b of p.buddies) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(25, 50) * U;
      strays.push({ x: b.x, y: b.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, hue: b.hue, phase: b.phase, age: 0 });
    }
    p.buddies = [];
    p.paradeIn = 0;
    p.safe = SAFE_AFTER;
    audio.sfx.ouch();
    rumble(p, 1, 0.5, 300);
  } else {
    p.ko = difficulty().ko;
    p.charge = 0;
    letGo(p);
    audio.sfx.chargeEnd(p.id);
    audio.sfx.ko();
    audio.say("Uh oh!");
    if (by) {
      plunder(by, p);
    }
    rumble(p, 1, 1, 500);
  }
}

function killChaser(index, by) {
  const [c] = chasers.splice(index, 1);
  chaserWait = 6;
  for (let n = 0; n < 50; n++) {
    spark(c.x, c.y, 310 + rand(-30, 30), 80, rand(0.6, 1.4), rand(0.8, 2.2));
  }
  audio.sfx.squash();
  rumble(by, 0.9, 0.6, 250);
  feed(by, 310, FEED / 2);
}

/**
 * Sends out one shot along each angle, made of everything the player holds.
 * Weapons stack: each kind held adds its trait to every shot, so multi shot
 * plus bouncer is bouncing balls, and a comet on top sends them through
 * shields. A second or third of the same kind makes its trait stronger.
 */
function volley(p, angles) {
  const { spread = 0, bouncer = 0, comet = 0 } = p.mods;
  const mixed = spread && (bouncer || comet);
  const speed = comet ? WEAPONS.comet.speed : spread ? WEAPONS.spread.speed : WEAPONS.bouncer.speed;
  const size = (comet ? WEAPONS.comet.r * (1 + (comet - 1) * 0.2) : bouncer ? WEAPONS.bouncer.r : WEAPONS.spread.r) * (mixed ? 0.7 : 1);
  const life = bouncer ? (spread ? 4 : WEAPONS.bouncer.life) : comet ? WEAPONS.comet.life * (spread ? 0.6 : 1) : WEAPONS.spread.life;
  for (const angle of angles) {
    shots.push({
      owner: p.id,
      x: p.x + Math.cos(angle) * p.r * U,
      y: p.y + Math.sin(angle) * p.r * U,
      vx: Math.cos(angle) * speed * U,
      vy: Math.sin(angle) * speed * U,
      r: size,
      hue: WEAPONS[p.weapon].hue,
      life,
      bounces: bouncer * WEAPONS.bouncer.bounces,
      pierce: comet > 0,
      // Plain bolts stop at the first thing they hit; the rest carry on.
      stops: !bouncer && !comet,
      last: null,
    });
  }
  for (const kind of Object.keys(p.mods)) {
    audio.sfx.shoot(kind);
  }
}

/** Uses up shots; with none left the weapons are gone and the dash is back. */
function spend(p, amount) {
  p.ammo -= amount;
  if (p.ammo <= 0) {
    p.weapon = null;
    p.mods = {};
    p.ammo = 0;
  }
}

/** Fires what a player holds, the way it is steering or facing. */
function shoot(p) {
  const count = p.mods.spread ? 3 + p.mods.spread * 2 : 1;
  const push = Math.hypot(p.moveX, p.moveY);
  const aim = push > 0.3 ? Math.atan2(p.moveY, p.moveX) : Math.atan2(p.faceY, p.faceX);
  const angles = [];
  for (let i = 0; i < count; i++) {
    angles.push(aim + (i - (count - 1) / 2) * WEAPONS.spread.fan);
  }
  volley(p, angles);
  rumble(p, p.mods.comet ? 0.9 : 0.4, 0.6, p.mods.comet ? 200 : 90);
  spend(p, 1);
  p.cool = 0.35;
  p.coolMax = 0.35;
  p.fierce = 0.3;
  p.vx -= Math.cos(aim) * 25 * U;
  p.vy -= Math.sin(aim) * 25 * U;
}

/**
 * A fully charged explosion from a player holding a weapon: the weapon fires
 * all the way round. It costs as much as a few ordinary shots.
 */
function nova(p) {
  const count = NOVA_SHOTS + (p.mods.spread || 0) * 4;
  const turn = rand(0, Math.PI * 2);
  const angles = [];
  for (let i = 0; i < count; i++) {
    angles.push(turn + (i * Math.PI * 2) / count);
  }
  volley(p, angles);
  spend(p, NOVA_COST);
  p.fierce = 0.6;
}

function updateWeapons(dt) {
  // Orbs turn up now and then, while someone with an avatar is playing.
  const wanted = settings.powerups === "on" && settings.play !== "poke";
  if (!wanted) {
    pickups.length = 0;
  }
  let avatars = 0;
  for (const p of players.values()) {
    avatars += p.kind !== "touch" ? 1 : 0;
  }
  if (wanted && avatars && pickups.length < 2) {
    pickupWait -= dt;
    if (pickupWait <= 0) {
      pickupWait = rand(10, 18);
      pickups.push({ kind: pick(Object.keys(WEAPONS)), x: rand(0.15, 0.85) * W, y: rand(0.2, 0.75) * H, age: 0, phase: rand(0, 6) });
    }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.age += dt;
    if (k.age > PICKUP_LIFE) {
      pickups.splice(i, 1);
      continue;
    }
    for (const p of players.values()) {
      if (p.kind === "touch" || p.ko > 0 || Math.hypot(p.x - k.x, p.y - k.y) > (p.r + 4) * U) {
        continue;
      }
      const w = WEAPONS[k.kind];
      // Stacks on whatever is already held, and its shots join the pile.
      p.mods[k.kind] = Math.min(MAX_STACK, (p.mods[k.kind] || 0) + 1);
      p.weapon = k.kind;
      p.ammo = Math.min(MAX_AMMO, p.ammo + w.ammo);
      p.boing = 1;
      p.cool = 0;
      for (let n = 0; n < 30; n++) {
        spark(k.x, k.y, w.hue + rand(-15, 15), 60, rand(0.5, 1.1), rand(0.8, 1.8));
      }
      audio.sfx.powerup();
      audio.say(w.name);
      rumble(p, 0.5, 1, 250);
      pickups.splice(i, 1);
      break;
    }
  }

  const guard = difficulty().guard;
  for (let i = shots.length - 1; i >= 0; i--) {
    const q = shots[i];
    const owner = players.get(q.owner) || null;
    let spent = false;
    q.life -= dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    spark(q.x, q.y, q.hue + rand(-15, 15), 6, rand(0.2, 0.5), q.r * 0.5);

    // Walls: the bouncer comes back off them, the rest stop there.
    const edge = q.r * U;
    const outX = q.x < edge || q.x > W - edge;
    const outY = q.y < edge || q.y > H - edge;
    if (outX || outY) {
      if (q.bounces > 0) {
        q.bounces -= 1;
        q.last = null;
        if (outX) q.vx = q.x < edge ? Math.abs(q.vx) : -Math.abs(q.vx);
        if (outY) q.vy = q.y < edge ? Math.abs(q.vy) : -Math.abs(q.vy);
        q.x = Math.max(edge, Math.min(W - edge, q.x));
        q.y = Math.max(edge, Math.min(H - edge, q.y));
        audio.sfx.bounce();
      } else {
        spent = true;
      }
    }
    const stops = q.stops;

    for (let n = targets.length - 1; n >= 0 && !spent; n--) {
      const t = targets[n];
      if (t !== q.last && t.age > 0.4 && Math.hypot(t.x - q.x, t.y - q.y) < (q.r + t.r) * U) {
        q.last = t;
        hitTarget(n, owner, q.pierce ? BIG_HITS : 1);
        spent = stops;
      }
    }
    for (let n = chasers.length - 1; n >= 0 && !spent; n--) {
      const c = chasers[n];
      const dx = q.x - c.x;
      const dy = q.y - c.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (c.age < 1 || distance >= (q.r + c.r) * U) {
        continue;
      }
      const side = Math.abs(wrap(Math.atan2(dy, dx) - c.heading));
      const open =
        q.pierce ||
        guard === "none" ||
        (guard === "front" && side > Math.PI / 3) ||
        (guard === "back" && side > (Math.PI * 2) / 3);
      if (open) {
        killChaser(n, owner);
        spent = !q.pierce;
      } else if (q.bounces > 0) {
        // Off the shield, and away to try again from another side.
        const speed = Math.hypot(q.vx, q.vy);
        q.bounces -= 1;
        q.vx = (dx / distance) * speed;
        q.vy = (dy / distance) * speed;
        q.x = c.x + (dx / distance) * (q.r + c.r + 0.5) * U;
        q.y = c.y + (dy / distance) * (q.r + c.r + 0.5) * U;
        audio.sfx.clang();
      } else {
        spent = true;
        audio.sfx.clang();
      }
    }
    for (let n = drifters.length - 1; n >= 0 && !spent; n--) {
      const h = drifters[n];
      const dx = q.x - h.x;
      const dy = q.y - h.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (h.age < 1 || distance >= (q.r + h.r) * U) {
        continue;
      }
      if (q.pierce) {
        // Only a piercing shot breaks a spike ball.
        drifters.splice(n, 1);
        for (let k = 0; k < 24; k++) {
          spark(h.x, h.y, 350 + rand(-10, 10), 55, rand(0.4, 1), rand(0.7, 1.6));
        }
        audio.sfx.pop(popStep++);
      } else if (q.bounces > 0) {
        const speed = Math.hypot(q.vx, q.vy);
        q.bounces -= 1;
        q.vx = (dx / distance) * speed;
        q.vy = (dy / distance) * speed;
        q.x = h.x + (dx / distance) * (q.r + h.r + 0.5) * U;
        q.y = h.y + (dy / distance) * (q.r + h.r + 0.5) * U;
        audio.sfx.bounce();
      } else {
        spent = true;
      }
    }
    if (settings.pvp === "on" && !spent) {
      for (const p of players.values()) {
        if (p.id !== q.owner && canBeHurt(p) && Math.hypot(p.x - q.x, p.y - q.y) < (q.r + p.r) * U) {
          hurt(p, q.x, q.y, owner);
          spent = !q.pierce;
          break;
        }
      }
    }
    if (spent || q.life <= 0) {
      shots.splice(i, 1);
      for (let k = 0; k < 8; k++) {
        spark(q.x, q.y, q.hue, 30, rand(0.2, 0.5), rand(0.5, 1));
      }
    }
  }
}

/** A burst pushes baddies away; it can't finish them. */
function shove(x, y, reach, power) {
  for (const c of chasers) {
    const dx = c.x - x;
    const dy = c.y - y;
    const distance = Math.hypot(dx, dy) || 1;
    if (distance < reach + c.r * U && c.calm <= 0 && c.age >= 1) {
      const knock = (25 + power * 12) * U;
      c.kx = (dx / distance) * knock;
      c.ky = (dy / distance) * knock;
      c.stun = power > 2 ? 1.5 : 0.4;
      c.calm = 1.2;
    }
  }
  for (const h of drifters) {
    const dx = h.x - x;
    const dy = h.y - y;
    const distance = Math.hypot(dx, dy) || 1;
    if (distance < reach + h.r * U) {
      h.vx = dx / distance;
      h.vy = dy / distance;
    }
  }
}

function updateBaddies(dt) {
  const want = danger();
  const d = difficulty();
  chasers.length = Math.min(chasers.length, want.chasers);
  drifters.length = Math.min(drifters.length, want.drifters);

  // Whoever is winning is chased first.
  const prey = [...players.values()].filter(canBeChased).sort((a, b) => score(b) - score(a));
  if (chasers.length < want.chasers && prey.length) {
    chaserWait -= dt;
    if (chaserWait <= 0) {
      chaserWait = 7;
      const spot = edgeSpot();
      chasers.push({
        x: spot.x,
        y: spot.y,
        heading: Math.atan2(H / 2 - spot.y, W / 2 - spot.x),
        r: 5,
        age: 0,
        stun: 0,
        calm: 0,
        kx: 0,
        ky: 0,
      });
      audio.sfx.growl();
    }
  }
  while (drifters.length < want.drifters) {
    const spot = edgeSpot();
    const angle = rand(0, Math.PI * 2);
    drifters.push({ x: spot.x, y: spot.y, vx: Math.cos(angle), vy: Math.sin(angle), r: 3.6, age: 0, phase: rand(0, 6) });
  }

  const drag = Math.exp(-dt * 3);
  for (let i = chasers.length - 1; i >= 0; i--) {
    const c = chasers[i];
    c.age += dt;
    c.calm = Math.max(0, c.calm - dt);
    if (c.stun > 0) {
      c.stun -= dt;
      c.x += c.kx * dt;
      c.y += c.ky * dt;
      c.kx *= drag;
      c.ky *= drag;
    } else if (c.age >= 1) {
      let pace = d.chase * U;
      const target = prey.length ? prey[i % prey.length] : null;
      if (target) {
        // It can only turn so fast, which is what lets a player get round it.
        const turn = wrap(Math.atan2(target.y - c.y, target.x - c.x) - c.heading);
        c.heading += Math.max(-d.turn * dt, Math.min(d.turn * dt, turn));
      } else {
        c.heading += Math.sin(clock * 0.7 + i) * dt;
        pace *= 0.4;
      }
      c.x += Math.cos(c.heading) * pace * dt;
      c.y += Math.sin(c.heading) * pace * dt;
    }
    const edge = c.r * U;
    c.x = Math.max(edge, Math.min(W - edge, c.x));
    c.y = Math.max(edge, Math.min(H - edge, c.y));
    if (c.age < 1) {
      continue;
    }
    for (const p of players.values()) {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (p.kind === "touch" || distance >= (p.r + c.r) * U) {
        continue;
      }
      if (p.strike > 0) {
        // A dash finishes it, if it lands where the chaser isn't guarded:
        // anywhere on easy, not head-on on medium, only from behind on hard.
        const side = Math.abs(wrap(Math.atan2(dy, dx) - c.heading));
        const open =
          d.guard === "none" ||
          (d.guard === "front" && side > Math.PI / 3) ||
          (d.guard === "back" && side > (Math.PI * 2) / 3);
        if (open) {
          killChaser(i, p);
          break;
        }
        p.dash = 0;
        p.strike = 0;
        p.safe = 0.5;
        p.vx = (dx / distance) * 60 * U;
        p.vy = (dy / distance) * 60 * U;
        for (let n = 0; n < 12; n++) {
          spark((p.x + c.x) / 2, (p.y + c.y) / 2, 185, 45, rand(0.3, 0.6), rand(0.6, 1.2));
        }
        audio.sfx.clang();
        rumble(p, 0.6, 0, 100);
      } else if (c.stun <= 0 && canBeHurt(p)) {
        hurt(p, c.x, c.y);
        c.stun = 1.5;
        c.kx = (-dx / distance) * 30 * U;
        c.ky = (-dy / distance) * 30 * U;
      }
    }
  }

  for (const h of drifters) {
    h.age += dt;
    h.x += h.vx * d.drift * U * dt;
    h.y += h.vy * d.drift * U * dt;
    const edge = h.r * U;
    if (h.x < edge) { h.x = edge; h.vx = Math.abs(h.vx); }
    if (h.x > W - edge) { h.x = W - edge; h.vx = -Math.abs(h.vx); }
    if (h.y < edge) { h.y = edge; h.vy = Math.abs(h.vy); }
    if (h.y > H - edge) { h.y = H - edge; h.vy = -Math.abs(h.vy); }
    if (h.age < 1) {
      continue;
    }
    for (const p of players.values()) {
      const dx = p.x - h.x;
      const dy = p.y - h.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance < (p.r + h.r) * U && canBeHurt(p)) {
        hurt(p, h.x, h.y);
        h.vx = -dx / distance;
        h.vy = -dy / distance;
      }
    }
  }

  const slow = Math.exp(-dt * 2);
  for (let i = strays.length - 1; i >= 0; i--) {
    const b = strays[i];
    b.age += dt;
    b.vx = b.vx * slow + Math.cos(clock + b.phase) * 4 * U * dt;
    b.vy = b.vy * slow + Math.sin(clock * 1.3 + b.phase) * 4 * U * dt;
    b.x = Math.max(3 * U, Math.min(W - 3 * U, b.x + b.vx * dt));
    b.y = Math.max(3 * U, Math.min(H - 3 * U, b.y + b.vy * dt));
    if (b.age > STRAY_LIFE) {
      strays.splice(i, 1);
      for (let n = 0; n < 10; n++) {
        spark(b.x, b.y, b.hue, 20, rand(0.3, 0.7), rand(0.5, 1));
      }
      continue;
    }
    if (b.age < 0.7) {
      continue;
    }
    for (const p of players.values()) {
      if (p.ko > 0 || Math.hypot(p.x - b.x, p.y - b.y) > (p.r + 2.5) * U) {
        continue;
      }
      const owner = p.kind === "touch" ? crew : p;
      owner.buddies.push({ x: b.x, y: b.y, hue: b.hue, phase: b.phase });
      if (owner.buddies.length >= PARADE && owner.paradeIn <= 0) {
        owner.paradeIn = 0.9;
      }
      audio.sfx.hatch();
      strays.splice(i, 1);
      break;
    }
  }
}

// ---------------------------------------------------------------- players

function addPlayer(id, kind, x, y) {
  const player = {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    moveX: 0,
    moveY: 0,
    r: kind === "touch" ? 3 : 5.5,
    hue: PLAYER_HUES[joined++ % PLAYER_HUES.length],
    idle: 0,
    asleep: false,
    charge: 0,
    chargeBuzz: 0,
    combo: 0,
    comboLatch: false,
    boing: 0,
    ko: 0,
    weapon: null,
    mods: {},
    ammo: 0,
    fierce: 0,
    safe: 0,
    dash: 0,
    dashX: 0,
    dashY: 0,
    strike: 0,
    cool: 0,
    coolMax: 1,
    faceX: 1,
    faceY: 0,
    driving: false,
    feed: 0,
    buddies: [],
    level: 0,
    paradeIn: 0,
    fullFor: 0,
    spent: false,
    flash: 0,
    flashHue: 0,
    steerIdle: 0,
    auto: false,
    goalX: x,
    goalY: y,
    goalWait: 0,
    prev: [],
    nav: {},
    pad: null,
    born: clock,
  };
  players.set(id, player);
  if (kind !== "touch") {
    audio.sfx.join();
    for (let i = 0; i < 30; i++) {
      spark(x, y, player.hue + rand(-25, 25), 50, rand(0.6, 1.3), rand(1, 2));
    }
    player.boing = 1;
  }
  return player;
}

function wake(player) {
  player.idle = 0;
  if (player.asleep) {
    player.asleep = false;
    player.boing = 1;
  }
}

/**
 * Adds to a held charge. One held at full for too long leaks away with a
 * fizzle, and then nothing charges until the player lets go: holding on
 * forever earns silence, not a drone.
 */
function grow(p, id, amount, dt) {
  if (p.spent) {
    return;
  }
  // A charge that has stopped growing, full or carried along, is on the clock.
  if (p.charge >= MAX_CHARGE || amount === 0) {
    p.fullFor += dt;
  }
  if (p.fullFor > FULL_HOLD) {
    p.charge -= dt * 3;
    if (p.charge <= 0) {
      p.charge = 0;
      p.spent = true;
      audio.sfx.chargeEnd(id);
      audio.sfx.fizzle();
      for (let i = 0; i < 10; i++) {
        spark(p.x, p.y, p.hue, 12, rand(0.3, 0.6), rand(0.4, 0.8));
      }
      return;
    }
  } else {
    p.charge = Math.min(MAX_CHARGE, p.charge + amount);
  }
  audio.sfx.charge(id, p.charge);
}

/** The player let go: the next hold can charge again. */
/** A charge let go too soon: a puff, and nothing more. */
function fizzle(p) {
  audio.sfx.fizzle();
  for (let i = 0; i < 10; i++) {
    spark(p.x, p.y, p.hue, 12, rand(0.3, 0.6), rand(0.4, 0.8));
  }
}

function letGo(p) {
  p.spent = false;
  p.fullFor = 0;
}

function faceBurst(player, index) {
  const button = BUTTONS[index];
  burst(player.x, player.y, button.hue, 1, player);
  audio.sfx.burst(index);
  rumble(player, 0.3, 0.6, 90);
  player.boing = 0.6;
  player.flash = 1.2;
  player.flashHue = button.hue;
  if (settings.play !== "count") {
    audio.say(button.name);
  }
}

function pollGamepads(dt) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const seen = new Set();
  for (const pad of pads) {
    if (!pad || !pad.connected) {
      continue;
    }
    const id = `pad${pad.index}`;
    seen.add(id);
    const down = pad.buttons.map((button) => button.pressed);
    const axis = (i) => (Math.abs(pad.axes[i] || 0) > 0.2 ? pad.axes[i] : 0);
    let stickX = axis(0) + axis(2);
    let stickY = axis(1) + axis(3);
    const any = down.some(Boolean) || Math.hypot(stickX, stickY) > 0.5;

    let player = players.get(id);
    if (!player) {
      if (!any) {
        continue;
      }
      player = addPlayer(id, "pad", rand(0.3, 0.7) * W, rand(0.3, 0.7) * H);
      player.pad = pad;
      player.prev = down;
      rumble(player, 0.6, 0.6, 200);
      continue;
    }
    player.pad = pad;
    const pressed = (i) => down[i] && !player.prev[i];
    if (any) {
      wake(player);
    }

    // The grown-up combo: both bumpers and both stick clicks, held.
    if (down[4] && down[5] && down[10] && down[11]) {
      if (!player.comboLatch) {
        player.combo += dt;
        if (player.combo >= COMBO_SECONDS) {
          player.combo = 0;
          player.comboLatch = true;
          admin.toggle(id);
          rumble(player, 0.8, 0.2, 150);
        }
      }
    } else {
      player.combo = 0;
      player.comboLatch = false;
    }

    if (admin.open && admin.owner === id) {
      const nav = {
        up: down[12] || stickY < -0.6,
        down: down[13] || stickY > 0.6,
        left: down[14] || stickX < -0.6,
        right: down[15] || stickX > 0.6,
      };
      if (nav.up && !player.nav.up) admin.move(-1);
      if (nav.down && !player.nav.down) admin.move(1);
      if (nav.left && !player.nav.left) admin.change(-1);
      if ((nav.right && !player.nav.right) || pressed(0)) admin.change(1);
      if (pressed(1)) admin.close();
      player.nav = nav;
      audio.sfx.chargeEnd(id);
      player.moveX = 0;
      player.moveY = 0;
      player.prev = down;
      continue;
    }

    if (player.ko > 0) {
      // Out cold. Mashing buttons wakes it sooner.
      for (let i = 0; i < down.length; i++) {
        if (pressed(i)) {
          player.ko = Math.max(0.01, player.ko - 0.25);
          player.boing = 0.5;
        }
      }
      player.moveX = 0;
      player.moveY = 0;
      player.prev = down;
      continue;
    }

    stickX += (down[15] ? 1 : 0) - (down[14] ? 1 : 0);
    stickY += (down[13] ? 1 : 0) - (down[12] ? 1 : 0);
    const size = Math.hypot(stickX, stickY);
    if (size > 1) {
      stickX /= size;
      stickY /= size;
    }
    player.moveX = stickX;
    player.moveY = stickY;

    for (let i = 0; i < 4; i++) {
      if (pressed(i)) {
        faceBurst(player, i);
      }
    }
    // Bumpers: dash.
    if (pressed(4) || pressed(5)) {
      startDash(player);
    }
    // Triggers: squeeze to grow, let go to pop.
    const squeeze = Math.max(pad.buttons[6]?.value || 0, pad.buttons[7]?.value || 0);
    if (squeeze > 0.1) {
      grow(player, id, dt * squeeze, dt);
      player.chargeBuzz -= dt;
      if (player.chargeBuzz <= 0 && player.charge > 0) {
        player.chargeBuzz = 0.1;
        rumble(player, 0, 0.15 + player.charge * 0.35, 120);
      }
    } else if (player.charge > 0 || player.spent) {
      letGo(player);
      audio.sfx.chargeEnd(id);
      if (player.charge >= MIN_CHARGE) {
        burst(player.x, player.y, player.hue, 1 + player.charge * 2.5, player);
        audio.sfx.big(player.charge);
        if (player.weapon && player.charge >= FULL_CHARGE) {
          nova(player);
        }
        rumble(player, 1, 0.6, 150 + player.charge * 250);
        player.boing = 1;
      } else if (player.charge > 0.15) {
        fizzle(player);
      }
      player.charge = 0;
    }
    // View and Menu: a new colour.
    if (pressed(8) || pressed(9)) {
      player.hue = (player.hue + 47) % 360;
      player.boing = 0.8;
      audio.sfx.sparkle();
      for (let i = 0; i < 14; i++) {
        spark(player.x, player.y, player.hue, 35, rand(0.4, 0.9), rand(0.8, 1.5));
      }
    }
    // A stick click on its own: boing.
    if ((pressed(10) || pressed(11)) && !(down[4] && down[5])) {
      player.boing = 1;
      audio.sfx.boing();
      rumble(player, 0.7, 0, 120);
    }
    player.prev = down;
  }

  for (const [id, player] of players) {
    if (player.kind === "pad" && !seen.has(id)) {
      players.delete(id);
      audio.sfx.chargeEnd(id);
      if (admin.owner === id) {
        admin.owner = null;
      }
    }
  }
}

const keysDown = new Set();

function pollKeyboard(dt) {
  const player = players.get("keys");
  if (!player) {
    audio.sfx.chargeEnd("keys");
    return;
  }
  if (player.ko > 0) {
    player.moveX = 0;
    player.moveY = 0;
    return;
  }
  // Space: hold to grow, let go to pop, as the triggers do. A quick tap is a burst.
  if (keysDown.has(" ") && !admin.open) {
    wake(player);
    grow(player, "keys", dt, dt);
  } else if (player.spent) {
    letGo(player);
  } else if (player.charge > 0) {
    letGo(player);
    audio.sfx.chargeEnd("keys");
    if (player.charge >= MIN_CHARGE) {
      burst(player.x, player.y, player.hue, 1 + player.charge * 2.5, player);
      audio.sfx.big(player.charge);
      if (player.weapon && player.charge >= FULL_CHARGE) {
        nova(player);
      }
    } else if (player.charge > 0.15) {
      fizzle(player);
    } else {
      faceBurst(player, Math.floor(Math.random() * BUTTONS.length));
    }
    player.boing = 1;
    player.charge = 0;
  }
  player.moveX = (keysDown.has("ArrowRight") ? 1 : 0) - (keysDown.has("ArrowLeft") ? 1 : 0);
  player.moveY = (keysDown.has("ArrowDown") ? 1 : 0) - (keysDown.has("ArrowUp") ? 1 : 0);
  if (player.moveX && player.moveY) {
    player.moveX *= 0.7071;
    player.moveY *= 0.7071;
  }
}

function updatePlayers(dt) {
  const top = 62 * U;
  for (const [id, p] of players) {
    if (p.kind === "touch") {
      spark(p.x, p.y, p.hue + rand(-20, 20), 14, rand(0.3, 0.7), rand(0.5, 1.1));
      // A finger held still charges up, as a squeezed trigger does. A charge
      // already built rides along if the finger then moves.
      if (Math.hypot(p.x - p.goalX, p.y - p.goalY) > HOLD_SLOP * U) {
        p.goalX = p.x;
        p.goalY = p.y;
        p.steerIdle = 0;
      }
      p.steerIdle += dt;
      const inCorner = p.y < H * 0.2 && (p.x < W * 0.15 || p.x > W * 0.85);
      const resting = p.steerIdle > HOLD_AFTER && !inCorner;
      if (resting || p.charge > 0) {
        grow(p, id, resting ? dt : 0, dt);
      }
      continue;
    }
    p.idle += dt;
    p.asleep = p.idle > SLEEP_AFTER;
    if (p.idle > LEAVE_AFTER) {
      players.delete(id);
      continue;
    }
    p.flash = Math.max(0, p.flash - dt);
    let moveX = p.moveX;
    let moveY = p.moveY;
    p.steerIdle = moveX || moveY ? 0 : p.steerIdle + dt;
    const driving = admin.open && admin.owner === id;
    p.driving = driving;
    p.auto = settings.roam === "on" && p.steerIdle > AUTO_AFTER && !p.asleep && !driving;
    if (p.auto) {
      [moveX, moveY] = roam(p, dt);
    }
    p.cool = Math.max(0, p.cool - dt);
    p.fierce = Math.max(0, p.fierce - dt);
    p.safe = Math.max(0, p.safe - dt);
    p.strike = Math.max(0, p.strike - dt);
    const push = Math.hypot(moveX, moveY);
    if (push > 0.05) {
      p.faceX = moveX / push;
      p.faceY = moveY / push;
    }
    if (p.ko > 0) {
      p.ko -= dt;
      moveX = 0;
      moveY = 0;
      if (p.ko <= 0) {
        p.ko = 0;
        p.safe = SAFE_AFTER;
        p.boing = 1;
        audio.sfx.wake();
      }
    }
    if (p.charge > 0) {
      moveX *= CHARGE_PACE;
      moveY *= CHARGE_PACE;
    }
    const ease = 1 - Math.exp(-dt * (p.auto ? 3 : 9));
    p.vx += (moveX * top - p.vx) * ease;
    p.vy += (moveY * top - p.vy) * ease;
    if (p.dash > 0) {
      p.dash -= dt;
      p.vx = p.dashX * DASH_SPEED * U;
      p.vy = p.dashY * DASH_SPEED * U;
      spark(p.x, p.y, p.hue + rand(-20, 20), 12, rand(0.3, 0.6), rand(0.8, 1.6));
      spark(p.x, p.y, p.hue + rand(-20, 20), 12, rand(0.3, 0.6), rand(0.8, 1.6));
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const edge = p.r * U;
    p.x = Math.max(edge, Math.min(W - edge, p.x));
    p.y = Math.max(edge, Math.min(H - edge, p.y));
    p.boing = Math.max(0, p.boing - dt * 1.8);
    if (Math.hypot(p.vx, p.vy) > 20 * U && Math.random() < dt * 30) {
      spark(p.x, p.y, p.hue, 10, rand(0.3, 0.7), rand(0.5, 1));
    }
  }
  // Avatars nudge each other apart, so two never hide one another.
  const bodies = [...players.values()].filter((p) => p.kind !== "touch");
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy) || 1;
      const overlap = (a.r + b.r) * U - distance;
      if (overlap > 0) {
        // A dash strikes another player as a baddie would. Two dashes clash.
        if (settings.pvp === "on" && (a.strike > 0 || b.strike > 0)) {
          if (a.strike > 0 && b.strike > 0) {
            for (const [p, side] of [[a, -1], [b, 1]]) {
              p.dash = 0;
              p.strike = 0;
              p.vx = (side * dx / distance) * 70 * U;
              p.vy = (side * dy / distance) * 70 * U;
              rumble(p, 0.7, 0.3, 150);
            }
            for (let n = 0; n < 16; n++) {
              spark((a.x + b.x) / 2, (a.y + b.y) / 2, 185, 55, rand(0.3, 0.7), rand(0.6, 1.3));
            }
            audio.sfx.clang();
          } else {
            const [striker, struck] = a.strike > 0 ? [a, b] : [b, a];
            if (canBeHurt(struck)) {
              hurt(struck, striker.x, striker.y, striker);
              rumble(striker, 0.8, 0.4, 150);
            }
          }
        }
        const push = overlap / 2;
        a.x -= (dx / distance) * push;
        a.y -= (dy / distance) * push;
        b.x += (dx / distance) * push;
        b.y += (dy / distance) * push;
      }
    }
  }
}

/**
 * Steers an avatar whose player isn't steering: it floats over to the nearest
 * target and waits beside it, so that a button press is what pops it. With no
 * targets about, it wanders.
 */
function roam(p, dt) {
  let nearest = null;
  let best = Infinity;
  for (const t of targets) {
    const distance = Math.hypot(t.x - p.x, t.y - p.y);
    if (distance < best) {
      best = distance;
      nearest = t;
    }
  }
  let stop = 3 * U;
  if (nearest) {
    p.goalX = nearest.x;
    p.goalY = nearest.y;
    stop = (p.r + nearest.r + 2) * U;
  } else {
    p.goalWait -= dt;
    if (p.goalWait <= 0) {
      p.goalWait = rand(3, 6);
      p.goalX = rand(0.15, 0.85) * W;
      p.goalY = rand(0.15, 0.8) * H;
    }
  }
  const dx = p.goalX - p.x;
  const dy = p.goalY - p.y;
  const distance = Math.hypot(dx, dy);
  if (distance < stop) {
    return [0, 0];
  }
  const pace = Math.min(0.4, distance / (40 * U) + 0.08);
  return [(dx / distance) * pace, (dy / distance) * pace];
}

/** Two fingers held in the top corners open the grown-up panel. */
function updateCornerHold(dt) {
  let left = false;
  let right = false;
  for (const p of players.values()) {
    if (p.kind === "touch" && p.y < H * 0.2) {
      left ||= p.x < W * 0.15;
      right ||= p.x > W * 0.85;
    }
  }
  if (left && right) {
    if (!cornerLatch) {
      cornerHold += dt;
      if (cornerHold >= 1.5) {
        cornerLatch = true;
        cornerHold = 0;
        admin.toggle(null);
      }
    }
  } else {
    cornerHold = 0;
    cornerLatch = false;
  }
}

// ---------------------------------------------------------------- drawing

function seedAmbient() {
  ambient.length = 0;
  for (let i = 0; i < 70; i++) {
    ambient.push({ x: Math.random(), y: Math.random(), size: rand(0.15, 0.6), phase: rand(0, 6.3), drift: rand(0.4, 1) });
  }
}

function drawAmbient(dt) {
  const kind = theme().ambient;
  for (const a of ambient) {
    let alpha = 0.5;
    let hue = 220;
    if (kind === "stars") {
      alpha = 0.25 + 0.35 * Math.sin(clock * a.drift + a.phase) ** 2;
    } else if (kind === "bubbles") {
      a.y -= dt * 0.03 * a.drift;
      a.x += Math.sin(clock + a.phase) * dt * 0.01;
      if (a.y < -0.05) a.y = 1.05;
      alpha = 0.18;
      hue = 190;
    } else {
      a.x += Math.cos(clock * 0.3 * a.drift + a.phase) * dt * 0.02;
      a.y += Math.sin(clock * 0.4 * a.drift + a.phase * 2) * dt * 0.02;
      alpha = 0.15 + 0.45 * Math.sin(clock * 1.5 * a.drift + a.phase) ** 2;
      hue = 65;
    }
    g.fillStyle = `hsla(${hue}, 80%, 80%, ${alpha})`;
    g.beginPath();
    g.arc(a.x * W, a.y * H, a.size * U * (kind === "bubbles" ? 2.2 : 1), 0, Math.PI * 2);
    g.fill();
  }
}

function outline() {
  if (style().outline) {
    g.lineWidth = 0.7 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.9)";
    g.stroke();
  }
}

function drawTarget(t) {
  const grow = Math.min(1, t.age / 0.4);
  const r = t.r * U * grow * (1 + 0.06 * Math.sin(clock * 3 + t.phase));
  const kind = theme().target;
  g.save();
  g.translate(t.x + Math.sin(clock * 70) * t.shake * U, t.y);
  if (t.kind === "gold") {
    g.fillStyle = `hsla(${GOLD_HUE}, 100%, 70%, ${0.16 + 0.12 * Math.sin(clock * 6)})`;
    g.beginPath();
    g.arc(0, 0, r * 2.3, 0, Math.PI * 2);
    g.fill();
  }
  if (t.kind === "big") {
    // A ring that empties as it is hit.
    g.beginPath();
    g.arc(0, 0, r * 1.35, -Math.PI / 2, -Math.PI / 2 + (t.hits / BIG_HITS) * Math.PI * 2);
    g.lineWidth = 0.9 * U;
    g.lineCap = "round";
    g.strokeStyle = color(t.hue, 0.9, 15);
    g.stroke();
  }
  if (style().additive) {
    g.fillStyle = color(t.hue, 0.16);
    g.beginPath();
    g.arc(0, 0, r * 1.7, 0, Math.PI * 2);
    g.fill();
  }
  if (kind === "star") {
    g.rotate(clock * 0.5 + t.phase);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const reach = i % 2 ? r * 0.5 : r * 1.1;
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    g.closePath();
    g.fillStyle = color(t.hue);
    g.fill();
    outline();
  } else if (kind === "bubble") {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = color(t.hue, 0.35);
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = color(t.hue, 0.95, 10);
    g.stroke();
    g.beginPath();
    g.arc(-r * 0.35, -r * 0.35, r * 0.2, 0, Math.PI * 2);
    g.fillStyle = "rgba(255, 255, 255, 0.7)";
    g.fill();
  } else {
    g.rotate(clock * 0.3 + t.phase);
    for (let i = 0; i < 5; i++) {
      const angle = (i * Math.PI * 2) / 5;
      g.beginPath();
      g.arc(Math.cos(angle) * r * 0.6, Math.sin(angle) * r * 0.6, r * 0.48, 0, Math.PI * 2);
      g.fillStyle = color(t.hue);
      g.fill();
      outline();
    }
    g.beginPath();
    g.arc(0, 0, r * 0.38, 0, Math.PI * 2);
    g.fillStyle = color(50, 1, 10);
    g.fill();
  }
  g.restore();
}

function drawParticles() {
  const s = style();
  if (s.additive) {
    g.globalCompositeOperation = "lighter";
  }
  for (const p of particles) {
    const k = p.life / p.max;
    const r = p.r * U * s.size * (0.4 + 0.6 * k);
    if (s.additive) {
      g.fillStyle = color(p.hue, 0.14 * k);
      g.beginPath();
      g.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = color(p.hue, s.additive ? k : Math.min(1, k * 1.6));
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";
}

function drawPlayer(p) {
  if (p.kind === "touch") {
    g.beginPath();
    g.arc(p.x, p.y, p.r * U, 0, Math.PI * 2);
    g.lineWidth = 0.6 * U;
    g.strokeStyle = color(p.hue, 0.8, 10);
    g.stroke();
    if (p.charge > 0) {
      g.beginPath();
      g.arc(p.x, p.y, (5 + p.charge * 9) * U, 0, Math.PI * 2);
      g.fillStyle = color(p.hue, 0.12 + p.charge * 0.12);
      g.fill();
      g.lineWidth = 0.4 * U;
      g.strokeStyle = p.charge >= MIN_CHARGE ? "rgba(255, 255, 255, 0.95)" : color(p.hue, 0.7, 15);
      g.stroke();
    }
    return;
  }
  const wobble = 1 + Math.sin(p.boing * 14) * p.boing * 0.3;
  const breathe = p.asleep ? 1 + 0.04 * Math.sin(clock * 1.5) : 1;
  const r = p.r * U * wobble * breathe;
  const out = p.ko > 0;
  const dim = p.asleep || out ? 0.45 : p.safe > 0 && Math.sin(clock * 30) > 0 ? 0.5 : 1;
  const hue = p.flash > 0 ? p.flashHue : p.hue;
  const fierce = Math.min(1, p.fierce / 0.12);

  if (p.charge > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * (1.2 + p.charge * 1.6), 0, Math.PI * 2);
    g.fillStyle = color(hue, 0.12 + p.charge * 0.12);
    g.fill();
    g.lineWidth = 0.4 * U;
    g.strokeStyle =
      p.weapon && p.charge >= FULL_CHARGE ? `hsl(${GOLD_HUE}, 100%, 62%)`
      : p.charge >= MIN_CHARGE ? "rgba(255, 255, 255, 0.95)"
      : color(hue, 0.7, 15);
    g.stroke();
  }
  if (style().additive) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.6, 0, Math.PI * 2);
    g.fillStyle = color(hue, 0.18 * dim);
    g.fill();
  }
  if (fierce > 0) {
    // Dashing: spikes shoot out, and draw back in as it ends.
    spikes(p.x, p.y, r * (1 + 0.5 * fierce), r * 0.9, 12, clock * 6);
    g.fillStyle = color(hue, dim, 12);
    g.fill();
    outline();
  }
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.fillStyle = color(hue, dim);
  g.fill();
  outline();

  // A face: eyes that look where it's going, shut when it's asleep.
  const lookX = (p.vx / (62 * U)) * r * 0.14;
  const lookY = (p.vy / (62 * U)) * r * 0.14;
  for (const side of [-1, 1]) {
    const ex = p.x + side * r * 0.36;
    const ey = p.y - r * 0.12;
    if (out) {
      const arm = r * 0.16;
      g.beginPath();
      g.moveTo(ex - arm, ey - arm);
      g.lineTo(ex + arm, ey + arm);
      g.moveTo(ex + arm, ey - arm);
      g.lineTo(ex - arm, ey + arm);
      g.lineWidth = 0.6 * U;
      g.lineCap = "round";
      g.strokeStyle = "rgba(10, 8, 30, 0.9)";
      g.stroke();
    } else if (p.asleep) {
      g.beginPath();
      g.arc(ex, ey, r * 0.17, 0.15 * Math.PI, 0.85 * Math.PI);
      g.lineWidth = 0.5 * U;
      g.strokeStyle = "rgba(10, 8, 30, 0.8)";
      g.stroke();
    } else {
      g.beginPath();
      g.arc(ex, ey, r * 0.24, 0, Math.PI * 2);
      g.fillStyle = "#fff";
      g.fill();
      g.beginPath();
      g.arc(ex + lookX, ey + lookY, r * 0.12, 0, Math.PI * 2);
      g.fillStyle = "#0b0720";
      g.fill();
    }
  }
  if (!p.asleep && !out) {
    g.beginPath();
    if (fierce > 0) {
      g.arc(p.x, p.y + r * 0.66, r * 0.32, 1.2 * Math.PI, 1.8 * Math.PI);
    } else {
      g.arc(p.x, p.y + r * 0.22, r * 0.34, 0.15 * Math.PI, 0.85 * Math.PI);
    }
    g.lineWidth = 0.5 * U;
    g.lineCap = "round";
    g.strokeStyle = "rgba(10, 8, 30, 0.8)";
    g.stroke();
  }
  if (fierce > 0 && !p.asleep && !out) {
    // Angry brows, slanting down to the middle.
    g.beginPath();
    for (const side of [-1, 1]) {
      g.moveTo(p.x + side * r * 0.1, p.y - r * (0.5 - 0.22 * fierce));
      g.lineTo(p.x + side * r * 0.66, p.y - r * 0.52);
    }
    g.lineWidth = 0.75 * U;
    g.lineCap = "round";
    g.strokeStyle = "rgba(10, 8, 30, 0.9)";
    g.stroke();
  }
  if (p.combo > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + (p.combo / COMBO_SECONDS) * Math.PI * 2);
    g.lineWidth = 0.8 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.85)";
    g.stroke();
  }
}

function spikes(x, y, outer, inner, points, turn) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const reach = i % 2 ? inner : outer;
    const angle = turn + (i * Math.PI) / points;
    g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  g.closePath();
}

function drawBaddies() {
  const guard = difficulty().guard;
  for (const h of drifters) {
    const r = h.r * U * Math.min(1, h.age);
    g.globalAlpha = Math.min(1, 0.3 + h.age * 0.7);
    if (style().additive) {
      g.beginPath();
      g.arc(h.x, h.y, r * 2, 0, Math.PI * 2);
      g.fillStyle = "hsla(350, 100%, 55%, 0.14)";
      g.fill();
    }
    spikes(h.x, h.y, r * 1.35, r * 0.75, 9, clock * 1.2 + h.phase);
    g.fillStyle = "hsl(350, 70%, 20%)";
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = "hsl(350, 100%, 62%)";
    g.stroke();
  }
  for (const c of chasers) {
    const r = c.r * U * Math.min(1, c.age);
    g.save();
    g.translate(c.x, c.y);
    g.rotate(c.heading + (c.stun > 0 ? Math.sin(clock * 25) * 0.25 : 0));
    g.globalAlpha = c.age < 1 ? 0.5 : c.stun > 0 ? 0.7 : 1;
    if (style().additive) {
      g.beginPath();
      g.arc(0, 0, r * 1.9, 0, Math.PI * 2);
      g.fillStyle = "hsla(320, 100%, 55%, 0.14)";
      g.fill();
    }
    spikes(0, 0, r * 1.2, r * 0.9, 11, clock * 0.6);
    g.fillStyle = "hsl(285, 60%, 18%)";
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = "hsl(320, 100%, 62%)";
    g.stroke();
    // Angry eyes, on the side it's heading.
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(r * 0.38, side * r * 0.34, r * 0.22, 0, Math.PI * 2);
      g.fillStyle = "#fff";
      g.fill();
      g.beginPath();
      g.arc(r * 0.46, side * r * 0.34, r * 0.11, 0, Math.PI * 2);
      g.fillStyle = "hsl(355, 100%, 45%)";
      g.fill();
      g.beginPath();
      g.moveTo(r * 0.72, side * r * 0.12);
      g.lineTo(r * 0.3, side * r * 0.62);
      g.lineWidth = 0.45 * U;
      g.strokeStyle = "hsl(285, 60%, 18%)";
      g.stroke();
    }
    // The shield shows where a dash will bounce off; the bright spot, where to strike.
    if (guard !== "none" && c.age >= 1) {
      const half = guard === "front" ? Math.PI / 3 : (Math.PI * 2) / 3;
      g.beginPath();
      g.arc(0, 0, r * 1.5, -half, half);
      g.lineWidth = 0.8 * U;
      g.lineCap = "round";
      g.strokeStyle = "hsla(185, 100%, 70%, 0.9)";
      g.stroke();
      if (guard === "back") {
        g.beginPath();
        g.arc(-r * 1.1, 0, r * (0.28 + 0.08 * Math.sin(clock * 8)), 0, Math.PI * 2);
        g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
        g.fill();
      }
    }
    g.restore();
  }
  g.globalAlpha = 1;
  for (const b of strays) {
    if (b.age > STRAY_LIFE - 3 && Math.sin(clock * 20) > 0) {
      continue;
    }
    const r = 2.3 * U;
    g.beginPath();
    g.arc(b.x, b.y, r, 0, Math.PI * 2);
    g.fillStyle = color(b.hue, 0.85);
    g.fill();
    g.lineWidth = 0.3 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.8)";
    g.stroke();
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(b.x + side * r * 0.38, b.y - r * 0.1, r * 0.2, 0, Math.PI * 2);
      g.fillStyle = "#0b0720";
      g.fill();
    }
  }
}

/** A weapon's sign, drawn in white: a fan, a bounce, or an arrow. */
function weaponIcon(kind, x, y, size) {
  g.lineWidth = size * 0.2;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = "#fff";
  g.fillStyle = "#fff";
  g.beginPath();
  if (kind === "spread") {
    for (const lean of [-0.6, 0, 0.6]) {
      g.moveTo(x, y + size * 0.6);
      g.lineTo(x + Math.sin(lean) * size * 1.2, y + size * 0.6 - Math.cos(lean) * size * 1.2);
    }
    g.stroke();
  } else if (kind === "bouncer") {
    g.moveTo(x - size * 0.8, y - size * 0.5);
    g.lineTo(x - size * 0.2, y + size * 0.6);
    g.lineTo(x + size * 0.5, y - size * 0.3);
    g.stroke();
    g.beginPath();
    g.arc(x + size * 0.6, y - size * 0.45, size * 0.26, 0, Math.PI * 2);
    g.fill();
  } else {
    g.moveTo(x + size * 0.8, y - size * 0.8);
    g.lineTo(x - size * 0.1, y - size * 0.5);
    g.lineTo(x + size * 0.5, y + size * 0.1);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(x + size * 0.2, y - size * 0.2);
    g.lineTo(x - size * 0.75, y + size * 0.75);
    g.stroke();
  }
}

function drawWeapons() {
  for (const k of pickups) {
    if (k.age > PICKUP_LIFE - 4 && Math.sin(clock * 18) > 0) {
      continue;
    }
    const w = WEAPONS[k.kind];
    const r = 4 * U * Math.min(1, k.age * 3) * (1 + 0.07 * Math.sin(clock * 4 + k.phase));
    const y = k.y + Math.sin(clock * 2 + k.phase) * U;
    g.beginPath();
    g.arc(k.x, y, r * 1.6, 0, Math.PI * 2);
    g.fillStyle = color(w.hue, 0.16);
    g.fill();
    g.beginPath();
    g.arc(k.x, y, r, 0, Math.PI * 2);
    g.fillStyle = color(w.hue, 0.9, -12);
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.9)";
    g.stroke();
    weaponIcon(k.kind, k.x, y, r * 0.55);
  }
  for (const q of shots) {
    const r = q.r * U;
    g.beginPath();
    g.arc(q.x, q.y, r * 1.9, 0, Math.PI * 2);
    g.fillStyle = color(q.hue, 0.22);
    g.fill();
    g.beginPath();
    g.arc(q.x, q.y, r, 0, Math.PI * 2);
    g.fillStyle = color(q.hue, 1, 14);
    g.fill();
    if (!q.stops) {
      g.lineWidth = 0.4 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.9)";
      g.stroke();
    }
  }
}

function starPath(x, y, r, turn) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 ? r * 0.45 : r;
    const angle = turn + (i * Math.PI) / 5 - Math.PI / 2;
    g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  g.closePath();
}

function drawBuddies() {
  for (const owner of owners()) {
    for (const b of owner.buddies) {
      const r = 2.3 * U * (1 + 0.08 * Math.sin(clock * 5 + b.phase));
      const y = b.y + Math.sin(clock * 4 + b.phase) * 0.5 * U;
      if (style().additive) {
        g.beginPath();
        g.arc(b.x, y, r * 1.7, 0, Math.PI * 2);
        g.fillStyle = color(b.hue, 0.18);
        g.fill();
      }
      g.beginPath();
      g.arc(b.x, y, r, 0, Math.PI * 2);
      g.fillStyle = color(b.hue);
      g.fill();
      outline();
      for (const side of [-1, 1]) {
        g.beginPath();
        g.arc(b.x + side * r * 0.38, y - r * 0.1, r * 0.2, 0, Math.PI * 2);
        g.fillStyle = "#0b0720";
        g.fill();
      }
    }
  }
  for (const r of rockets) {
    g.beginPath();
    g.arc(r.x, r.y, 1.6 * U, 0, Math.PI * 2);
    g.fillStyle = color(r.hue, 1, 15);
    g.fill();
  }
}

/** What an avatar has earned: pips toward the next buddy, and gold stars. */
function drawEarned(p) {
  const r = p.r * U;
  if (settings.play !== "poke") {
    for (let i = 0; i < FEED; i++) {
      const angle = Math.PI / 2 + (i - (FEED - 1) / 2) * 0.36;
      g.beginPath();
      g.arc(p.x + Math.cos(angle) * r * 1.45, p.y + Math.sin(angle) * r * 1.45, 0.55 * U, 0, Math.PI * 2);
      g.fillStyle = i < p.feed ? "rgba(255, 255, 255, 0.95)" : "rgba(255, 255, 255, 0.22)";
      g.fill();
    }
  }
  // A held weapon: its sign above the avatar, and a dot for each shot left.
  if (p.weapon) {
    const w = WEAPONS[p.weapon];
    // One sign for each one held; a stacked kind shows a sign per level.
    const held = Object.keys(p.mods).flatMap((kind) => Array(p.mods[kind]).fill(kind));
    held.forEach((kind, i) => {
      const x = p.x + (i - (held.length - 1) / 2) * 3.4 * U;
      g.beginPath();
      g.arc(x, p.y - r * 2.1, 1.5 * U, 0, Math.PI * 2);
      g.fillStyle = color(WEAPONS[kind].hue, 0.9, -12);
      g.fill();
      weaponIcon(kind, x, p.y - r * 2.1, 0.85 * U);
    });
    for (let i = 0; i < p.ammo; i++) {
      g.beginPath();
      g.arc(p.x + (i - (p.ammo - 1) / 2) * 1.5 * U, p.y - r * 1.5, 0.5 * U, 0, Math.PI * 2);
      g.fillStyle = color(w.hue, 1, 14);
      g.fill();
    }
  }
  // The dash refilling, and the time left out cold.
  if (p.cool > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.22, -Math.PI / 2, -Math.PI / 2 + (1 - p.cool / p.coolMax) * Math.PI * 2);
    g.lineWidth = 0.35 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.45)";
    g.stroke();
  }
  if (p.ko > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.22, -Math.PI / 2, -Math.PI / 2 + (p.ko / difficulty().ko) * Math.PI * 2);
    g.lineWidth = 0.6 * U;
    g.strokeStyle = "hsla(355, 100%, 65%, 0.8)";
    g.stroke();
  }
  const stars = Math.min(p.level, 10);
  for (let i = 0; i < stars; i++) {
    const angle = clock * 0.9 + (i * Math.PI * 2) / stars;
    starPath(p.x + Math.cos(angle) * r * 1.75, p.y + Math.sin(angle) * r * 1.75, 1.4 * U, clock);
    g.fillStyle = `hsla(${GOLD_HUE}, 100%, 65%, 1)`;
    g.fill();
  }
}

function drawFloaters() {
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const f of floaters) {
    const k = f.life / f.max;
    const size = f.size * U * (1.2 - 0.2 * k);
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.fillStyle = color(f.hue, Math.min(1, k * 2), 12);
    g.fillText(f.text, f.x, f.y - (1 - k) * 12 * U);
  }
}

function drawJar() {
  if (settings.play !== "count") {
    return;
  }
  const r = 1.8 * U;
  const gap = r * 2.8;
  const left = W / 2 - (gap * 9) / 2;
  const y = H - 5 * U;
  for (let i = 0; i < 10; i++) {
    g.beginPath();
    g.arc(left + i * gap, y, r, 0, Math.PI * 2);
    if (i < jar.length) {
      g.fillStyle = color(jar[i]);
      g.fill();
    } else {
      g.lineWidth = 0.3 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.28)";
      g.stroke();
    }
  }
}

function drawHints() {
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (players.size === 0) {
    g.font = `600 ${4 * U}px system-ui, sans-serif`;
    g.fillStyle = `rgba(255, 255, 255, ${0.3 + 0.2 * Math.sin(clock * 2)})`;
    g.fillText("Press any button, tap, or press a key", W / 2, H / 2);
  }
  const wantsSound = settings.sfx !== "off" || settings.music !== "off";
  if (wantsSound && audio.locked()) {
    g.font = `500 ${2.6 * U}px system-ui, sans-serif`;
    g.fillStyle = "rgba(255, 255, 255, 0.4)";
    g.fillText("Tap the screen once to turn sound on", W / 2, 5 * U);
  }
  if (cornerHold > 0) {
    for (const x of [0, W]) {
      g.beginPath();
      g.arc(x, 0, 16 * U * (cornerHold / 1.5), 0, Math.PI * 2);
      g.fillStyle = "rgba(255, 255, 255, 0.18)";
      g.fill();
    }
  }
}

// ---------------------------------------------------------------- loop

let last = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  clock += dt;

  pollGamepads(dt);
  pollKeyboard(dt);
  updatePlayers(dt);
  updateCornerHold(dt);
  updateTargets(dt);
  updateBuddies(dt);
  updateBaddies(dt);
  updateWeapons(dt);

  if (celebrating > 0) {
    celebrating -= dt;
    celebrateTick -= dt;
    if (celebrateTick <= 0) {
      celebrateTick = 0.14;
      const x = rand(0.1, 0.9) * W;
      const y = rand(0.1, 0.8) * H;
      const hue = rand(0, 360);
      for (let i = 0; i < 26; i++) {
        spark(x, y, hue + rand(-20, 20), 60, rand(0.6, 1.4), rand(0.8, 2));
      }
    }
    if (celebrating <= 0) {
      jar = [];
    }
  }

  const drag = Math.exp(-dt * 2.2);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.vx *= drag;
    p.vy *= drag;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    floaters[i].life -= dt;
    if (floaters[i].life <= 0) {
      floaters.splice(i, 1);
    }
  }

  g.fillStyle = background;
  g.fillRect(0, 0, W, H);
  drawAmbient(dt);
  for (const t of targets) {
    drawTarget(t);
  }
  drawBaddies();
  drawWeapons();
  drawParticles();
  drawBuddies();
  for (const p of players.values()) {
    drawPlayer(p);
    if (p.kind !== "touch") {
      drawEarned(p);
    }
  }
  drawFloaters();
  drawJar();
  drawHints();

  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- events

let wakeLock = null;

async function keepAwake() {
  try {
    if (!wakeLock && navigator.wakeLock && !document.hidden) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    }
  } catch {
    // Not allowed right now; the next gesture tries again.
  }
}

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  audio.unlock();
  keepAwake();
  const id = `ptr${event.pointerId}`;
  const player = players.get(id) || addPlayer(id, "touch", event.clientX, event.clientY);
  player.x = event.clientX;
  player.y = event.clientY;
  const index = tapStep++ % BUTTONS.length;
  player.hue = BUTTONS[index].hue;
  const inCorner = event.clientY < H * 0.2 && (event.clientX < W * 0.15 || event.clientX > W * 0.85);
  crew.x = player.x;
  crew.y = player.y;
  burst(player.x, player.y, player.hue, 1, player);
  audio.sfx.burst(index);
  if (settings.play !== "count" && !inCorner) {
    audio.say(BUTTONS[index].name);
  }
});

canvas.addEventListener("pointermove", (event) => {
  const player = players.get(`ptr${event.pointerId}`);
  if (player) {
    player.x = event.clientX;
    player.y = event.clientY;
    crew.x = player.x;
    crew.y = player.y;
  }
});

for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
  canvas.addEventListener(type, (event) => {
    const id = `ptr${event.pointerId}`;
    const player = players.get(id);
    if (!player) {
      return;
    }
    players.delete(id);
    audio.sfx.chargeEnd(id);
    // Lifting a charged finger sets it off; a touch the system took away doesn't.
    if (type === "pointerup" && player.charge >= MIN_CHARGE) {
      burst(player.x, player.y, player.hue, 1 + player.charge * 2.5, player);
      audio.sfx.big(player.charge);
    } else if (type === "pointerup" && player.charge > 0.05) {
      fizzle(player);
    }
  });
}

window.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  event.preventDefault();
  audio.unlock();
  keepAwake();
  if (event.key === "Escape") {
    if (!event.repeat) {
      admin.toggle(null);
    }
    return;
  }
  if (admin.open) {
    if (event.key === "ArrowUp") admin.move(-1);
    if (event.key === "ArrowDown") admin.move(1);
    if (event.key === "ArrowLeft") admin.change(-1);
    if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") admin.change(1);
    return;
  }
  const player = players.get("keys") || addPlayer("keys", "keys", rand(0.3, 0.7) * W, rand(0.3, 0.7) * H);
  wake(player);
  keysDown.add(event.key);
  if (player.ko > 0) {
    if (!event.repeat) {
      player.ko = Math.max(0.01, player.ko - 0.25);
      player.boing = 0.5;
    }
    return;
  }
  if (event.key === "Shift") {
    if (!event.repeat) {
      startDash(player);
    }
    return;
  }
  if (event.repeat || event.key.startsWith("Arrow") || event.key === " ") {
    return;
  }
  // Any other key is a burst; letters and digits also show and say themselves.
  const index = Math.floor(Math.random() * BUTTONS.length);
  burst(player.x, player.y, BUTTONS[index].hue, 1, player);
  audio.sfx.burst(index);
  player.boing = 0.6;
  if (/^[a-z0-9]$/i.test(event.key)) {
    const glyph = event.key.toUpperCase();
    floater(glyph, player.x, player.y - 9 * U, BUTTONS[index].hue, 18);
    if (settings.play !== "count") {
      audio.say(glyph.toLowerCase(), { urgent: true });
    }
  }
});

window.addEventListener("keyup", (event) => {
  keysDown.delete(event.key);
});
window.addEventListener("blur", () => keysDown.clear());

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", resize);
document.addEventListener("visibilitychange", keepAwake);
for (const type of ["contextmenu", "gesturestart", "dblclick"]) {
  document.addEventListener(type, (event) => event.preventDefault());
}

onChange(applySettings);
seedAmbient();
resize();
applySettings();
requestAnimationFrame(frame);
