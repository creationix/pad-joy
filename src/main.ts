// Pad Joy: a shared glowing playground. Every gamepad, finger and key does
// something pretty, and nothing can be lost.

import { VERSION, settings, onChange } from "./settings.ts";
import * as audio from "./audio.ts";
import { admin } from "./admin.ts";
import * as board from "./board.ts";
import { applyUpdate, beforeReload, canInstallOnIos, updateWaiting, waitedFor } from "./update.ts";
import type { BoardKind } from "./board.ts";
import type { Difficulty, Play, SettingKey, Theme } from "./settings.ts";
import type { BaddieKind, Barrier, MazeMap, OrbKind, Patch, Point } from "./dungeon.ts";
import type { Baddie, Bank, Bolt, Drifter, Floater, LedgerEntry, LevelDetail, LevelResult, Mote, Mover, Particle, Pickup, Player, PlayerKind, Rocket, Shot, Stray, Target, TargetKind, Mods } from "./types.ts";
import { BOSSES, CELL, LEVELS, buildHub, buildLevel, cellAt, distances, isSolid, middle, patchAt, setBarrier, toward } from "./dungeon.ts";

const canvas = document.getElementById("stage") as HTMLCanvasElement;
// Every browser that runs modules has a 2D canvas.
const g = canvas.getContext("2d")!;

/** The size of the world. It is the screen's, except in a dungeon, which scrolls. */
let W = 0;
let H = 0;
/** The size of the screen. */
let VW = 0;
let VH = 0;
let themePinned = false;
/** Hints are spoken up one at a time, with a gap between. */
let hintWait = 0;
/** One hundredth of the screen's short side: all sizes are in these. */
let U = 1;
let background: CanvasGradient | null = null;

interface ThemeLook {
  bg: [string, string];
  ambient: "stars" | "bubbles" | "fireflies" | "embers" | "sheen" | "snow";
  target: "star" | "bubble" | "flower" | "flame" | "blob" | "crystal";
  hues: number[];
}

const THEMES: Record<Theme, ThemeLook> = {
  space: { bg: ["#04020c", "#150b33"], ambient: "stars", target: "star", hues: [50, 190, 300, 130, 20] },
  ocean: { bg: ["#010c14", "#053049"], ambient: "bubbles", target: "bubble", hues: [180, 205, 160, 300, 45] },
  garden: { bg: ["#04100a", "#10301c"], ambient: "fireflies", target: "flower", hues: [330, 50, 280, 10, 200] },
  lava: { bg: ["#0d0302", "#6a1803"], ambient: "embers", target: "flame", hues: [18, 38, 52, 4, 300] },
  oil: { bg: ["#020203", "#1a1226"], ambient: "sheen", target: "blob", hues: [285, 195, 55, 325, 150] },
  ice: { bg: ["#050d1a", "#2b5f80"], ambient: "snow", target: "crystal", hues: [185, 210, 255, 320, 160] },
};

const STYLES = {
  neon: { sat: 100, light: 62, additive: true, outline: false, size: 1 },
  pastel: { sat: 70, light: 78, additive: false, outline: false, size: 1.15 },
  chunky: { sat: 95, light: 56, additive: false, outline: true, size: 1.5 },
};

/** Where a baddie is shielded. "level" is whatever the difficulty gives. */
type Guard = "none" | "front" | "back" | "all" | "level" | "tail" | "spin";

interface DifficultySpec {
  speed: number;
  size: number;
  magnet: number;
  touchPops: boolean;
  count: number;
  chase: number;
  turn: number;
  drift: number;
  ko: number;
  cool: number;
  guard: Guard;
}

const DIFFICULTY: Record<Difficulty, DifficultySpec> = {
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
 * Floating orbs upgrade the basic shot. Shots obey a chaser's shield
 * as a dash does, except the comet.
 */
interface WeaponSpec {
  name: string;
  hue: number;
  ammo: number;
  shots: number;
  fan: number;
  speed: number;
  life: number;
  r: number;
  bounces: number;
  pierce: boolean;
}

const WEAPONS: Record<OrbKind, WeaponSpec> = {
  // A fan of short-range bolts.
  spread: { name: "Multi shot", hue: 25, ammo: 6, shots: 5, fan: 0.26, speed: 115, life: 0.55, r: 1.3, bounces: 0, pierce: false },
  // One slow ball that bounces off the walls, and so can come at a chaser from behind.
  bouncer: { name: "Bouncer", hue: 165, ammo: 4, shots: 1, fan: 0, speed: 75, life: 7, r: 2.3, bounces: 6, pierce: false },
  // One fast shot that goes through everything, shields included.
  comet: { name: "Comet", hue: 275, ammo: 3, shots: 1, fan: 0, speed: 175, life: 1.6, r: 2.8, bounces: 0, pierce: true },
};
const ORB_KINDS = Object.keys(WEAPONS) as OrbKind[];
/** The weapons a player holds any of. */
const kindsOf = (mods: Mods) => ORB_KINDS.filter((kind) => mods[kind]);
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
/**
 * The baddies that hunt. Pace and turn scale the difficulty's own; a guard of
 * "level" is the shield the difficulty gives, "all" is armour all the way
 * round. Worth is what one feeds whoever finishes it.
 */
interface BaddieSpec {
  r: number;
  pace: number;
  turn: number;
  guard: Guard;
  hue: number;
  worth: number;
  boss?: boolean;
}

const BADDIES: Record<BaddieKind, BaddieSpec> = {
  chaser: { r: 5, pace: 1, turn: 1, guard: "level", hue: 320, worth: 2 },
  // Keeps its distance, circles, and fires slow bolts a burst can snuff out.
  shooter: { r: 4.4, pace: 0.8, turn: 1.6, guard: "none", hue: 20, worth: 3 },
  // Snatches buddies and runs for the edge with them.
  thief: { r: 4, pace: 1.25, turn: 1.8, guard: "none", hue: 150, worth: 3 },
  // Slow and big; it breaks into two quick little ones.
  splitter: { r: 6.8, pace: 0.75, turn: 0.8, guard: "level", hue: 265, worth: 2 },
  mini: { r: 3, pace: 1.35, turn: 1.5, guard: "none", hue: 265, worth: 1 },
  // Only a full charge, or a comet, cracks its armour.
  armoured: { r: 5.6, pace: 0.7, turn: 0.9, guard: "all", hue: 205, worth: 4 },
  // Takes several hits, and between them throws out bolts and little ones.
  boss: { r: 10, pace: 0.6, turn: 0.7, guard: "front", hue: 355, worth: 12, boss: true },
  // A dragon: a head no blow can reach while it has a tail. The tail comes off
  // a piece at a time, from the tip, and the shorter it gets the faster it goes.
  worm: { r: 6.5, pace: 1.05, turn: 1.1, guard: "tail", hue: 95, worth: 14, boss: true },
  // Two shields turn round it, and a blow only lands through the gap between
  // them. The gaps are where its bolts come out.
  spinner: { r: 9, pace: 0.5, turn: 0.8, guard: "spin", hue: 175, worth: 12, boss: true },
  // Two of them. One knocked down gets up again, unless the other is knocked
  // down while it lies there.
  twin: { r: 7, pace: 1.15, turn: 1.3, guard: "front", hue: 230, worth: 8, boss: true },
  // Slow, and it fills the place with rings of bolts, each with one gap to get through.
  warden: { r: 9.5, pace: 0.35, turn: 0.6, guard: "front", hue: 40, worth: 12, boss: true },
};
const BOSS_NAMES: Partial<Record<BaddieKind, string>> = { boss: "Boss!", worm: "Dragon!", spinner: "Spinner!", twin: "Twins!", warden: "Warden!" };
const SPIN_GAP = 1.2;
const TWIN_TIME = 5;
const VERSUS_TIME = 60;
const WORM_R = 3.7;
/** How long a full-charge blast leaves a player unable to charge another. */
const BLAST_REST = 4;
/** Which of them turn up outside a quest. Easy stays as gentle as it was. */
const MIX: Record<Difficulty, BaddieKind[]> = {
  easy: ["chaser"],
  medium: ["chaser", "chaser", "thief", "splitter"],
  hard: ["chaser", "shooter", "thief", "splitter", "armoured"],
};
const SHOOT_RANGE = 38;
const BOLT_R = 1.5;
/** A burst at least this strong cracks armour: all but a full charge. */
const CRACK_POWER = 4;
/** Points: pops in a row without being hit raise what each is worth. */
const STREAK_STEP = 6;
const MAX_MULT = 5;
const BANK_R = 8;
const BANK_LIFE = 10;
const BANK_HOLD = 0.8;
const QUEST_HEARTS = 3;
const MAX_HEARTS = 5;
const QUEST_STORE = "padjoy.quest.best";

const players = new Map<string, Player>();
const particles: Particle[] = [];
const targets: Target[] = [];
const floaters: Floater[] = [];
const ambient: Mote[] = [];
let joined = 0;
let popStep = 0;
let tapStep = 0;
let spawnWait = 0;
let spawned = 0;
const rockets: Rocket[] = [];
const chasers: Baddie[] = [];
const drifters: Drifter[] = [];
/** Buddies knocked loose, for anyone to gather up before they fade. */
const strays: Stray[] = [];
let chaserWait = 4;
const pickups: Pickup[] = [];
const shots: Shot[] = [];
let pickupWait = 8;
/** What shooters and bosses fire. */
const bolts: Bolt[] = [];
/** Where carried points can be made safe, while it's open. */
let bank: Bank | null = null;
let bankWait = 10;
/** The quest: waves of baddies, shared hearts, and the best wave reached. */
const quest = { wave: 0, queue: [] as BaddieKind[], fighting: false, rest: 3, spawnIn: 0, hearts: QUEST_HEARTS, over: 0, wipe: false, best: 0, gone: 0 };
try {
  quest.best = Number(localStorage.getItem(QUEST_STORE)) || 0;
} catch {
  // No storage: the best wave lasts for this visit.
}
let mode: Play | null = null;
/** Fingers come and go, so they share one rest after a big blast. */
let touchTired = 0;
/** A versus round: a minute to out-score everyone, then a breather. */
const versus = { running: false, time: 0, rest: 0, winner: null as Player | null, tie: false };
/** A dungeon tile's side, in U. */
const TILE = 6;
const DUNGEON_STORE = "padjoy.dungeon.v1";
/** How long a player can be off the screen before a bubble fetches it. */
const AWAY_AFTER = 1.2;
/** The dungeon's map while one is being played, and where the screen is on it. */
let maze: MazeMap | null = null;
const cam = { x: 0, y: 0 };
/** The player the screen follows: the one furthest along. */
let lead: Player | null = null;
const dungeon = {
  level: 0,
  gems: 0,
  kos: 0,
  secrets: 0,
  keys: new Set<number>(),
  done: 0,
  result: null as LevelResult | null,
  homeHold: 0,
  homeArmed: false,
  stars: {} as Record<number, number>,
  detail: {} as Record<number, LevelDetail>,
};
/** Door and key colours. */
const KEY_HUES = [48, 320];
/** What each player has banked and bought, kept by the player's id so it is there next time. */
const LEDGER_STORE = "padjoy.ledger.v1";
// A truncated or invalid save must not prevent the next write.
function record(data: unknown) {
  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

let ledger: Record<string, LedgerEntry> = {};
try {
  ledger = record(JSON.parse(localStorage.getItem(LEDGER_STORE) || "{}")) as typeof ledger;
} catch {
  // No storage: points and perks last for this visit.
}
function saveLedger(p: Player) {
  ledger[p.id] = { points: p.points, perks: p.perks };
  try {
    localStorage.setItem(LEDGER_STORE, JSON.stringify(ledger));
  } catch {
    // Not saved; it still counts for this visit.
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(DUNGEON_STORE) || "{}");
  dungeon.stars = record(saved.stars) as typeof dungeon.stars;
  dungeon.detail = record(saved.detail) as typeof dungeon.detail;
} catch {
  // No storage, or a damaged save: every level but the first is locked again.
}
let jar: number[] = [];
let celebrating = 0;
let celebrateTick = 0;
let cornerHold = 0;
let cornerLatch = false;
let clock = 0;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
/** A dungeon level's own theme, unless the player has picked one since coming to the dungeon. */
const levelTheme = () => (maze && maze.theme && !themePinned ? maze.theme : null);
const theme = () => THEMES[levelTheme() || settings.theme];
const style = () => STYLES[settings.style];
const difficulty = () => DIFFICULTY[settings.difficulty];

function color(hue: number, alpha = 1, lighter = 0) {
  const s = style();
  return `hsla(${hue}, ${s.sat}%, ${Math.min(96, s.light + lighter)}%, ${alpha})`;
}

function resize() {
  cancelInputs();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const old = U;
  VW = window.innerWidth;
  VH = window.innerHeight;
  U = Math.min(VW, VH) / 100;
  if (maze) {
    // The dungeon is measured in U, so everything in it moves with the scale.
    rescale(U / old);
    W = maze.tw * TILE * U;
    H = maze.th * TILE * U;
  } else {
    W = VW;
    H = VH;
  }
  canvas.width = Math.round(VW * ratio);
  canvas.height = Math.round(VH * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintBackground();
}

function paintBackground() {
  background = g.createLinearGradient(0, 0, 0, VH);
  background.addColorStop(0, theme().bg[0]);
  background.addColorStop(1, theme().bg[1]);
}

function syncTheme() {
  audio.setTheme(levelTheme());
  paintBackground();
}

function applySettings(key?: SettingKey) {
  if (key === "theme") {
    // A theme chosen by hand is kept, over any a dungeon level would bring.
    themePinned = true;
  }
  if (settings.play !== mode) {
    themePinned = false;
  }
  syncTheme();
  audio.applyLevels();
  canvas.style.opacity = settings.brightness === "dim" ? "0.5" : "1";
  if (settings.play === "poke") {
    targets.length = 0;
  }
  if (settings.play !== mode) {
    // A change of game starts the baddies, and any quest, afresh.
    mode = settings.play;
    chasers.length = 0;
    bolts.length = 0;
    resetQuest();
    versus.running = false;
    versus.rest = 0;
    versus.winner = null;
    if (mode === "dungeon") {
      loadDungeon(0);
    } else if (maze) {
      leaveDungeon();
    }
  }
  if (settings.play === "poke" || settings.points !== "on") {
    bank = null;
  }
  if (settings.play !== "count") {
    jar = [];
    celebrating = 0;
  }
}

// ---------------------------------------------------------------- effects

function spark(x: number, y: number, hue: number, speed: number, life: number, radius: number) {
  if (particles.length >= MAX_PARTICLES) {
    particles.shift();
  }
  const angle = rand(0, Math.PI * 2);
  const v = rand(0.3, 1) * speed * U;
  particles.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life, max: life, hue, r: radius });
}

function floater(text: string, x: number, y: number, hue: number, size = 12) {
  floaters.push({ text, x, y, hue, size, life: 1.6, max: 1.6 });
}

/** A burst of colour that also pops any target it reaches. */
function burst(x: number, y: number, hue: number, power = 1, player: Player | null = null) {
  if (player?.bubble) {
    // Inside a bubble there is only a little sparkle to make.
    for (let i = 0; i < 6; i++) {
      spark(x, y, hue + rand(-18, 18), 20, rand(0.3, 0.6), rand(0.5, 1));
    }
    return;
  }
  const count = Math.round(16 * power);
  for (let i = 0; i < count; i++) {
    spark(x, y, hue + rand(-18, 18), 55 * Math.sqrt(power), rand(0.5, 1.1), rand(0.8, 1.8) * Math.sqrt(power));
  }
  if (player && power > 2) {
    // A big blast takes it out of a player: the bigger, the longer before the next.
    const rest = ((BLAST_REST * (power - 1)) / (MAX_CHARGE * 2.5)) * (player.perks.rest ? 0.5 : 1);
    if (player.kind === "touch") {
      touchTired = rest;
    } else {
      player.tired = rest;
    }
  }
  const reach = (9 + 6 * power) * U;
  for (const p of players.values()) {
    if (p.bubble && Math.hypot(p.x - x, p.y - y) < reach + p.r * U) {
      popBubble(p);
    }
  }
  if (maze) {
    blastMaze(x, y, reach, power);
  }
  shove(x, y, reach, power);
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    if (Math.hypot(t.x - x, t.y - y) < reach + t.r * U) {
      hitTarget(i, player, Math.max(1, Math.round(power)));
    }
  }
}

function rumble(player: Player | null | undefined, strong: number, weak: number, ms: number) {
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
  let kind: TargetKind = "normal";
  if (spawned % 37 === 0 && !targets.some((t) => t.kind === "big")) {
    kind = "big";
  } else if (spawned % 25 === 0 && !targets.some((t) => t.kind === "gold")) {
    kind = "gold";
  }
  targets.push({
    kind,
    hits: kind === "big" ? BIG_HITS : 1,
    shake: 0,
    ...(nearSpot() || { x: rand(0.2, 0.8) * W, y: rand(0.2, 0.75) * H }),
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
function hitTarget(index: number, player: Player | null | undefined, strength: number) {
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

function popTarget(index: number, player: Player | null | undefined) {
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
  feed(player, t.hue, t.kind === "big" ? FEED : 1);
  award(player, t.kind === "big" ? 5 : t.kind === "gold" ? 3 : 1);
  if (versus.running && player && player.kind !== "touch") {
    player.vs += t.kind === "big" ? 5 : t.kind === "gold" ? 3 : 1;
  }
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

/**
 * Credits pops to whoever made them; enough of them hatch a buddy. Fingers
 * and the mouse have no body for a buddy to follow, so they earn none.
 */
function feed(owner: Player | null | undefined, hue: number, amount: number) {
  if (!owner || owner.kind === "touch") {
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

/** Everyone who can keep buddies: the players with a body. */
function owners() {
  return [...players.values()].filter((p) => p.kind !== "touch");
}

function updateBuddies(dt: number) {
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
    let leader: Point = owner;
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

function updateTargets(dt: number) {
  const d = difficulty();
  if (settings.play === "poke" || inHub()) {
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
    if (maze && Math.hypot(t.x - cam.x - VW / 2, t.y - cam.y - VH / 2) > 170 * U) {
      // Left far behind: it goes, and another turns up near the players.
      targets.splice(i, 1);
      continue;
    }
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
    bounceOff(t, edge);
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
function canBeChased(p: Player) {
  return p.kind !== "touch" && !p.auto && !p.asleep && !p.driving && p.ko <= 0 && !p.bubble;
}

function canBeHurt(p: Player) {
  return canBeChased(p) && p.safe <= 0 && p.dash <= 0;
}

function score(p: Player) {
  return p.level * PARADE + p.buddies.length + p.feed / FEED;
}

/** A spot on the edge of the screen, as far from the players as it can find. */
function edgeSpot(): Point {
  let best: Point = { x: 0, y: 0 };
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
function startDash(p: Player) {
  if (p.cool > 0 || p.ko > 0 || p.bubble) {
    return;
  }
  const push = Math.hypot(p.moveX, p.moveY);
  p.dashX = push > 0.3 ? p.moveX / push : p.faceX;
  p.dashY = push > 0.3 ? p.moveY / push : p.faceY;
  p.dash = DASH_TIME * (p.perks.dash ? 1.4 : 1);
  p.strike = p.dash + 0.1;
  p.cool = difficulty().cool * (p.perks.rest ? 0.7 : 1);
  p.coolMax = p.cool;
  p.boing = 0.4;
  p.fierce = 0.5;
  audio.sfx.dash();
  rumble(p, 0.2, 0.8, 90);
}

/** A baddie got a player: its buddies scatter, or with none to lose, it's out cold. */
/** How many power-ups a player holds, counting each level of a stack. */
function held(p: Player) {
  return Object.values(p.mods).reduce((sum, level) => sum + level, 0);
}

/**
 * A player knocked out another who held more power-ups: half of them, picked
 * at random and rounded down, go to the winner. One more always falls as an
 * orb for anyone to take.
 */
function plunder(winner: Player, loser: Player) {
  const total = held(loser);
  if (winner === loser || total <= held(winner)) {
    return;
  }
  const pile = kindsOf(loser.mods).flatMap((kind) => Array<OrbKind>(loser.mods[kind] ?? 0).fill(kind));
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(rand(0, i + 1));
    [pile[i], pile[j]] = [pile[j]!, pile[i]!];
  }
  const stolen = pile.splice(0, Math.floor(total / 2));
  const dropped = pile.splice(0, 1);
  // What's left in the pile, the loser keeps, with its share of the shots.
  loser.mods = {};
  for (const kind of pile) {
    loser.mods[kind] = (loser.mods[kind] || 0) + 1;
  }
  loser.ammo = pile.length ? Math.max(1, Math.round((loser.ammo * pile.length) / total)) : 0;
  loser.weapon = loser.weapon && pile.includes(loser.weapon) ? loser.weapon : pile[0] || null;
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

function hurt(p: Player, fromX: number, fromY: number, by: Player | null = null) {
  if (p.shield > 0) {
    // A bought shield takes the blow, and is a while coming back.
    p.shield = 0;
    p.shieldWait = 20;
    p.safe = SAFE_AFTER;
    audio.sfx.clang();
    rumble(p, 0.7, 0.2, 150);
    for (let i = 0; i < 24; i++) {
      spark(p.x, p.y, 185 + rand(-10, 10), 60, rand(0.4, 0.9), rand(0.8, 1.6));
    }
    return;
  }
  // Points still carried are lost, and the streak with them.
  if (p.pot > 0) {
    floater(`-${p.pot}`, p.x, p.y - p.r * 2 * U, 355, 5);
  }
  p.pot = 0;
  p.streak = 0;
  p.banking = 0;
  if (by && versus.running && p.vs > 0) {
    // In a versus round a hit steals points.
    const taken = Math.min(2, p.vs);
    p.vs -= taken;
    by.vs += taken;
    floater(`+${taken}`, by.x, by.y - by.r * 3 * U, by.hue, 6);
  }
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
    if (maze) {
      dungeon.kos += 1;
    }
    p.ko = difficulty().ko;
    p.charge = 0;
    letGo(p);
    audio.sfx.chargeEnd(p.id);
    audio.sfx.ko();
    audio.say("Uh oh!");
    if (by) {
      plunder(by, p);
    }
    if (settings.play === "quest" && quest.over <= 0) {
      quest.hearts -= 1;
      if (quest.hearts <= 0) {
        endQuest();
      }
    }
    rumble(p, 1, 1, 500);
  }
}

function scoring() {
  return settings.points === "on" && settings.play !== "poke";
}

/** What a player's pops are worth just now. */
function mult(p: Player) {
  return Math.min(MAX_MULT, 1 + Math.floor(p.streak / STREAK_STEP));
}

/**
 * Points go into a pot the player carries. Each pop in a row makes the next
 * worth more, but a hit empties the pot: only the bank makes it safe, and
 * banking starts the streak again.
 */
function award(p: Player | null | undefined, base: number) {
  if (!p || p.kind === "touch" || !scoring()) {
    return;
  }
  const before = mult(p);
  p.streak += 1;
  p.pot += base * before;
  if (mult(p) > before) {
    floater(`×${mult(p)}`, p.x, p.y - p.r * 2 * U, GOLD_HUE, 6);
    audio.sfx.sparkle();
  }
}

function inHub() {
  return maze !== null && !dungeon.level;
}

function updateBank(dt: number) {
  if (inHub()) {
    bank = null;
    return;
  }
  const carriers = scoring() ? [...players.values()].filter((p) => p.kind !== "touch" && p.pot > 0 && p.ko <= 0) : [];
  if (!bank) {
    if (carriers.length) {
      bankWait -= dt;
      if (bankWait <= 0) {
        bank = { ...(nearSpot() || { x: rand(0.2, 0.8) * W, y: rand(0.25, 0.7) * H }), age: 0 };
        audio.sfx.sparkle();
      }
    }
    return;
  }
  bank.age += dt;
  if (bank.age > BANK_LIFE) {
    bank = null;
    bankWait = rand(12, 20);
    return;
  }
  for (const p of players.values()) {
    if (!carriers.includes(p) || Math.hypot(p.x - bank.x, p.y - bank.y) > BANK_R * U) {
      p.banking = 0;
      continue;
    }
    p.banking += dt;
    if (p.banking >= BANK_HOLD) {
      p.points += p.pot;
      saveLedger(p);
      floater(`+${p.pot}`, p.x, p.y - p.r * 2 * U, GOLD_HUE, 8);
      p.pot = 0;
      p.streak = 0;
      p.banking = 0;
      p.boing = 1;
      audio.sfx.gold();
      rumble(p, 0.6, 1, 300);
      for (let n = 0; n < 40; n++) {
        spark(p.x, p.y, GOLD_HUE + rand(-10, 10), 70, rand(0.6, 1.3), rand(0.8, 2));
      }
    }
  }
}

/** A new baddie: in from the edge, or already in play at a given spot. */
function spawnBaddie(kind: BaddieKind, x?: number, y?: number, pair: Baddie | null = null) {
  const born = x !== undefined && y !== undefined;
  const spot = born ? { x, y } : edgeSpot();
  const tier = maze ? dungeon.level / 4 : quest.wave / 5;
  const rank = Math.max(1, Math.floor(tier));
  const tough: Partial<Record<BaddieKind, number>> = { boss: 4 + 2 * rank, worm: 3, spinner: 4 + rank, twin: 3, warden: 4 + 2 * rank };
  const hp = tough[kind] || 1;
  const length = kind === "worm" ? 6 + 2 * rank : 0;
  const c: Baddie = {
    kind,
    x: spot.x,
    y: spot.y,
    heading: Math.atan2(H / 2 - spot.y, W / 2 - spot.x),
    r: BADDIES[kind].r,
    age: born ? 1 : 0,
    stun: 0,
    calm: 0,
    flinch: 0,
    kx: 0,
    ky: 0,
    hp,
    maxHp: hp,
    fire: rand(2, 3.5),
    spin: Math.random() < 0.5 ? -1 : 1,
    trick: 0,
    cracked: false,
    loot: [],
    flee: null,
    tail: Array.from({ length }, () => ({ x: spot.x, y: spot.y })),
    maxTail: length,
    tailSafe: 0,
    whirl: 0,
    down: 0,
    doomed: false,
    twin: pair,
  };
  chasers.push(c);
  if (kind === "twin" && !pair) {
    c.twin = born ? spawnBaddie(kind, spot.x + 16 * U, spot.y, c) : spawnBaddie(kind, undefined, undefined, c);
  }
  return c;
}

/** Little ones thrown out to either side of a baddie. */
function hatchMinis(c: Baddie) {
  for (const side of [-1, 1]) {
    const angle = c.heading + (side * Math.PI) / 2;
    const m = spawnBaddie("mini", c.x, c.y);
    m.heading = angle;
    m.kx = Math.cos(angle) * 45 * U;
    m.ky = Math.sin(angle) * 45 * U;
    m.stun = 0.6;
  }
}

function fireBolt(c: Baddie, angle: number) {
  const speed = difficulty().chase * 1.5 * U;
  bolts.push({
    x: c.x + Math.cos(angle) * c.r * U,
    y: c.y + Math.sin(angle) * c.r * U,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    life: 6,
  });
}

function guardOf(c: Baddie) {
  const guard = BADDIES[c.kind].guard;
  if (guard === "all") {
    return c.cracked ? "none" : "all";
  }
  if (guard === "tail") {
    return c.tail.length ? "all" : "none";
  }
  if (c.down > 0) {
    return "none";
  }
  return guard === "level" ? difficulty().guard : guard;
}

/** Whether a blow lands, coming in at this angle off the baddie's heading. */
function isOpen(c: Baddie, side: number, angle: number) {
  const guard = guardOf(c);
  if (guard === "spin") {
    // The gaps are a quarter turn either side of where its shields point.
    return Math.abs(Math.abs(wrap(angle - c.whirl)) - Math.PI / 2) < SPIN_GAP / 2;
  }
  return guard === "none" || (guard === "front" && side > Math.PI / 3) || (guard === "back" && side > (Math.PI * 2) / 3);
}

/** A blow that got through. It says whether that finished the baddie. */
function strike(index: number, by: Player | null, fromX: number, fromY: number) {
  const c = chasers[index];
  if (c.flinch > 0 || c.tail.length || c.down > 0) {
    return false;
  }
  c.hp -= 1;
  if (c.hp <= 0) {
    const other = c.kind === "twin" && c.twin && chasers.includes(c.twin) ? c.twin : null;
    if (other && other.down <= 0) {
      // One twin down: it lies there a few seconds, for the other to be put down too.
      c.down = TWIN_TIME;
      c.kx = 0;
      c.ky = 0;
      audio.sfx.hit(4);
      rumble(by, 0.8, 0.3, 160);
      floater("Now the other!", c.x, c.y - c.r * 2 * U, BADDIES.twin.hue, 5);
      return false;
    }
    if (other) {
      // Both down together: the second goes when its turn comes round.
      other.doomed = true;
    }
    killChaser(index, by);
    return true;
  }
  const dx = c.x - fromX;
  const dy = c.y - fromY;
  const distance = Math.hypot(dx, dy) || 1;
  c.flinch = 0.8;
  c.stun = 0.6;
  c.kx = (dx / distance) * 35 * U;
  c.ky = (dy / distance) * 35 * U;
  for (let n = 0; n < 24; n++) {
    spark(c.x, c.y, BADDIES[c.kind].hue + rand(-20, 20), 60, rand(0.4, 0.9), rand(0.8, 1.8));
  }
  audio.sfx.hit(c.maxHp - c.hp);
  rumble(by, 0.8, 0.3, 120);
  return false;
}

function killChaser(index: number, by: Player | null) {
  const [c] = chasers.splice(index, 1);
  const kind = BADDIES[c.kind];
  chaserWait = 6;
  quest.gone += 1;
  for (let n = 0; n < (kind.boss ? 120 : 50); n++) {
    spark(c.x, c.y, kind.hue + rand(-30, 30), kind.boss ? 110 : 80, rand(0.6, 1.4), rand(0.8, 2.2));
  }
  audio.sfx.squash();
  rumble(by, 0.9, 0.6, 250);
  feed(by, kind.hue, kind.worth);
  award(by, kind.worth * 3);
  if (versus.running && by && by.kind !== "touch") {
    by.vs += 2;
  }
  // Whatever a thief was carrying is dropped for anyone to gather.
  for (const b of c.loot) {
    const angle = rand(0, Math.PI * 2);
    const speed = rand(15, 30) * U;
    strays.push({ x: c.x, y: c.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, hue: b.hue, phase: b.phase, age: 0 });
  }
  if (c.kind === "splitter") {
    hatchMinis(c);
  }
  if (kind.boss) {
    audio.sfx.big(MAX_CHARGE);
    quest.hearts = Math.min(MAX_HEARTS, quest.hearts + 1);
    pickups.push({ kind: pick(ORB_KINDS), x: c.x, y: c.y, age: 0, phase: rand(0, 6) });
    for (const p of players.values()) {
      rumble(p, 1, 0.7, 500);
    }
  }
}

// ---------------------------------------------------------------- quest

function resetQuest() {
  quest.wave = 0;
  quest.queue = [];
  quest.fighting = false;
  quest.rest = 3;
  quest.hearts = QUEST_HEARTS;
  quest.over = 0;
  quest.wipe = false;
  quest.gone = 0;
}

/** Who a wave sends: each new kind arrives in its own wave, then joins the mix. */
function waveList(n: number) {
  if (n % 5 === 0) {
    // The bosses take turns.
    return [BOSSES[(n / 5 - 1) % BOSSES.length]];
  }
  const pool: BaddieKind[] = ["chaser"];
  if (n >= 2) pool.push("thief");
  if (n >= 3) pool.push("splitter");
  if (n >= 4) pool.push("shooter");
  if (n >= 6) pool.push("armoured");
  const count = Math.min(8, 1 + Math.ceil(n / 2));
  const list = [pool[pool.length - 1]];
  while (list.length < count) {
    list.push(pick(pool));
  }
  return list;
}

/** Tells the leaderboard the best this device has done. */
function reportScores() {
  board.report(quest.best, Object.values(dungeon.stars).reduce((sum, stars) => sum + stars, 0));
}

function saveBest() {
  if (quest.wave > quest.best) {
    quest.best = quest.wave;
    reportScores();
    try {
      localStorage.setItem(QUEST_STORE, String(quest.best));
    } catch {
      // Not saved; it still shows for this visit.
    }
  }
}

/** The last heart is gone: the quest stops, shows how far it got, and starts over. */
function endQuest() {
  quest.wave = Math.max(0, quest.wave - (quest.fighting ? 1 : 0));
  saveBest();
  quest.over = 6;
  quest.wipe = true;
  audio.say("Good try!", { queue: true });
}

function updateQuest(dt: number) {
  if (quest.over > 0) {
    if (quest.wipe) {
      quest.wipe = false;
      for (const c of chasers) {
        for (let n = 0; n < 20; n++) {
          spark(c.x, c.y, BADDIES[c.kind].hue, 60, rand(0.4, 1), rand(0.8, 1.8));
        }
      }
      chasers.length = 0;
      bolts.length = 0;
    }
    quest.over -= dt;
    if (quest.over <= 0) {
      resetQuest();
    }
    return;
  }
  // It waits for someone who is steering.
  const anyone = [...players.values()].some((p) => p.kind !== "touch" && !p.auto && !p.asleep && !p.driving);
  if (!anyone) {
    return;
  }
  if (!quest.fighting) {
    quest.rest -= dt;
    if (quest.rest <= 0) {
      quest.wave += 1;
      quest.queue = waveList(quest.wave);
      quest.fighting = true;
      quest.gone = 0;
      quest.spawnIn = 1.5;
      const boss = BADDIES[quest.queue[0]].boss;
      const title = BOSS_NAMES[quest.queue[0]] || `Wave ${quest.wave}`;
      floater(title, W / 2, H * 0.4, boss ? 355 : 190, 10);
      audio.say(title, { urgent: true });
      audio.sfx.growl();
    }
    return;
  }
  const cap = Math.min(5, 2 + Math.floor(quest.wave / 3));
  if (quest.queue.length) {
    quest.spawnIn -= dt;
    if (quest.spawnIn <= 0 && chasers.length < cap) {
      spawnBaddie(quest.queue.shift() || "chaser");
      quest.spawnIn = 2.2;
    }
  } else if (!chasers.length) {
    quest.fighting = false;
    quest.rest = 4;
    saveBest();
    audio.sfx.fanfare();
    floater("Clear!", W / 2, H * 0.4, GOLD_HUE, 10);
    if (scoring()) {
      for (const p of players.values()) {
        if (canBeChased(p)) {
          p.pot += 10 * quest.wave;
        }
      }
    }
  }
}

/** Which piece of a dragon's tail a circle touches, the tip first, or -1. */
function wormTouch(c: Baddie, x: number, y: number, r: number) {
  for (let n = c.tail.length - 1; n >= 0; n--) {
    if (Math.hypot(c.tail[n].x - x, c.tail[n].y - y) < r + WORM_R * U) {
      return n;
    }
  }
  return -1;
}

/** The tip of the tail comes off. With the last piece gone, the head can be struck. */
function popTail(c: Baddie, by: Player | null) {
  const piece = c.tail.pop();
  if (!piece) {
    return;
  }
  c.tailSafe = 0.35;
  for (let n = 0; n < 26; n++) {
    spark(piece.x, piece.y, GOLD_HUE + rand(-20, 20), 65, rand(0.4, 1), rand(0.8, 1.8));
  }
  audio.sfx.hit(c.maxTail - c.tail.length);
  rumble(by, 0.8, 0.4, 140);
  feed(by, BADDIES.worm.hue, 1);
  award(by, 3);
  if (!c.tail.length) {
    c.stun = 1.2;
    c.kx = 0;
    c.ky = 0;
    audio.sfx.growl();
  }
}

/** The tail follows the head in a line, and hurts whoever runs into it. */
function updateWorm(c: Baddie, dt: number) {
  c.tailSafe = Math.max(0, c.tailSafe - dt);
  let leader: Point = c;
  let gap = (c.r * 0.8 + WORM_R) * U;
  for (const piece of c.tail) {
    const dx = leader.x - piece.x;
    const dy = leader.y - piece.y;
    const distance = Math.hypot(dx, dy);
    if (distance > gap) {
      const pull = 1 - gap / distance;
      piece.x += dx * pull;
      piece.y += dy * pull;
    }
    pushOut(piece, WORM_R * 0.6 * U);
    leader = piece;
    gap = WORM_R * 1.7 * U;
  }
  if (c.age < 1) {
    return;
  }
  for (const p of players.values()) {
    if (p.kind === "touch" || p.bubble) {
      continue;
    }
    const n = wormTouch(c, p.x, p.y, p.r * U);
    if (n < 0) {
      continue;
    }
    const piece = c.tail[n];
    if (p.strike > 0) {
      // A dash takes off the tip, and bounces off any other piece.
      const dx = p.x - piece.x;
      const dy = p.y - piece.y;
      const distance = Math.hypot(dx, dy) || 1;
      p.dash = 0;
      p.strike = 0;
      p.safe = 0.5;
      p.vx = (dx / distance) * 60 * U;
      p.vy = (dy / distance) * 60 * U;
      if (n === c.tail.length - 1 && c.tailSafe <= 0) {
        popTail(c, p);
      } else {
        audio.sfx.clang();
        rumble(p, 0.6, 0, 100);
      }
    } else if (canBeHurt(p)) {
      hurt(p, piece.x, piece.y);
    }
  }
}

function nearestEdge(c: Baddie) {
  if (maze && c.home) {
    // In a dungeon there is no edge to run for: it makes for its den.
    return c.home;
  }
  const e = c.r * U;
  const spots = [{ x: e, y: c.y }, { x: W - e, y: c.y }, { x: c.x, y: e }, { x: c.x, y: H - e }];
  return spots.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0];
}

/** Moves one baddie the way its kind does. */
function steerBaddie(c: Baddie, i: number, prey: Player[], dt: number, ramp: number) {
  const d = difficulty();
  const kind = BADDIES[c.kind];
  let pace = d.chase * kind.pace * ramp * U;
  let turn = d.turn * kind.turn;
  let goal: Point | null = prey[i % prey.length] || null;
  if (c.kind === "thief") {
    if (c.loot.length) {
      goal = c.flee;
      turn *= 2.5;
    } else {
      // The richest line of buddies is the one worth robbing.
      goal = prey.find((p) => p.buddies.length > 0) || null;
    }
  }
  if (!goal) {
    c.heading += Math.sin(clock * 0.7 + i) * dt;
    pace *= 0.4;
    c.x += Math.cos(c.heading) * pace * dt;
    c.y += Math.sin(c.heading) * pace * dt;
    return;
  }
  // In a maze it heads for the next cell on the way, not straight at a wall.
  const way = via(c, goal);
  const dx = way.x - c.x;
  const dy = way.y - c.y;
  const distance = Math.hypot(dx, dy) || 1;
  // It can only turn so fast, which is what lets a player get round it.
  const want = wrap(Math.atan2(dy, dx) - c.heading);
  c.heading += Math.max(-turn * dt, Math.min(turn * dt, want));
  if (c.kind === "shooter" && way === goal) {
    // It faces its prey, holds its range, and sidesteps round it.
    const ax = dx / distance;
    const ay = dy / distance;
    const radial = Math.max(-1, Math.min(1, (distance - SHOOT_RANGE * U) / (10 * U)));
    if (Math.random() < dt * 0.3) {
      c.spin = -c.spin;
    }
    c.x += (ax * radial - ay * c.spin * 0.6) * pace * dt;
    c.y += (ay * radial + ax * c.spin * 0.6) * pace * dt;
    c.fire -= dt;
    if (c.fire <= 0) {
      c.fire = rand(2.4, 3.6) / ramp;
      fireBolt(c, c.heading);
      audio.sfx.bounce();
    }
    return;
  }
  if (c.kind === "boss") {
    // Down to half its hits it is enraged: faster, and quicker with its tricks.
    const rage = c.hp <= c.maxHp / 2;
    if (rage) {
      pace *= 1.4;
    }
    c.fire -= dt;
    if (c.fire <= 0) {
      c.fire = (rage ? 2.4 : 3.8) / ramp;
      c.trick = (c.trick + 1) % 3;
      if (c.trick === 1 && chasers.length < 6) {
        hatchMinis(c);
        audio.sfx.growl();
      } else if (c.trick === 2) {
        // A fan of bolts straight at its prey.
        for (let n = -2; n <= 2; n++) {
          fireBolt(c, Math.atan2(goal.y - c.y, goal.x - c.x) + n * 0.2);
        }
        audio.sfx.bounce();
      } else {
        const turn = rand(0, Math.PI * 2);
        for (let n = 0; n < 14; n++) {
          fireBolt(c, turn + (n * Math.PI * 2) / 14);
        }
        audio.sfx.bounce();
      }
    }
  }
  if (c.kind === "spinner") {
    c.whirl = wrap(c.whirl + dt * 1.2 * ramp * (c.hp <= c.maxHp / 2 ? 1.5 : 1));
    c.fire -= dt;
    if (c.fire <= 0) {
      c.fire = 0.55;
      fireBolt(c, c.whirl + Math.PI / 2);
      fireBolt(c, c.whirl - Math.PI / 2);
    }
  }
  if (c.kind === "warden") {
    const rage = c.hp <= c.maxHp / 2;
    c.fire -= dt;
    if (c.fire <= 0) {
      c.fire = (rage ? 2.2 : 3.2) / ramp;
      // A ring with one gap in it, and no telling where the gap will be.
      const gap = rand(0, Math.PI * 2);
      for (let n = 0; n < 26; n++) {
        const angle = (n * Math.PI * 2) / 26;
        if (Math.abs(wrap(angle - gap)) > 0.42) {
          fireBolt(c, angle);
        }
      }
      audio.sfx.bounce();
    }
  }
  if (c.kind === "worm") {
    const left = c.maxTail ? c.tail.length / c.maxTail : 0;
    pace *= 1.5 - 0.5 * left;
    // It snakes from side to side as it comes.
    c.heading += Math.sin(clock * 4) * 0.8 * dt;
    c.fire -= dt;
    if (c.fire <= 0) {
      c.fire = (1.8 + 2 * left) / ramp;
      const spread = c.tail.length ? 1 : 2;
      for (let n = -spread; n <= spread; n++) {
        fireBolt(c, c.heading + n * 0.22);
      }
      audio.sfx.bounce();
    }
  }
  c.x += Math.cos(c.heading) * pace * dt;
  c.y += Math.sin(c.heading) * pace * dt;
}

/**
 * Sends out one shot along each angle, made of everything the player holds.
 * Weapons stack: each kind held adds its trait to every shot, so multi shot
 * plus bouncer is bouncing balls, and a comet on top sends them through
 * shields. A second or third of the same kind makes its trait stronger.
 */
function volley(p: Player, angles: number[]) {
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
      hue: WEAPONS[p.weapon || "spread"].hue,
      life,
      bounces: bouncer * WEAPONS.bouncer.bounces,
      pierce: comet > 0,
      // Plain bolts stop at the first thing they hit; the rest carry on.
      stops: !bouncer && !comet,
      last: null,
    });
  }
  if (!p.weapon) audio.sfx.shoot("spread");
  for (const kind of kindsOf(p.mods)) {
    audio.sfx.shoot(kind);
  }
}

/** Spending the last upgraded shot restores the basic shot. */
function spend(p: Player, amount: number) {
  p.ammo -= amount;
  if (p.ammo <= 0) {
    p.weapon = null;
    p.mods = {};
    p.ammo = 0;
  }
}

/** Fires what a player holds, the way it is steering or facing. */
function shoot(p: Player) {
  if (p.fireCool > 0 || p.ko > 0 || p.bubble) return;
  const count = p.mods.spread ? 3 + p.mods.spread * 2 : 1;
  const push = Math.hypot(p.moveX, p.moveY);
  const aim = push > 0.3 ? Math.atan2(p.moveY, p.moveX) : Math.atan2(p.faceY, p.faceX);
  const angles = [];
  for (let i = 0; i < count; i++) {
    angles.push(aim + (i - (count - 1) / 2) * WEAPONS.spread.fan);
  }
  volley(p, angles);
  rumble(p, p.mods.comet ? 0.9 : 0.4, 0.6, p.mods.comet ? 200 : 90);
  if (p.weapon) spend(p, 1);
  p.fireCool = 0.35;
  p.fierce = 0.3;
  p.vx -= Math.cos(aim) * 25 * U;
  p.vy -= Math.sin(aim) * 25 * U;
}

/**
 * A fully charged explosion from a player holding a weapon: the weapon fires
 * all the way round. It costs as much as a few ordinary shots.
 */
function nova(p: Player) {
  const count = NOVA_SHOTS + (p.mods.spread || 0) * 4;
  const turn = rand(0, Math.PI * 2);
  const angles = [];
  for (let i = 0; i < count; i++) {
    angles.push(turn + (i * Math.PI * 2) / count);
  }
  volley(p, angles);
  spend(p, NOVA_COST);
  // And it burns up one of the power-ups that made it.
  if (p.weapon) {
    const left = (p.mods[p.weapon] ?? 0) - 1;
    p.mods[p.weapon] = left;
    if (left <= 0) {
      delete p.mods[p.weapon];
      p.weapon = kindsOf(p.mods)[0] || null;
      p.ammo = p.weapon ? p.ammo : 0;
    }
  }
  p.fierce = 0.6;
}

function updateWeapons(dt: number) {
  // Orbs turn up now and then, while someone with an avatar is playing.
  const wanted = settings.powerups === "on" && settings.play !== "poke";
  const stocked = wanted && !inHub();
  if (!wanted) {
    pickups.length = 0;
  }
  let avatars = 0;
  for (const p of players.values()) {
    avatars += p.kind !== "touch" ? 1 : 0;
  }
  if (stocked && avatars && pickups.length < 2) {
    pickupWait -= dt;
    if (pickupWait <= 0) {
      pickupWait = rand(10, 18);
      pickups.push({ kind: pick(ORB_KINDS), ...(nearSpot() || { x: rand(0.15, 0.85) * W, y: rand(0.2, 0.75) * H }), age: 0, phase: rand(0, 6) });
    }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    // An orb a dungeon map put there waits to be found.
    k.age += k.keep ? 0 : dt;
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
      p.fireCool = 0;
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
    if (!spent && bounceOff(q, edge)) {
      if (q.bounces > 0) {
        q.bounces -= 1;
        q.last = null;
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
      if (c === q.last || c.age < 1 || distance >= (q.r + c.r) * U) {
        continue;
      }
      const side = Math.abs(wrap(Math.atan2(dy, dx) - c.heading));
      if (q.pierce || isOpen(c, side, Math.atan2(dy, dx))) {
        q.last = c;
        strike(n, owner, q.x, q.y);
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
    for (const c of chasers) {
      // A dragon's tail: a shot takes off the tip, and stops at any other piece.
      const n = spent || c.age < 1 ? -1 : wormTouch(c, q.x, q.y, q.r * U);
      if (n < 0 || q.last === c.tail[n]) {
        continue;
      }
      q.last = c.tail[n];
      if (n === c.tail.length - 1 && c.tailSafe <= 0) {
        popTail(c, owner);
        spent = !q.pierce;
      } else if (!q.pierce) {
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
    if ((settings.pvp === "on" || settings.play === "versus") && !spent) {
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
function shove(x: number, y: number, reach: number, power: number) {
  for (const c of chasers) {
    const dx = c.x - x;
    const dy = c.y - y;
    const distance = Math.hypot(dx, dy) || 1;
    if (c.kind === "armoured" && !c.cracked && power >= CRACK_POWER && distance < reach + c.r * U && c.age >= 1) {
      c.cracked = true;
      c.calm = 0;
      audio.sfx.hit(3);
      for (let n = 0; n < 30; n++) {
        spark(c.x, c.y, 205 + rand(-15, 15), 70, rand(0.4, 1), rand(0.8, 1.8));
      }
    }
    if (distance < reach + c.r * U && c.calm <= 0 && c.age >= 1) {
      // A boss is barely moved, and shrugs off the next few blasts altogether.
      const tough = BADDIES[c.kind].boss;
      const knock = (25 + power * 12) * U * (tough ? 0.25 : 1);
      c.kx = (dx / distance) * knock;
      c.ky = (dy / distance) * knock;
      c.stun = (power > 2 ? 1.5 : 0.4) * (tough ? 0.25 : 1);
      c.calm = tough ? 3 : 1.2;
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
  // And it snuffs out any bolt it reaches.
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    if (Math.hypot(b.x - x, b.y - y) < reach) {
      for (let n = 0; n < 8; n++) {
        spark(b.x, b.y, 20, 30, rand(0.2, 0.5), rand(0.5, 1));
      }
      bolts.splice(i, 1);
    }
  }
}

function updateBaddies(dt: number) {
  const d = difficulty();
  const questing = settings.play === "quest";
  // A quest sends its own baddies, and more spike balls the further it goes.
  const want = questing
    ? { chasers: 0, drifters: quest.over > 0 ? 0 : Math.min(4, Math.floor(quest.wave / 3)) }
    : maze
      ? // A dungeon keeps the baddies its map put there.
        { chasers: settings.danger === "off" ? 0 : -1, drifters: settings.danger === "off" ? 0 : drifters.length }
      : danger();
  if (!questing && want.chasers === 0) {
    chasers.length = 0;
    bolts.length = 0;
  }
  drifters.length = Math.min(drifters.length, want.drifters);
  const ramp = questing ? Math.min(1.6, 1 + Math.max(0, quest.wave - 1) * 0.04) : 1;

  // Whoever is winning is chased first.
  const prey = [...players.values()].filter(canBeChased).sort((a, b) => score(b) - score(a));
  if (questing) {
    updateQuest(dt);
  } else if (chasers.length < want.chasers && prey.length) {
    chaserWait -= dt;
    if (chaserWait <= 0) {
      chaserWait = 7;
      spawnBaddie(pick(MIX[settings.difficulty]));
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
    if (c.doomed) {
      killChaser(i, null);
      continue;
    }
    if (c.down > 0) {
      // A twin lying down stays down, whatever shoves it, until its time is up.
      c.stun = Math.max(c.stun, c.down);
      c.down -= dt;
      if (c.down <= 0) {
        c.hp = 2;
        c.flinch = 1;
        c.stun = 0;
        audio.sfx.growl();
      }
    }
    c.age += dt;
    c.calm = Math.max(0, c.calm - dt);
    c.flinch = Math.max(0, c.flinch - dt);
    if (c.stun > 0) {
      c.stun -= dt;
      c.x += c.kx * dt;
      c.y += c.ky * dt;
      c.kx *= drag;
      c.ky *= drag;
    } else if (c.age >= 1) {
      steerBaddie(c, i, prey, dt, ramp);
    }
    const edge = c.r * U;
    c.x = Math.max(edge, Math.min(W - edge, c.x));
    c.y = Math.max(edge, Math.min(H - edge, c.y));
    pushOut(c, edge);
    if (c.tail.length) {
      updateWorm(c, dt);
    }
    if (c.age < 1) {
      continue;
    }
    if (c.loot.length && c.flee && Math.hypot(c.x - c.flee.x, c.y - c.flee.y) < 4 * U) {
      // The thief got away, and what it took is gone.
      chasers.splice(i, 1);
      quest.gone += 1;
      for (let n = 0; n < 16; n++) {
        spark(c.x, c.y, 150, 40, rand(0.3, 0.8), rand(0.6, 1.4));
      }
      audio.sfx.fizzle();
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
        const open = isOpen(c, side, Math.atan2(dy, dx));
        if (open && strike(i, p, p.x, p.y)) {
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
        if (!open) {
          audio.sfx.clang();
        }
        rumble(p, 0.6, 0, 100);
      } else if (c.kind === "thief") {
        // It doesn't hurt: it takes the last two buddies in line and runs.
        if (!c.loot.length && c.stun <= 0 && p.buddies.length && canBeHurt(p)) {
          c.loot = p.buddies.splice(-2);
          if (p.buddies.length < PARADE) {
            p.paradeIn = 0;
          }
          p.safe = 1;
          c.flee = nearestEdge(c);
          floater("Hey!", p.x, p.y - p.r * 2 * U, 150, 5);
          audio.sfx.ouch();
          rumble(p, 0.8, 0.4, 200);
        }
      } else if (c.stun <= 0 && canBeHurt(p)) {
        hurt(p, c.x, c.y);
        c.stun = 1.5;
        c.kx = (-dx / distance) * 30 * U;
        c.ky = (-dy / distance) * 30 * U;
      }
    }
  }

  // Baddies keep a little apart, so that two never hide as one.
  for (let i = 0; i < chasers.length; i++) {
    for (let j = i + 1; j < chasers.length; j++) {
      const a = chasers[i];
      const b = chasers[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy);
      const room = (a.r + b.r) * 0.9 * U;
      if (a.age >= 1 && b.age >= 1 && distance < room && distance > 0.01) {
        const push = ((room - distance) / 2) * Math.min(1, dt * 8);
        a.x -= (dx / distance) * push;
        a.y -= (dy / distance) * push;
        b.x += (dx / distance) * push;
        b.y += (dy / distance) * push;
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
    bounceOff(h, edge);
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

  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    b.life -= dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    let gone = b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H || pushOut(b, BOLT_R * U) !== null;
    for (const p of players.values()) {
      if (!gone && canBeHurt(p) && Math.hypot(p.x - b.x, p.y - b.y) < (p.r + BOLT_R) * U) {
        hurt(p, b.x, b.y);
        gone = true;
      }
    }
    if (gone) {
      bolts.splice(i, 1);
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
    pushOut(b, 2.3 * U);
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
      if (p.kind === "touch" || p.ko > 0 || Math.hypot(p.x - b.x, p.y - b.y) > (p.r + 2.5) * U) {
        continue;
      }
      const owner = p;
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

// ---------------------------------------------------------------- dungeon

/**
 * Moves a circle out of any wall it has sunk into, and says which way it was
 * pushed, or null when it touched nothing. Outside a dungeon there are no walls.
 */
function pushOut(o: Point, r: number) {
  const map = maze;
  if (!map) {
    return null;
  }
  const t = TILE * U;
  let nx = 0;
  let ny = 0;
  const x0 = Math.floor((o.x - r) / t);
  const x1 = Math.floor((o.x + r) / t);
  const y0 = Math.floor((o.y - r) / t);
  const y1 = Math.floor((o.y + r) / t);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!isSolid(map, tx, ty)) {
        continue;
      }
      const dx = o.x - Math.max(tx * t, Math.min(tx * t + t, o.x));
      const dy = o.y - Math.max(ty * t, Math.min(ty * t + t, o.y));
      const distance = Math.hypot(dx, dy);
      if (distance >= r) {
        continue;
      }
      if (distance > 0.001) {
        o.x += (dx / distance) * (r - distance);
        o.y += (dy / distance) * (r - distance);
        nx += dx / distance;
        ny += dy / distance;
      } else {
        // Its middle is inside the wall: out by the nearest open side.
        const sides = [
          { x: -1, y: 0, far: o.x - tx * t },
          { x: 1, y: 0, far: tx * t + t - o.x },
          { x: 0, y: -1, far: o.y - ty * t },
          { x: 0, y: 1, far: ty * t + t - o.y },
        ].filter((side) => !isSolid(map, tx + side.x, ty + side.y));
        sides.sort((a, b) => a.far - b.far);
        if (sides.length) {
          o.x += sides[0].x * (sides[0].far + r);
          o.y += sides[0].y * (sides[0].far + r);
          nx += sides[0].x;
          ny += sides[0].y;
        }
      }
    }
  }
  return nx || ny ? { x: nx, y: ny } : null;
}

/** Turns back something that has run into a wall. It says whether one was hit. */
function bounceOff(o: Mover, r: number) {
  const hit = pushOut(o, r);
  if (!hit) {
    return false;
  }
  const length = Math.hypot(hit.x, hit.y) || 1;
  const into = (o.vx * hit.x + o.vy * hit.y) / length;
  if (into < 0) {
    o.vx -= (2 * into * hit.x) / length;
    o.vy -= (2 * into * hit.y) / length;
  }
  return true;
}

function mazeCell(o: Point) {
  const map = maze;
  if (!map) {
    return 0;
  }
  return cellAt(map, o.x / (TILE * U), o.y / (TILE * U));
}

/** Where to head for, to reach a goal: the goal, or in a maze the next cell on the way. */
function via(o: Point, goal: Point) {
  const map = maze;
  if (!map) {
    return goal;
  }
  const from = mazeCell(o);
  const to = mazeCell(goal);
  const next = from === to ? -1 : toward(map, from, to);
  if (next < 0) {
    return goal;
  }
  const at = middle(map, next);
  return { x: at.x * TILE * U, y: at.y * TILE * U };
}

/** A spot in the open near the players, for something new to turn up at. Null outside a dungeon. */
function nearSpot() {
  const map = maze;
  if (!map) {
    return null;
  }
  const at = mazeCell(lead || { x: cam.x + VW / 2, y: cam.y + VH / 2 });
  const walk = distances(map, at);
  let cx = at % map.cols;
  let cy = Math.floor(at / map.cols);
  for (let tries = 0; tries < 8; tries++) {
    // Somewhere a few cells' walk away: not behind a locked door or a sealed wall.
    const x = Math.max(0, Math.min(map.cols - 1, (at % map.cols) + Math.round(rand(-2.4, 2.4))));
    const y = Math.max(0, Math.min(map.rows - 1, Math.floor(at / map.cols) + Math.round(rand(-1.4, 1.4))));
    if (walk[y * map.cols + x] >= 0 && walk[y * map.cols + x] <= 5) {
      cx = x;
      cy = y;
      break;
    }
  }
  return { x: (cx * CELL + 3 + rand(-1.2, 1.2)) * TILE * U, y: (cy * CELL + 3 + rand(-1.2, 1.2)) * TILE * U };
}

/** A resized screen changes U, and so the size of the dungeon and all that is in it. */
function rescale(k: number) {
  if (!Number.isFinite(k) || k === 1) {
    return;
  }
  const lists: Iterable<Point & { buddies?: Point[]; tail?: Point[]; home?: Point }>[] = [players.values(), chasers, drifters, targets, pickups, strays, shots, bolts, particles, floaters, rockets];
  for (const list of lists) {
    for (const o of list) {
      o.x *= k;
      o.y *= k;
      for (const b of [...(o.buddies || []), ...(o.tail || [])]) {
        b.x *= k;
        b.y *= k;
      }
      if (o.home) {
        o.home = { x: o.home.x * k, y: o.home.y * k };
      }
    }
  }
  if (bank) {
    bank.x *= k;
    bank.y *= k;
  }
  cam.x *= k;
  cam.y *= k;
}

function emptyWorld() {
  for (const list of [chasers, drifters, targets, pickups, strays, shots, bolts, rockets]) {
    list.length = 0;
  }
  bank = null;
}

function unlocked() {
  let top = 1;
  for (let level = 1; level < LEVELS; level++) {
    if (dungeon.stars[level] > 0) {
      top = level + 1;
    }
  }
  return top;
}

/** Opens a level's maze, or with 0 the map room: beside a level's door, if one is given. */
function loadDungeon(level: number, from = 0) {
  maze = level ? buildLevel(level) : buildHub();
  const t = TILE * U;
  W = maze.tw * t;
  H = maze.th * t;
  emptyWorld();
  dungeon.level = level;
  dungeon.gems = 0;
  dungeon.kos = 0;
  dungeon.secrets = 0;
  dungeon.keys = new Set();
  dungeon.done = 0;
  syncTheme();
  dungeon.homeHold = 0;
  dungeon.homeArmed = false;
  for (const gem of maze.gems) {
    gem.taken = false;
  }
  for (const spot of maze.spikes) {
    const angle = rand(0, Math.PI * 2);
    drifters.push({ x: spot.x * t, y: spot.y * t, vx: Math.cos(angle), vy: Math.sin(angle), r: 3.6, age: 0, phase: rand(0, 6) });
  }
  for (const orb of maze.orbs) {
    pickups.push({ kind: orb.kind, x: orb.x * t, y: orb.y * t, age: 1, keep: true, phase: rand(0, 6) });
  }
  const door = maze.doors.find((d) => d.level === from);
  const at = door ? { x: door.x, y: door.y + (door.y < 8 ? 2.5 : -2.5) } : maze.start;
  let n = 0;
  for (const p of players.values()) {
    if (p.kind === "touch") {
      continue;
    }
    p.x = at.x * t + Math.cos(n * 2.4) * Math.min(n, 3) * 3 * U;
    p.y = at.y * t + Math.sin(n * 2.4) * Math.min(n, 3) * 3 * U;
    n += 1;
    p.vx = 0;
    p.vy = 0;
    p.dash = 0;
    p.bubble = false;
    p.away = 0;
    p.ko = 0;
    p.safe = SAFE_AFTER;
    for (const b of p.buddies) {
      b.x = p.x;
      b.y = p.y;
    }
  }
  lead = null;
  cam.x = Math.max(0, Math.min(W - VW, at.x * t - VW / 2));
  cam.y = Math.max(0, Math.min(H - VH, at.y * t - VH / 2));
  if (level) {
    audio.say(`Level ${level}`, { urgent: true });
  }
}

/** Back to a world the size of the screen. */
function leaveDungeon() {
  for (const p of players.values()) {
    if (p.kind !== "touch") {
      p.x = rand(0.3, 0.7) * VW;
      p.y = rand(0.3, 0.7) * VH;
      p.bubble = false;
      p.buddies = [];
    }
  }
  maze = null;
  lead = null;
  cam.x = 0;
  cam.y = 0;
  W = VW;
  H = VH;
  emptyWorld();
  dungeon.result = null;
  syncTheme();
}

/** A straggler, or a player knocked out, is put in a bubble that floats to the others. */
function bubbleUp(p: Player) {
  p.bubble = true;
  p.ko = 0;
  p.bubbleAge = 0;
  p.away = 0;
  p.charge = 0;
  p.dash = 0;
  p.strike = 0;
  p.vx = 0;
  p.vy = 0;
  letGo(p);
  audio.sfx.chargeEnd(p.id);
  audio.sfx.bounce();
}

function popBubble(p: Player) {
  if (!p.bubble || p.bubbleAge < 0.6) {
    return;
  }
  p.bubble = false;
  p.away = 0;
  p.safe = SAFE_AFTER;
  p.boing = 1;
  audio.sfx.pop(popStep++);
  audio.sfx.wake();
  for (let i = 0; i < 26; i++) {
    spark(p.x, p.y, 195 + rand(-15, 15), 60, rand(0.4, 1), rand(0.8, 1.8));
  }
}

/** A bubble drifts over the walls to whoever is in front, and bobs beside them. */
function floatBubble(p: Player, dt: number) {
  p.bubbleAge += dt;
  if (!lead || lead === p) {
    return;
  }
  const dx = lead.x - p.x;
  const dy = lead.y - 9 * U - p.y;
  const distance = Math.hypot(dx, dy) || 1;
  const pace = Math.min(70 * U, distance * 2);
  p.x += (dx / distance) * pace * dt + Math.cos(clock * 2 + p.hue) * 3 * U * dt;
  p.y += (dy / distance) * pace * dt + Math.sin(clock * 3 + p.hue) * 3 * U * dt;
}

/** Who the screen follows: of those steering, whoever is nearest the way out. */
function pickLead() {
  const map = maze;
  if (!map) {
    return null;
  }
  const bodies = [...players.values()].filter((p) => p.kind !== "touch" && !p.bubble);
  const steering = bodies.filter((p) => !p.auto && !p.asleep);
  const pool = steering.length ? steering : bodies;
  if (!pool.length) {
    return null;
  }
  const keep = lead && pool.includes(lead) ? lead : pool[0]!;
  if (!map.exit) {
    return keep;
  }
  const far = distances(map, cellAt(map, map.exit.x, map.exit.y));
  let best = keep;
  for (const p of pool) {
    // It takes a clear two cells' start to take the lead from someone.
    if (far[mazeCell(p)] < far[mazeCell(best)] - (best === keep ? 1 : 0)) {
      best = p;
    }
  }
  return best;
}

/** Keeps the best of each thing a level has been finished with, for the map room to show. */
function saveStars(level: number, stars: number, result: LevelResult) {
  const was = dungeon.detail[level] || { gems: 0, secrets: 0, clean: false };
  dungeon.stars[level] = Math.max(stars, dungeon.stars[level] || 0);
  dungeon.detail[level] = {
    gems: Math.max(was.gems, result.gems),
    total: result.total,
    secrets: Math.max(was.secrets, result.secrets),
    hidden: result.hidden,
    clean: was.clean || result.kos === 0,
  };
  try {
    localStorage.setItem(DUNGEON_STORE, JSON.stringify({ stars: dungeon.stars, detail: dungeon.detail }));
  } catch {
    // Not saved; the stars still count for this visit.
  }
  reportScores();
}

/** Someone reached the way out: a star for that, one for every gem, one if nobody was knocked out. */
function finishLevel() {
  const map = maze;
  if (!map) {
    return;
  }
  const total = map.gems.length;
  const stars = 1 + (dungeon.gems >= total ? 1 : 0) + (dungeon.kos === 0 ? 1 : 0);
  dungeon.result = { level: dungeon.level, stars, gems: dungeon.gems, total, kos: dungeon.kos, secrets: dungeon.secrets, hidden: map.treasures.length };
  dungeon.done = 6;
  saveStars(dungeon.level, stars, dungeon.result);
  chasers.length = 0;
  drifters.length = 0;
  bolts.length = 0;
  audio.sfx.fanfare();
  audio.say("Hooray!", { queue: true });
  for (const p of players.values()) {
    rumble(p, 1, 1, 600);
    if (p.bubble) {
      p.bubbleAge = 1;
      popBubble(p);
    }
  }
}

function updateDungeon(dt: number) {
  const map = maze;
  if (!map) {
    return;
  }
  const t = TILE * U;
  lead = pickLead();
  const live = [...players.values()].filter((p) => p.kind !== "touch" && !p.bubble);

  // The screen follows the players who are steering, and never loses the one in front.
  if (lead) {
    const group = live.filter((p) => !p.auto && !p.asleep);
    const crowd = group.length ? group : [lead];
    let x = 0;
    let y = 0;
    for (const p of crowd) {
      x += p.x / crowd.length;
      y += p.y / crowd.length;
    }
    const margin = 22 * U;
    x = Math.max(lead.x - VW / 2 + margin, Math.min(lead.x + VW / 2 - margin, (x + lead.x) / 2));
    y = Math.max(lead.y - VH / 2 + margin, Math.min(lead.y + VH / 2 - margin, (y + lead.y) / 2));
    const ease = 1 - Math.exp(-dt * 5);
    cam.x += (x - VW / 2 - cam.x) * ease;
    cam.y += (y - VH / 2 - cam.y) * ease;
  }
  // A map smaller than the screen sits in the middle of it.
  cam.x = W > VW ? Math.max(0, Math.min(W - VW, cam.x)) : (W - VW) / 2;
  cam.y = H > VH ? Math.max(0, Math.min(H - VH, cam.y)) : (H - VH) / 2;

  for (const p of players.values()) {
    if (p.kind === "touch") {
      continue;
    }
    if (p.bubble) {
      // Without anyone to pop it, a bubble pops itself. Otherwise a touch does it.
      if (!live.length) {
        p.bubbleAge = 1;
        popBubble(p);
      } else if (live.some((q) => q.ko <= 0 && Math.hypot(q.x - p.x, q.y - p.y) < (q.r + p.r + 2) * U)) {
        popBubble(p);
      }
      continue;
    }
    // Anyone left off the screen is fetched in a bubble.
    const off = p.x < cam.x - 2 * U || p.x > cam.x + VW + 2 * U || p.y < cam.y - 2 * U || p.y > cam.y + VH + 2 * U;
    p.away = off && p !== lead ? p.away + dt : 0;
    if (p.away > AWAY_AFTER) {
      bubbleUp(p);
    }
  }

  if (dungeon.done > 0) {
    dungeon.done -= dt;
    if (dungeon.done <= 0) {
      const from = dungeon.level;
      loadDungeon(0, from);
    }
    return;
  }
  const steering = live.filter((p) => !p.auto && !p.asleep && p.ko <= 0);

  // The map room: standing at a door that's open goes in.
  for (const door of map.doors) {
    const open = door.level <= unlocked();
    const there = open && steering.some((p) => Math.hypot(p.x - door.x * t, p.y - door.y * t) < 6 * U);
    door.hold = there ? (door.hold || 0) + dt : 0;
    if (door.hold > 1) {
      dungeon.result = null;
      loadDungeon(door.level);
      return;
    }
  }
  // The shop: standing on something a player can afford buys it.
  for (const entry of map.shop) {
    const buyer = steering.find((p) => Math.hypot(p.x - entry.x * t, p.y - entry.y * t) < 5 * U);
    const can = buyer && scoring() && buyer.points >= entry.cost && (entry.item === "orb" || !buyer.perks[entry.item]);
    entry.hold = can ? (entry.hold || 0) + dt : 0;
    entry.buyer = buyer || null;
    if (buyer && entry.hold > 1.2) {
      entry.hold = 0;
      buyer.points -= entry.cost;
      if (entry.item === "orb") {
        pickups.push({ kind: pick(ORB_KINDS), x: buyer.x, y: buyer.y, age: 1, phase: rand(0, 6) });
      } else {
        buyer.perks[entry.item] = true;
        buyer.shield = buyer.perks.shield ? 1 : 0;
        audio.sfx.powerup();
      }
      saveLedger(buyer);
      buyer.boing = 1;
      floater(entry.name, buyer.x, buyer.y - buyer.r * 2 * U, GOLD_HUE, 5);
      rumble(buyer, 0.5, 1, 250);
    }
  }
  if (!dungeon.level) {
    return;
  }

  for (const key of map.keys) {
    if (!key.taken && live.some((p) => Math.hypot(p.x - key.x * t, p.y - key.y * t) < (p.r + 2.5) * U)) {
      key.taken = true;
      dungeon.keys.add(key.colour);
      audio.sfx.powerup();
      floater("Key!", key.x * t, key.y * t, KEY_HUES[key.colour], 6);
      for (let i = 0; i < 24; i++) {
        spark(key.x * t, key.y * t, KEY_HUES[key.colour] + rand(-15, 15), 55, rand(0.4, 1), rand(0.7, 1.6));
      }
    }
  }
  for (const barrier of map.barriers) {
    // A door opens to anyone, once its key is found.
    const near = !barrier.open && barrier.kind !== "crack" && live.some((p) => Math.hypot(p.x - barrier.x * t, p.y - barrier.y * t) < 10 * U);
    if (near && barrier.kind === "door" && dungeon.keys.has(barrier.colour)) {
      openBarrier(barrier, KEY_HUES[barrier.colour]);
    } else if (near) {
      hint(barrier.kind === "door" ? "Find the key" : "Find the switch", barrier.x * t, barrier.y * t, barrier.kind === "door" ? KEY_HUES[barrier.colour] : 190);
    }
  }
  for (const plate of map.plates) {
    // A gate is open while someone stands on its switch, and for a short run after.
    const pressed = [...players.values()].some((p) => p.kind !== "touch" && !p.bubble && Math.hypot(p.x - plate.x * t, p.y - plate.y * t) < 4.5 * U);
    if (pressed) {
      plate.left = plate.time;
      if (!plate.barrier.open) {
        openBarrier(plate.barrier, 190);
      }
    } else if (plate.left && plate.left > 0) {
      plate.left -= dt;
      if (plate.left <= 0) {
        setBarrier(map, plate.barrier, false);
        audio.sfx.clang();
      }
    }
    plate.pressed = pressed;
  }
  for (const treasure of map.treasures) {
    const finder = treasure.taken ? null : live.find((p) => Math.hypot(p.x - treasure.x * t, p.y - treasure.y * t) < (p.r + 3) * U);
    if (finder) {
      treasure.taken = true;
      dungeon.secrets += 1;
      award(finder, 25);
      audio.sfx.gold();
      rumble(finder, 0.6, 1, 300);
      floater("Secret!", treasure.x * t, treasure.y * t, GOLD_HUE, 7);
      for (let i = 0; i < 40; i++) {
        spark(treasure.x * t, treasure.y * t, GOLD_HUE + rand(-10, 10), 75, rand(0.5, 1.3), rand(0.8, 2));
      }
    }
  }
  for (const gem of map.gems) {
    const taker = gem.taken ? null : live.find((p) => Math.hypot(p.x - gem.x * t, p.y - gem.y * t) < (p.r + 2.5) * U);
    if (taker) {
      gem.taken = true;
      dungeon.gems += 1;
      award(taker, 3);
      audio.sfx.sparkle();
      rumble(taker, 0.3, 0.8, 120);
      for (let i = 0; i < 24; i++) {
        spark(gem.x * t, gem.y * t, 190 + rand(-20, 20), 55, rand(0.4, 1), rand(0.7, 1.6));
      }
      floater(`${dungeon.gems}/${map.gems.length}`, gem.x * t, gem.y * t, 190, 5);
    }
  }
  // Baddies sleep in their dens until someone comes near.
  for (const den of map.dens) {
    if (settings.danger !== "off" && !den.awake && live.some((p) => Math.hypot(p.x - den.x * t, p.y - den.y * t) < 70 * U)) {
      den.awake = true;
      const c = spawnBaddie(den.kind, den.x * t, den.y * t);
      c.age = 0;
      c.home = { x: den.x * t, y: den.y * t };
      if (c.twin) {
        c.twin.age = 0;
        c.twin.home = c.home;
      }
      const name = BOSS_NAMES[den.kind];
      if (name) {
        audio.say(name, { urgent: true });
      }
      audio.sfx.growl();
    }
  }
  // The way home: standing on the start again, after having left it.
  const home = steering.some((p) => Math.hypot(p.x - map.start.x * t, p.y - map.start.y * t) < 5 * U);
  dungeon.homeArmed ||= steering.length > 0 && !home;
  dungeon.homeHold = home && dungeon.homeArmed ? dungeon.homeHold + dt : 0;
  if (dungeon.homeHold > 1.5) {
    loadDungeon(0, dungeon.level);
    return;
  }
  const exit = map.exit;
  if (!exit) {
    return;
  }
  if (exitSealed() && live.some((p) => Math.hypot(p.x - exit.x * t, p.y - exit.y * t) < 9 * U)) {
    hint("Beat the boss first", exit.x * t, exit.y * t - 7 * U, 355);
  }
  if (!exitSealed() && live.some((p) => p.ko <= 0 && Math.hypot(p.x - exit.x * t, p.y - exit.y * t) < 5.5 * U)) {
    finishLevel();
  }
}

/** A word of help where it is needed, no more than one every couple of seconds. */
function hint(text: string, x: number, y: number, hue: number) {
  if (hintWait <= 0) {
    hintWait = 2.5;
    floater(text, x, y, hue, 4.5);
  }
}

function openBarrier(barrier: Barrier, hue: number) {
  const map = maze;
  if (!map) {
    return;
  }
  const t = TILE * U;
  setBarrier(map, barrier, true);
  audio.sfx.squash();
  for (let i = 0; i < 40; i++) {
    spark((barrier.x0 + rand(0, barrier.w)) * t, (barrier.y0 + rand(0, barrier.h)) * t, hue + rand(-15, 15), 60, rand(0.4, 1.1), rand(0.8, 1.8));
  }
}

/** What a burst does to the maze: any burst clears vines, and a full one breaks cracked walls. */
function blastMaze(x: number, y: number, reach: number, power: number) {
  const map = maze;
  if (!map) {
    return;
  }
  const t = TILE * U;
  for (const patch of map.patches) {
    if (patch.kind === "vine" && !patch.gone && Math.hypot(patch.x * t - x, patch.y * t - y) < reach + t) {
      patch.gone = true;
      for (let i = 0; i < 20; i++) {
        spark((patch.x0 + rand(0, patch.w)) * t, (patch.y0 + rand(0, patch.h)) * t, 120 + rand(-20, 20), 40, rand(0.4, 0.9), rand(0.7, 1.5));
      }
    }
  }
  for (const barrier of map.barriers) {
    if (power < CRACK_POWER && barrier.kind === "crack" && !barrier.open && Math.hypot(barrier.x * t - x, barrier.y * t - y) < reach + t) {
      hint("Needs a full charge!", barrier.x * t, barrier.y * t, 30);
    }
  }
  if (power < CRACK_POWER) {
    return;
  }
  for (const barrier of map.barriers) {
    if (barrier.kind === "crack" && !barrier.open && Math.hypot(barrier.x * t - x, barrier.y * t - y) < reach + t) {
      openBarrier(barrier, 30);
      audio.sfx.hit(4);
    }
  }
}

/** The hazard a player is standing on, if any. */
function hazardUnder(p: Player) {
  const map = maze;
  if (!map) {
    return null;
  }
  const patch = patchAt(map, p.x / (TILE * U), p.y / (TILE * U));
  return patch && !patch.gone ? patch : null;
}

/** Four seconds to a geyser's round: quiet, then bubbling, then up it goes. */
function geyserBeat(patch: Patch) {
  return (clock + patch.phase) % 4;
}

function standOn(p: Player, patch: Patch, dt: number) {
  const t = TILE * U;
  if (patch.kind === "current") {
    p.x += patch.dx * 34 * U * dt;
    p.y += patch.dy * 34 * U * dt;
  } else if (patch.kind === "well") {
    // It pulls toward its middle, and it takes a steady push to get out.
    const dx = patch.x * t - p.x;
    const dy = patch.y * t - p.y;
    const distance = Math.hypot(dx, dy);
    if (distance > U) {
      p.x += (dx / distance) * 26 * U * dt;
      p.y += (dy / distance) * 26 * U * dt;
    }
  } else if (patch.kind === "vine") {
    if (p.dash > 0) {
      p.vx *= 0.4;
      p.vy *= 0.4;
    }
  } else if (patch.kind === "lava" || (patch.kind === "geyser" && geyserBeat(patch) > 3.4)) {
    // Only a dash gets across without a scorching; the blow knocks a player onward.
    if (canBeHurt(p)) {
      hurt(p, p.x - p.faceX * U, p.y - p.faceY * U);
    }
  }
}

function drawPatches(t: number) {
  const map = maze;
  if (!map) {
    return;
  }
  for (const patch of map.patches) {
    const x = patch.x0 * t;
    const y = patch.y0 * t;
    const w = patch.w * t;
    const h = patch.h * t;
    if (patch.gone || x > cam.x + VW || y > cam.y + VH || x + w < cam.x || y + h < cam.y) {
      continue;
    }
    const cx = patch.x * t;
    const cy = patch.y * t;
    if (patch.kind === "lava") {
      g.fillStyle = `hsla(14, 100%, ${46 + 6 * Math.sin(clock * 3 + patch.phase)}%, 0.8)`;
      g.fillRect(x, y, w, h);
      for (let n = 0; n < 4; n++) {
        const beat = (clock * 0.7 + patch.phase + n * 0.37) % 1;
        g.beginPath();
        g.arc(x + w * (0.2 + 0.2 * n), y + h * (0.25 + 0.5 * ((n * 0.61 + patch.phase) % 1)), beat * 1.6 * U, 0, Math.PI * 2);
        g.fillStyle = `hsla(45, 100%, 65%, ${0.7 * (1 - beat)})`;
        g.fill();
      }
    } else if (patch.kind === "ice") {
      g.fillStyle = "hsla(195, 90%, 82%, 0.28)";
      g.fillRect(x, y, w, h);
      g.beginPath();
      for (let n = 0; n < 3; n++) {
        g.moveTo(x + w * (0.15 + n * 0.3), y + h * 0.2);
        g.lineTo(x + w * (0.3 + n * 0.3), y + h * 0.05);
        g.moveTo(x + w * (0.1 + n * 0.3), y + h * 0.9);
        g.lineTo(x + w * (0.3 + n * 0.3), y + h * 0.7);
      }
      g.lineWidth = 0.3 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.5)";
      g.stroke();
    } else if (patch.kind === "current") {
      g.fillStyle = "hsla(200, 100%, 60%, 0.2)";
      g.fillRect(x, y, w, h);
      // Arrowheads that run the way it flows.
      g.beginPath();
      for (let n = 0; n < 3; n++) {
        const along = ((clock * 0.8 + n / 3) % 1) - 0.5;
        const ax = cx + patch.dx * along * w * 0.8;
        const ay = cy + patch.dy * along * h * 0.8;
        g.moveTo(ax - patch.dx * 1.5 * U - patch.dy * 2.4 * U, ay - patch.dy * 1.5 * U - patch.dx * 2.4 * U);
        g.lineTo(ax, ay);
        g.lineTo(ax - patch.dx * 1.5 * U + patch.dy * 2.4 * U, ay - patch.dy * 1.5 * U + patch.dx * 2.4 * U);
      }
      g.lineWidth = 0.5 * U;
      g.strokeStyle = "hsla(190, 100%, 80%, 0.7)";
      g.stroke();
    } else if (patch.kind === "vine") {
      g.fillStyle = "hsla(125, 70%, 30%, 0.4)";
      g.fillRect(x, y, w, h);
      g.beginPath();
      for (let n = 0; n < 6; n++) {
        const vx = x + w * ((n * 0.37 + patch.phase * 0.25) % 1);
        const vy = y + h * ((n * 0.53 + patch.phase * 0.4) % 1);
        g.moveTo(vx + 2.2 * U, vy);
        g.arc(vx, vy, 2.2 * U, 0, Math.PI * 1.4);
      }
      g.lineWidth = 0.5 * U;
      g.strokeStyle = "hsla(120, 80%, 55%, 0.85)";
      g.stroke();
    } else if (patch.kind === "well") {
      g.fillStyle = "hsla(270, 90%, 40%, 0.22)";
      g.fillRect(x, y, w, h);
      for (let n = 0; n < 3; n++) {
        g.beginPath();
        g.arc(cx, cy, (2 + n * 2.6) * U, -clock * (3 - n) + n, -clock * (3 - n) + n + Math.PI * 1.2);
        g.lineWidth = 0.45 * U;
        g.strokeStyle = `hsla(${275 + n * 20}, 100%, 72%, 0.75)`;
        g.stroke();
      }
    } else if (patch.kind === "geyser") {
      const beat = geyserBeat(patch);
      g.beginPath();
      g.arc(cx, cy, w * 0.5, 0, Math.PI * 2);
      g.fillStyle = "hsl(265, 30%, 6%)";
      g.fill();
      g.lineWidth = 0.4 * U;
      g.strokeStyle = `hsla(${(clock * 60 + patch.phase * 90) % 360}, 90%, 60%, 0.7)`;
      g.stroke();
      if (beat > 3.4) {
        g.beginPath();
        g.arc(cx, cy, w * (0.5 + 0.12 * Math.sin(clock * 40)), 0, Math.PI * 2);
        g.fillStyle = "hsla(285, 100%, 70%, 0.85)";
        g.fill();
        spark(cx, cy, 285 + rand(-40, 40), 60, rand(0.3, 0.6), rand(0.6, 1.4));
      } else if (beat > 2.4) {
        // Bubbles, faster and bigger, give fair warning.
        for (let n = 0; n < 3; n++) {
          const pop = (clock * (2 + beat) + n / 3) % 1;
          g.beginPath();
          g.arc(cx + Math.cos(n * 2.1) * w * 0.22, cy + Math.sin(n * 2.1) * w * 0.22, pop * 1.4 * U, 0, Math.PI * 2);
          g.strokeStyle = `hsla(285, 100%, 75%, ${1 - pop})`;
          g.stroke();
        }
      }
    }
  }
}

function drawFittings(t: number) {
  const map = maze;
  if (!map) {
    return;
  }
  // Doors, cracked walls and gates, over the wall they stand in.
  for (const barrier of map.barriers) {
    if (barrier.open) {
      continue;
    }
    const x = barrier.x0 * t;
    const y = barrier.y0 * t;
    const w = barrier.w * t;
    const h = barrier.h * t;
    if (barrier.kind === "door") {
      const hue = KEY_HUES[barrier.colour];
      g.fillStyle = `hsl(${hue}, 80%, 35%)`;
      g.fillRect(x, y, w, h);
      g.lineWidth = 0.5 * U;
      g.strokeStyle = `hsl(${hue}, 100%, 68%)`;
      g.strokeRect(x + 0.6 * U, y + 0.6 * U, w - 1.2 * U, h - 1.2 * U);
      g.beginPath();
      g.arc(x + w / 2, y + h / 2, 1.2 * U, 0, Math.PI * 2);
      g.fillStyle = "#0b0720";
      g.fill();
    } else if (barrier.kind === "crack") {
      g.beginPath();
      for (let n = 0; n < 3; n++) {
        const along = (n + 0.5) / 3;
        const sx = x + (w > h ? w * along : w * 0.5);
        const sy = y + (w > h ? h * 0.5 : h * along);
        g.moveTo(sx - 2 * U, sy - 2.4 * U);
        g.lineTo(sx + 0.6 * U, sy - 0.6 * U);
        g.lineTo(sx - 0.8 * U, sy + 0.6 * U);
        g.lineTo(sx + 2 * U, sy + 2.4 * U);
      }
      g.lineWidth = 0.45 * U;
      g.strokeStyle = "rgba(0, 0, 0, 0.75)";
      g.stroke();
    } else {
      g.fillStyle = "rgba(0, 0, 0, 0.55)";
      g.fillRect(x, y, w, h);
      g.beginPath();
      for (let n = 0; n < 5; n++) {
        const along = (n + 0.5) / 5;
        if (w > h) {
          g.moveTo(x + w * along, y);
          g.lineTo(x + w * along, y + h);
        } else {
          g.moveTo(x, y + h * along);
          g.lineTo(x + w, y + h * along);
        }
      }
      g.lineWidth = 0.7 * U;
      g.strokeStyle = "hsla(190, 60%, 80%, 0.9)";
      g.stroke();
    }
  }
  for (const plate of map.plates) {
    const x = plate.x * t;
    const y = plate.y * t;
    g.beginPath();
    g.arc(x, y, 4 * U, 0, Math.PI * 2);
    g.fillStyle = plate.pressed ? "hsla(190, 100%, 70%, 0.6)" : "hsla(190, 60%, 70%, 0.18)";
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = "hsla(190, 80%, 80%, 0.9)";
    g.stroke();
    if (plate.left && plate.left > 0 && !plate.pressed) {
      // How long the gate will stay open.
      g.beginPath();
      g.arc(x, y, 5 * U, -Math.PI / 2, -Math.PI / 2 + (plate.left / plate.time) * Math.PI * 2);
      g.lineWidth = 0.7 * U;
      g.strokeStyle = "#fff";
      g.stroke();
    }
  }
  for (const key of map.keys) {
    if (!key.taken) {
      drawKey(key.x * t, key.y * t + Math.sin(clock * 3) * 0.5 * U, 1.5 * U, KEY_HUES[key.colour]);
    }
  }
  for (const treasure of map.treasures) {
    if (!treasure.taken) {
      starPath(treasure.x * t, treasure.y * t, 3.2 * U * (1 + 0.08 * Math.sin(clock * 5)), clock);
      g.fillStyle = `hsl(${GOLD_HUE}, 100%, 62%)`;
      g.fill();
      g.lineWidth = 0.35 * U;
      g.strokeStyle = "#fff";
      g.stroke();
    }
  }
}

function drawKey(x: number, y: number, r: number, hue: number) {
  g.lineWidth = r * 0.5;
  g.lineCap = "round";
  g.strokeStyle = `hsl(${hue}, 100%, 65%)`;
  g.beginPath();
  g.arc(x - r, y, r * 0.8, 0, Math.PI * 2);
  g.moveTo(x - r * 0.2, y);
  g.lineTo(x + r * 1.8, y);
  g.lineTo(x + r * 1.8, y + r * 0.8);
  g.moveTo(x + r * 1.1, y);
  g.lineTo(x + r * 1.1, y + r * 0.6);
  g.stroke();
}

/** A boss keeps the way out shut until it is beaten. */
function exitSealed() {
  const map = maze;
  if (!map) {
    return false;
  }
  return settings.danger !== "off" && (map.dens.some((den) => BADDIES[den.kind].boss && !den.awake) || chasers.some((c) => BADDIES[c.kind].boss));
}

function drawMaze() {
  const map = maze;
  if (!map) {
    return;
  }
  const t = TILE * U;
  const hue = theme().hues[1];
  const x0 = Math.max(0, Math.floor(cam.x / t));
  const x1 = Math.min(map.tw - 1, Math.floor((cam.x + VW) / t));
  const y0 = Math.max(0, Math.floor(cam.y / t));
  const y1 = Math.min(map.th - 1, Math.floor((cam.y + VH) / t));
  drawPatches(t);
  g.fillStyle = `hsla(${hue}, 45%, 20%, 0.92)`;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (isSolid(map, tx, ty)) {
        g.fillRect(tx * t - 0.5, ty * t - 0.5, t + 1, t + 1);
      }
    }
  }
  // A bright line wherever wall meets floor.
  g.beginPath();
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!isSolid(map, tx, ty)) {
        continue;
      }
      if (!isSolid(map, tx - 1, ty)) { g.moveTo(tx * t, ty * t); g.lineTo(tx * t, ty * t + t); }
      if (!isSolid(map, tx + 1, ty)) { g.moveTo(tx * t + t, ty * t); g.lineTo(tx * t + t, ty * t + t); }
      if (!isSolid(map, tx, ty - 1)) { g.moveTo(tx * t, ty * t); g.lineTo(tx * t + t, ty * t); }
      if (!isSolid(map, tx, ty + 1)) { g.moveTo(tx * t, ty * t + t); g.lineTo(tx * t + t, ty * t + t); }
    }
  }
  g.lineWidth = 0.5 * U;
  g.lineCap = "round";
  g.strokeStyle = color(hue, 0.9);
  g.stroke();

  drawFittings(t);
  g.textAlign = "center";
  g.textBaseline = "middle";
  // The shop's wares, each with its price.
  for (const entry of map.shop) {
    const x = entry.x * t;
    const y = entry.y * t;
    // A tick for what whoever is standing there, or else whoever is in front, already has.
    const shopper = entry.buyer || lead;
    const owned = shopper && entry.item !== "orb" && shopper.perks[entry.item];
    g.beginPath();
    g.arc(x, y, 5 * U, 0, Math.PI * 2);
    g.fillStyle = `hsla(${GOLD_HUE}, 100%, 60%, 0.14)`;
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = `hsla(${GOLD_HUE}, 100%, 65%, 0.9)`;
    g.stroke();
    if (entry.hold && entry.hold > 0) {
      g.beginPath();
      g.arc(x, y, 6 * U, -Math.PI / 2, -Math.PI / 2 + Math.min(1, entry.hold / 1.2) * Math.PI * 2);
      g.lineWidth = 0.7 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.9)";
      g.stroke();
    }
    g.font = `700 ${2.3 * U}px system-ui, sans-serif`;
    g.fillStyle = "#fff";
    g.fillText(entry.name, x, y - 7.6 * U);
    g.font = `800 ${3 * U}px system-ui, sans-serif`;
    g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
    g.fillText(owned ? "✓" : String(entry.cost), x, y);
  }
  if (map.shop.length) {
    g.font = `800 ${4 * U}px system-ui, sans-serif`;
    g.fillStyle = `hsla(${GOLD_HUE}, 100%, 65%, 0.6)`;
    g.fillText(scoring() ? "SHOP" : "SHOP (points are off)", (map.shop[0].x + map.shop[1].x) * 0.5 * t, 8 * t);
  }
  const open = unlocked();
  for (const door of map.doors) {
    const x = door.x * t;
    const y = door.y * t;
    const locked = door.level > open;
    const doorHue = (door.level * 47) % 360;
    g.beginPath();
    g.arc(x, y, 5 * U, 0, Math.PI * 2);
    g.fillStyle = locked ? "rgba(255, 255, 255, 0.06)" : color(doorHue, 0.25);
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = locked ? "rgba(255, 255, 255, 0.2)" : color(doorHue, 0.9);
    g.stroke();
    if (door.hold && door.hold > 0) {
      g.beginPath();
      g.arc(x, y, 6 * U, -Math.PI / 2, -Math.PI / 2 + Math.min(1, door.hold) * Math.PI * 2);
      g.lineWidth = 0.7 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.9)";
      g.stroke();
    }
    g.font = `800 ${4.5 * U}px system-ui, sans-serif`;
    g.fillStyle = locked ? "rgba(255, 255, 255, 0.25)" : "#fff";
    g.fillText(String(door.level), x, y);
    for (let n = 0; n < 3; n++) {
      starPath(x + (n - 1) * 3.4 * U, y + 7.6 * U, 1.5 * U, -Math.PI / 2);
      g.fillStyle = n < (dungeon.stars[door.level] || 0) ? `hsl(${GOLD_HUE}, 100%, 62%)` : "rgba(255, 255, 255, 0.14)";
      g.fill();
    }
    // What the best visits found, so it is plain what is still to do there.
    const detail = dungeon.detail[door.level];
    if (detail) {
      const parts = [
        { text: `◆ ${detail.gems}/${detail.total ?? "?"}`, done: detail.gems >= (detail.total ?? Infinity) },
        ...(detail.hidden ? [{ text: `★ ${detail.secrets}/${detail.hidden}`, done: detail.secrets >= detail.hidden }] : []),
        { text: detail.clean ? "♥" : "♡", done: detail.clean },
      ];
      g.font = `700 ${1.9 * U}px system-ui, sans-serif`;
      parts.forEach((part, n) => {
        g.fillStyle = part.done ? "rgba(255, 255, 255, 0.9)" : "hsla(20, 100%, 70%, 0.95)";
        g.fillText(part.text, x + (n - (parts.length - 1) / 2) * 6.8 * U, y + 11 * U);
      });
    } else if (door.level === open) {
      // The next one to try.
      g.beginPath();
      g.arc(x, y, (6.2 + 0.6 * Math.sin(clock * 4)) * U, 0, Math.PI * 2);
      g.lineWidth = 0.4 * U;
      g.strokeStyle = "rgba(255, 255, 255, 0.7)";
      g.stroke();
    }
  }
  const exit = map.exit;
  if (!dungeon.level || !exit) {
    return;
  }

  // The way home, the way out, and the gems.
  const sx = map.start.x * t;
  const sy = map.start.y * t;
  g.beginPath();
  g.arc(sx, sy, 4.5 * U, 0, Math.PI * 2);
  g.lineWidth = 0.4 * U;
  g.strokeStyle = "rgba(255, 255, 255, 0.3)";
  g.stroke();
  g.font = `700 ${2.2 * U}px system-ui, sans-serif`;
  g.fillStyle = "rgba(255, 255, 255, 0.4)";
  g.fillText("MAP", sx, sy);
  if (dungeon.homeHold > 0) {
    g.beginPath();
    g.arc(sx, sy, 5.4 * U, -Math.PI / 2, -Math.PI / 2 + Math.min(1, dungeon.homeHold / 1.5) * Math.PI * 2);
    g.lineWidth = 0.7 * U;
    g.strokeStyle = "rgba(255, 255, 255, 0.9)";
    g.stroke();
  }
  const ex = exit.x * t;
  const ey = exit.y * t;
  const sealed = exitSealed();
  for (let ring = 0; ring < 3; ring++) {
    g.beginPath();
    g.arc(ex, ey, (2 + ring * 1.7) * U, clock * (ring + 1) * (sealed ? 0.2 : 1), clock * (ring + 1) * (sealed ? 0.2 : 1) + Math.PI * 1.4);
    g.lineWidth = 0.7 * U;
    g.strokeStyle = sealed ? "rgba(255, 255, 255, 0.25)" : `hsla(${GOLD_HUE + ring * 40}, 100%, 68%, 0.95)`;
    g.stroke();
  }
  for (const gem of map.gems) {
    if (gem.taken) {
      continue;
    }
    const x = gem.x * t;
    const y = gem.y * t + Math.sin(clock * 3 + gem.x) * 0.5 * U;
    const r = 2 * U;
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r * 0.75, y);
    g.lineTo(x, y + r);
    g.lineTo(x - r * 0.75, y);
    g.closePath();
    g.fillStyle = "hsl(190, 100%, 65%)";
    g.fill();
    g.lineWidth = 0.3 * U;
    g.strokeStyle = "#fff";
    g.stroke();
  }
}

function drawBubble(p: Player) {
  const r = (p.r + 2.4) * U * (1 + 0.04 * Math.sin(clock * 6 + p.hue));
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.fillStyle = "hsla(195, 100%, 80%, 0.18)";
  g.fill();
  g.lineWidth = 0.5 * U;
  g.strokeStyle = "hsla(195, 100%, 88%, 0.9)";
  g.stroke();
  g.beginPath();
  g.arc(p.x - r * 0.4, p.y - r * 0.4, r * 0.18, 0, Math.PI * 2);
  g.fillStyle = "rgba(255, 255, 255, 0.8)";
  g.fill();
}

/** An arrow at the edge of the screen toward something in the world that is off it. */
function drawPointer(wx: number, wy: number, hue: number) {
  const x = wx - cam.x;
  const y = wy - cam.y;
  const edge = 5 * U;
  if (x > edge && x < VW - edge && y > edge && y < VH - edge) {
    return;
  }
  const px = Math.max(edge, Math.min(VW - edge, x));
  const py = Math.max(edge * 1.2, Math.min(VH - edge, y));
  const angle = Math.atan2(y - py, x - px);
  g.save();
  g.translate(px, py);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(2.4 * U, 0);
  g.lineTo(-1.6 * U, -1.9 * U);
  g.lineTo(-0.6 * U, 0);
  g.lineTo(-1.6 * U, 1.9 * U);
  g.closePath();
  g.fillStyle = `hsla(${hue}, 100%, 68%, ${0.65 + 0.3 * Math.sin(clock * 5)})`;
  g.fill();
  g.restore();
}

/** The dungeon's top line, and the stars a finished level earned. */
function drawDungeonHud() {
  const map = maze;
  if (!map) {
    return;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 ${3.2 * U}px system-ui, sans-serif`;
  g.fillStyle = "rgba(255, 255, 255, 0.85)";
  if (dungeon.level) {
    const hurt = dungeon.kos ? `   knocked out ${dungeon.kos}` : "";
    const hidden = map.treasures.length ? `   ★ ${dungeon.secrets}/${map.treasures.length}` : "";
    const label = `Level ${dungeon.level}   ◆ ${dungeon.gems}/${map.gems.length}${hidden}${hurt}`;
    g.fillText(label, VW / 2, 4.5 * U);
    // The keys found so far.
    [...dungeon.keys].forEach((colour, n) => {
      drawKey(VW / 2 + g.measureText(label).width / 2 + (5 + n * 6) * U, 4.5 * U, 1.3 * U, KEY_HUES[colour]);
    });
  } else {
    g.fillText("Stand on a door to go in", VW / 2, 4.5 * U);
    drawBoard("dungeon");
  }
  if (dungeon.level && dungeon.done <= 0) {
    // A boss in the way, and how much of it is left.
    const bosses = chasers.filter((c) => BADDIES[c.kind].boss);
    if (bosses.length) {
      drawBossBars(bosses, 9 * U);
    } else if (exitSealed()) {
      g.font = `600 ${2.1 * U}px system-ui, sans-serif`;
      g.fillStyle = "hsla(355, 100%, 75%, 0.9)";
      g.fillText("A boss guards the way out", VW / 2, 8.6 * U);
    }
    // Arrows at the edge of the screen: to the last few gems, then to the way out.
    const t = TILE * U;
    const left = map.gems.filter((gem) => !gem.taken);
    if (left.length <= 3) {
      for (const gem of left) {
        drawPointer(gem.x * t, gem.y * t, 190);
      }
    }
    if (!left.length && map.exit) {
      drawPointer(map.exit.x * t, map.exit.y * t, GOLD_HUE);
    }
  }
  const result = dungeon.result;
  if (!result || dungeon.done <= 0) {
    return;
  }
  g.fillStyle = "rgba(0, 0, 0, 0.6)";
  g.fillRect(VW / 2 - 34 * U, VH / 2 - 22 * U, 68 * U, 48 * U);
  g.font = `800 ${5 * U}px system-ui, sans-serif`;
  g.fillStyle = "#fff";
  g.fillText(`Level ${result.level} done!`, VW / 2, VH / 2 - 15 * U);
  for (let n = 0; n < 3; n++) {
    const pop = Math.min(1, Math.max(0, (6 - dungeon.done) * 2 - n * 0.6));
    starPath(VW / 2 + (n - 1) * 13 * U, VH / 2 - 3 * U, 5.5 * U * (n < result.stars ? pop : 1), -Math.PI / 2);
    g.fillStyle = n < result.stars ? `hsl(${GOLD_HUE}, 100%, 62%)` : "rgba(255, 255, 255, 0.15)";
    g.fill();
  }
  const lines = [
    "Found the way out",
    `Gems: ${result.gems} of ${result.total}`,
    result.kos ? `Knocked out ${result.kos} ${result.kos === 1 ? "time" : "times"}` : "Nobody knocked out",
  ];
  const earned = [true, result.gems >= result.total, result.kos === 0];
  if (result.hidden) {
    lines.push(`Secrets: ${result.secrets} of ${result.hidden}`);
    earned.push(result.secrets >= result.hidden);
  }
  g.font = `600 ${2.6 * U}px system-ui, sans-serif`;
  lines.forEach((line, n) => {
    g.fillStyle = earned[n] ? "#fff" : "rgba(255, 255, 255, 0.45)";
    g.fillText(line, VW / 2, VH / 2 + (7 + n * 4.2) * U);
  });
}

// ---------------------------------------------------------------- players

function addPlayer(id: string, kind: PlayerKind, x: number, y: number) {
  const sx = x;
  const sy = y;
  if (kind === "touch") {
    x += cam.x;
    y += cam.y;
  } else if (maze) {
    // In a dungeon a new player joins whoever is in front.
    const at = lead || { x: maze.start.x * TILE * U, y: maze.start.y * TILE * U };
    x = at.x + rand(-3, 3) * U;
    y = at.y + rand(-3, 3) * U;
  }
  const player = {
    id,
    kind,
    x,
    y,
    /** Where a finger is on the screen; its x and y are where that is in the world. */
    sx,
    sy,
    bubble: false,
    bubbleAge: 0,
    away: 0,
    tired: 0,
    tiredFlash: 0,
    steered: false,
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
    fireCool: 0,
    faceX: 1,
    faceY: 0,
    driving: false,
    feed: 0,
    buddies: [],
    level: 0,
    paradeIn: 0,
    vs: 0,
    wins: 0,
    streak: 0,
    pot: 0,
    points: (kind !== "touch" && ledger[id]?.points) || 0,
    perks: { ...(kind !== "touch" ? ledger[id]?.perks : null) },
    shield: kind !== "touch" && ledger[id]?.perks?.shield ? 1 : 0,
    shieldWait: 0,
    banking: 0,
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

function wake(player: Player) {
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
function grow(p: Player, id: string, amount: number, dt: number) {
  if (p.spent || (p.kind === "touch" ? touchTired : p.tired) > 0) {
    // Still resting: the ring round the player flashes to say so.
    p.tiredFlash = amount > 0 ? 0.2 : p.tiredFlash;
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
      fizzle(p);
      return;
    }
  } else {
    p.charge = Math.min(MAX_CHARGE, p.charge + amount);
  }
  audio.sfx.charge(id, p.charge);
}

/** A charge let go too soon: a puff, and nothing more. */
function fizzle(p: Player) {
  audio.sfx.fizzle();
  for (let i = 0; i < 10; i++) {
    spark(p.x, p.y, p.hue, 12, rand(0.3, 0.6), rand(0.4, 0.8));
  }
}

function letGo(p: Player) {
  p.spent = false;
  p.fullFor = 0;
}

function faceBurst(player: Player, index: number) {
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

/** C, Space and the triggers charge the same blast. A short keyboard tap also pops. */
function releaseCharge(p: Player) {
  if (!p.spent && !p.charge) return;
  letGo(p);
  audio.sfx.chargeEnd(p.id);
  if (p.charge >= MIN_CHARGE) {
    burst(p.x, p.y, p.hue, 1 + p.charge * 2.5, p);
    audio.sfx.big(p.charge);
    if (p.weapon && p.charge >= FULL_CHARGE) nova(p);
    rumble(p, 1, 0.6, 150 + p.charge * 250);
    p.boing = 1;
  } else if (p.charge > 0.15) {
    fizzle(p);
  } else if (p.kind === "keys" && p.charge > 0) {
    faceBurst(p, Math.floor(Math.random() * BUTTONS.length));
  }
  p.charge = 0;
}

function pollGamepads(dt: number) {
  let pads;
  try {
    pads = navigator.getGamepads?.() ?? [];
  } catch {
    // A browser policy can disable gamepads without hiding the API.
    return;
  }
  const seen = new Set();
  for (const pad of pads) {
    if (!pad || !pad.connected) {
      continue;
    }
    const id = `pad${pad.index}`;
    seen.add(id);
    if (admin.open && admin.owner !== id) continue;
    const down = pad.buttons.map((button) => button.pressed);
    const axis = (i: number) => (Math.abs(pad.axes[i] || 0) > 0.2 ? pad.axes[i] : 0);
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
      rumble(player, 0.6, 0.6, 200);
    }
    player.pad = pad;
    const pressed = (i: number) => down[i] && !player.prev[i];
    if (any) {
      wake(player);
    }

    // The grown-up combo: both bumpers and both stick clicks, held.
    const openingMenu = down[4] && down[5] && down[10] && down[11];
    if (openingMenu) {
      if (!player.comboLatch) {
        player.combo += dt;
        if (player.combo >= COMBO_SECONDS) {
          player.combo = 0;
          player.comboLatch = true;
          toggleSettings(id);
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
    if (!openingMenu) {
      if (pressed(4)) startDash(player);
      if (pressed(5)) shoot(player);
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
    } else {
      releaseCharge(player);
    }
    // Menu takes a waiting update, with the game kept as it stands.
    if (pressed(9) && updateWaiting()) {
      applyUpdate();
      return;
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

const keysDown = new Set<string>();
const fireKeys = new Set(["z", "f", "enter"]);
const dashKeys = new Set(["x", "shift"]);
const chargeKeys = ["c", " "];

function pollKeyboard(dt: number) {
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
  if (chargeKeys.some(key => keysDown.has(key))) {
    wake(player);
    grow(player, "keys", dt, dt);
  } else {
    releaseCharge(player);
  }
  steer(player);
}

function steer(player: Player) {
  if (stickPointer !== null) {
    player.moveX = stickX;
    player.moveY = stickY;
    wake(player);
    return;
  }
  player.moveX = (keysDown.has("arrowright") ? 1 : 0) - (keysDown.has("arrowleft") ? 1 : 0);
  player.moveY = (keysDown.has("arrowdown") ? 1 : 0) - (keysDown.has("arrowup") ? 1 : 0);
  if (player.moveX && player.moveY) {
    player.moveX *= 0.7071;
    player.moveY *= 0.7071;
  }
}

function updatePlayers(dt: number) {
  const top = 62 * U;
  for (const [id, p] of players) {
    if (p.kind === "touch") {
      p.x = p.sx + cam.x;
      p.y = p.sy + cam.y;
      spark(p.x, p.y, p.hue + rand(-20, 20), 14, rand(0.3, 0.7), rand(0.5, 1.1));
      // A finger held still charges up, as a squeezed trigger does. A charge
      // already built rides along if the finger then moves.
      if (Math.hypot(p.sx - p.goalX, p.sy - p.goalY) > HOLD_SLOP * U) {
        p.goalX = p.sx;
        p.goalY = p.sy;
        p.steerIdle = 0;
      }
      p.steerIdle += dt;
      const inCorner = p.sy < VH * 0.2 && (p.sx < VW * 0.15 || p.sx > VW * 0.85);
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
    if (p.bubble) {
      floatBubble(p, dt);
      continue;
    }
    let moveX = p.moveX;
    let moveY = p.moveY;
    p.steerIdle = moveX || moveY ? 0 : p.steerIdle + dt;
    p.steered ||= Boolean(moveX || moveY);
    p.tiredFlash = Math.max(0, p.tiredFlash - dt);
    // A player who has steered isn't taken over for standing still a moment,
    // in the games where standing still is part of playing.
    const patient = p.steered && ["quest", "dungeon", "versus"].includes(settings.play);
    const driving = admin.open && admin.owner === id;
    p.driving = driving;
    p.auto = settings.roam === "on" && p.steerIdle > (patient ? 20 : AUTO_AFTER) && !p.asleep && !driving;
    if (p.auto) {
      [moveX, moveY] = roam(p, dt);
    }
    p.cool = Math.max(0, p.cool - dt);
    p.fireCool = Math.max(0, p.fireCool - dt);
    p.tired = Math.max(0, p.tired - dt);
    if (p.perks.shield && p.shield <= 0) {
      p.shieldWait -= dt;
      if (p.shieldWait <= 0) {
        p.shield = 1;
      }
    }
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
        // In a dungeon it comes round in a bubble, if someone is playing who can pop it.
        const others = [...players.values()].some((q) => q !== p && q.kind !== "touch" && !q.bubble && !q.auto && !q.asleep);
        if (maze && others) {
          bubbleUp(p);
        }
      }
    }
    if (p.charge > 0) {
      moveX *= CHARGE_PACE;
      moveY *= CHARGE_PACE;
    }
    const patch = maze ? hazardUnder(p) : null;
    // Ice gives no grip, and vines hold a player back.
    const grip = patch?.kind === "ice" ? 0.9 : p.auto ? 3 : 9;
    const limit = patch?.kind === "vine" ? top * 0.4 : top;
    const ease = 1 - Math.exp(-dt * grip);
    p.vx += (moveX * limit - p.vx) * ease;
    p.vy += (moveY * limit - p.vy) * ease;
    if (p.dash > 0) {
      p.dash -= dt;
      p.vx = p.dashX * DASH_SPEED * U;
      p.vy = p.dashY * DASH_SPEED * U;
      spark(p.x, p.y, p.hue + rand(-20, 20), 12, rand(0.3, 0.6), rand(0.8, 1.6));
      spark(p.x, p.y, p.hue + rand(-20, 20), 12, rand(0.3, 0.6), rand(0.8, 1.6));
    }
    if (patch) {
      standOn(p, patch, dt);
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const edge = p.r * U;
    p.x = Math.max(edge, Math.min(W - edge, p.x));
    p.y = Math.max(edge, Math.min(H - edge, p.y));
    pushOut(p, edge);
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
        if ((settings.pvp === "on" || settings.play === "versus") && (a.strike > 0 || b.strike > 0)) {
          if (a.strike > 0 && b.strike > 0) {
            for (const [p, side] of [[a, -1], [b, 1]] as const) {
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
function roam(p: Player, dt: number) {
  if (maze && (!lead || lead === p)) {
    // Nobody to follow: among walls, it waits where it is.
    return [0, 0];
  }
  if (maze) {
    // In a dungeon it tags along behind whoever is in front.
    const way = via(p, lead || p);
    const dx = way.x - p.x;
    const dy = way.y - p.y;
    const distance = Math.hypot(dx, dy) || 1;
    if (way === lead && distance < 14 * U) {
      return [0, 0];
    }
    return [(dx / distance) * 0.75, (dy / distance) * 0.75];
  }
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
function updateCornerHold(dt: number) {
  let left = false;
  let right = false;
  for (const p of players.values()) {
    if (p.kind === "touch" && p.sy < VH * 0.2) {
      left ||= p.sx < VW * 0.15;
      right ||= p.sx > VW * 0.85;
    }
  }
  if (left && right) {
    if (!cornerLatch) {
      cornerHold += dt;
      if (cornerHold >= 1.5) {
        cornerLatch = true;
        cornerHold = 0;
        toggleSettings(null);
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

function drawAmbient(dt: number) {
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
    } else if (kind === "sheen") {
      // Slow rainbow glints, as on a film of oil.
      a.x += Math.cos(clock * 0.2 * a.drift + a.phase) * dt * 0.012;
      a.y += Math.sin(clock * 0.25 * a.drift + a.phase * 2) * dt * 0.012;
      alpha = 0.1 + 0.25 * Math.sin(clock * 0.9 * a.drift + a.phase) ** 2;
      hue = (clock * 30 + a.phase * 60) % 360;
    } else if (kind === "snow") {
      // Snow comes down slowly, drifting from side to side.
      a.y += dt * 0.045 * a.drift;
      a.x += Math.sin(clock * 0.8 + a.phase) * dt * 0.015;
      if (a.y > 1.05) a.y = -0.05;
      alpha = 0.35 + 0.3 * a.drift;
      hue = 200;
    } else if (kind === "embers") {
      // Sparks off the lava: up they go, swaying and flickering, and fade near the top.
      a.y -= dt * 0.07 * a.drift;
      a.x += Math.sin(clock * 1.7 + a.phase) * dt * 0.02;
      if (a.y < -0.05) a.y = 1.05;
      alpha = Math.min(1, a.y * 1.4) * (0.35 + 0.45 * Math.sin(clock * 6 * a.drift + a.phase) ** 2);
      hue = 15 + a.phase * 5;
    } else {
      a.x += Math.cos(clock * 0.3 * a.drift + a.phase) * dt * 0.02;
      a.y += Math.sin(clock * 0.4 * a.drift + a.phase * 2) * dt * 0.02;
      alpha = 0.15 + 0.45 * Math.sin(clock * 1.5 * a.drift + a.phase) ** 2;
      hue = 65;
    }
    g.fillStyle = `hsla(${hue}, ${kind === "embers" ? "100%, 62%" : kind === "snow" ? "60%, 95%" : kind === "sheen" ? "100%, 65%" : "80%, 80%"}, ${alpha})`;
    g.beginPath();
    g.arc(a.x * VW, a.y * VH, a.size * U * (kind === "bubbles" ? 2.2 : kind === "sheen" ? 3.5 : 1), 0, Math.PI * 2);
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

function drawTarget(t: Target) {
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
  } else if (kind === "blob") {
    // A drop of oil: black and wobbling, with a rainbow running round its edge.
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const reach = r * (1 + 0.09 * Math.sin(angle * 3 + clock * 3 + t.phase) + 0.05 * Math.sin(angle * 5 - clock * 2));
      g.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    g.closePath();
    g.fillStyle = "hsl(260, 30%, 7%)";
    g.fill();
    g.lineWidth = 0.6 * U;
    g.strokeStyle = color(t.hue + Math.sin(clock * 1.5 + t.phase) * 60, 0.95, 5);
    g.stroke();
    g.beginPath();
    g.ellipse(-r * 0.32, -r * 0.38, r * 0.3, r * 0.14, -0.6, 0, Math.PI * 2);
    g.fillStyle = color(t.hue + 120, 0.75, 15);
    g.fill();
  } else if (kind === "crystal") {
    // A snowflake: six arms, each with a pair of barbs, round a little hexagon.
    g.rotate(clock * 0.25 + t.phase);
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      const x = Math.cos(angle);
      const y = Math.sin(angle);
      g.moveTo(0, 0);
      g.lineTo(x * r * 1.15, y * r * 1.15);
      for (const side of [-1, 1]) {
        const barb = angle + side * 0.75;
        g.moveTo(x * r * 0.62, y * r * 0.62);
        g.lineTo(x * r * 0.62 + Math.cos(barb) * r * 0.38, y * r * 0.62 + Math.sin(barb) * r * 0.38);
      }
    }
    g.lineCap = "round";
    if (style().outline) {
      g.lineWidth = r * 0.42;
      g.strokeStyle = "rgba(255, 255, 255, 0.9)";
      g.stroke();
    }
    g.lineWidth = r * 0.24;
    g.strokeStyle = color(t.hue, 1, 8);
    g.stroke();
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      g.lineTo(Math.cos((i * Math.PI) / 3 + Math.PI / 6) * r * 0.34, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * r * 0.34);
    }
    g.closePath();
    g.fillStyle = "rgba(255, 255, 255, 0.9)";
    g.fill();
  } else if (kind === "flame") {
    // A flame that leans and licks, with a paler heart.
    const lean = Math.sin(clock * 7 + t.phase) * r * 0.18;
    for (const [size, lighter] of [[1, 0], [0.55, 22]]) {
      const k = r * size;
      // The heart sits low in the flame.
      const y = size === 1 ? 0 : r * 0.3;
      g.beginPath();
      g.moveTo(lean * size, y - k * 1.35);
      g.bezierCurveTo(k * 0.25, y - k * 0.6, k * 1.05, y - k * 0.15, k * 0.8, y + k * 0.45);
      g.bezierCurveTo(k * 0.6, y + k * 1.05, -k * 0.6, y + k * 1.05, -k * 0.8, y + k * 0.45);
      g.bezierCurveTo(-k * 1.05, y - k * 0.15, -k * 0.25, y - k * 0.6, lean * size, y - k * 1.35);
      g.closePath();
      g.fillStyle = color(t.hue, 1, lighter);
      g.fill();
      if (size === 1) {
        outline();
      }
    }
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

function drawPlayer(p: Player) {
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

function spikes(x: number, y: number, outer: number, inner: number, points: number, turn: number) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const reach = i % 2 ? inner : outer;
    const angle = turn + (i * Math.PI) / points;
    g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  g.closePath();
}

function drawBaddies() {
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
    const kind = BADDIES[c.kind];
    const guard = guardOf(c);
    const r = c.r * U * Math.min(1, c.age);
    const edge = `hsl(${kind.hue}, 100%, 62%)`;
    const body = `hsl(${kind.hue - 35}, 60%, 18%)`;
    // What a thief has taken trails behind it.
    c.loot.forEach((b, n) => {
      const back = r + (n + 0.7) * 3.6 * U;
      g.beginPath();
      g.arc(c.x - Math.cos(c.heading) * back, c.y - Math.sin(c.heading) * back, 1.9 * U, 0, Math.PI * 2);
      g.fillStyle = color(b.hue, 0.85);
      g.fill();
    });
    // A dragon's tail, drawn from the tip so each piece overlaps the one behind.
    g.globalAlpha = c.age < 1 ? 0.5 : 1;
    for (let n = c.tail.length - 1; n >= 0; n--) {
      const piece = c.tail[n];
      const tip = n === c.tail.length - 1;
      const size = WORM_R * U * Math.min(1, c.age) * (tip ? 1.12 : 1);
      spikes(piece.x, piece.y, size * 1.22, size * 0.92, 9, clock * 0.8 + n);
      g.fillStyle = body;
      g.fill();
      g.lineWidth = 0.45 * U;
      g.strokeStyle = edge;
      g.stroke();
      if (tip) {
        // The bright spot is where to strike.
        g.beginPath();
        g.arc(piece.x, piece.y, size * (0.5 + 0.12 * Math.sin(clock * 8)), 0, Math.PI * 2);
        g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
        g.fill();
      }
    }
    g.save();
    g.translate(c.x, c.y);
    g.rotate(c.heading + (c.stun > 0 ? Math.sin(clock * 25) * 0.25 : 0));
    g.globalAlpha = c.age < 1 ? 0.5 : c.flinch > 0 && Math.sin(clock * 40) > 0 ? 0.35 : c.stun > 0 ? 0.7 : 1;
    if (style().additive) {
      g.beginPath();
      g.arc(0, 0, r * 1.9, 0, Math.PI * 2);
      g.fillStyle = `hsla(${kind.hue}, 100%, 55%, 0.14)`;
      g.fill();
    }
    spikes(0, 0, r * 1.2, r * 0.9, kind.boss ? 17 : 11, clock * 0.6);
    g.fillStyle = body;
    g.fill();
    g.lineWidth = 0.5 * U;
    g.strokeStyle = edge;
    g.stroke();
    if (c.kind === "splitter") {
      // The seam it will come apart along.
      g.beginPath();
      g.moveTo(-r * 0.85, 0);
      g.lineTo(r * 0.1, 0);
      g.lineWidth = 0.4 * U;
      g.stroke();
    }
    if (c.kind === "shooter") {
      // Its barrel, which glows just before it fires.
      g.fillStyle = edge;
      g.fillRect(r * 0.85, -r * 0.2, r * 0.65, r * 0.4);
      if (c.fire < 0.6 && c.stun <= 0) {
        g.beginPath();
        g.arc(r * 1.5, 0, r * (0.5 - c.fire * 0.5), 0, Math.PI * 2);
        g.fillStyle = "hsla(45, 100%, 75%, 0.9)";
        g.fill();
      }
    }
    if (c.kind === "thief") {
      // A robber's mask behind the eyes.
      g.fillStyle = "rgba(0, 0, 0, 0.6)";
      g.fillRect(r * 0.12, -r * 0.72, r * 0.6, r * 1.44);
    }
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
      g.strokeStyle = body;
      g.stroke();
    }
    // The shield shows where a dash will bounce off; the bright spot, where to strike.
    if (guard === "spin" && c.age >= 1) {
      for (const turn of [0, Math.PI]) {
        const from = c.whirl - c.heading + Math.PI / 2 + SPIN_GAP / 2 + turn;
        g.beginPath();
        g.arc(0, 0, r * 1.5, from, from + Math.PI - SPIN_GAP);
        g.lineWidth = 1.1 * U;
        g.lineCap = "round";
        g.strokeStyle = "hsla(185, 100%, 70%, 0.9)";
        g.stroke();
      }
    } else if (guard !== "none" && c.age >= 1) {
      const half = guard === "all" ? Math.PI : guard === "front" ? Math.PI / 3 : (Math.PI * 2) / 3;
      g.beginPath();
      g.arc(0, 0, r * 1.5, -half, half);
      g.lineWidth = (guard === "all" ? 1.2 : 0.8) * U;
      g.lineCap = "round";
      g.strokeStyle = guard === "all" ? "hsla(205, 45%, 82%, 0.95)" : "hsla(185, 100%, 70%, 0.9)";
      g.stroke();
      if (guard === "back") {
        g.beginPath();
        g.arc(-r * 1.1, 0, r * (0.28 + 0.08 * Math.sin(clock * 8)), 0, Math.PI * 2);
        g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
        g.fill();
      }
    }
    g.restore();
    if (kind.boss) {
      // How many more hits it takes, and a ring that closes in before its next trick.
      g.globalAlpha = 1;
      for (let n = 0; n < (c.tail.length || c.down > 0 ? 0 : c.maxHp); n++) {
        g.beginPath();
        g.arc(c.x + (n - (c.maxHp - 1) / 2) * 2.6 * U, c.y - r * 1.75, 0.9 * U, 0, Math.PI * 2);
        g.fillStyle = n < c.hp ? "hsl(355, 100%, 62%)" : "rgba(255, 255, 255, 0.25)";
        g.fill();
      }
      if (c.down > 0) {
        // How long a downed twin will lie there.
        g.beginPath();
        g.arc(c.x, c.y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + (c.down / TWIN_TIME) * Math.PI * 2);
        g.lineWidth = 0.8 * U;
        g.strokeStyle = "#fff";
        g.stroke();
      }
      if (c.fire < 1 && c.stun <= 0 && c.kind !== "spinner" && c.kind !== "twin") {
        g.beginPath();
        g.arc(c.x, c.y, r * (1.6 + c.fire), 0, Math.PI * 2);
        g.lineWidth = 0.4 * U;
        g.strokeStyle = "hsla(45, 100%, 75%, 0.8)";
        g.stroke();
      }
    }
  }
  g.globalAlpha = 1;
  for (const b of bolts) {
    g.beginPath();
    g.arc(b.x, b.y, BOLT_R * U, 0, Math.PI * 2);
    g.fillStyle = "hsl(20, 100%, 58%)";
    g.fill();
    g.beginPath();
    g.arc(b.x, b.y, BOLT_R * 0.45 * U, 0, Math.PI * 2);
    g.fillStyle = "#fff";
    g.fill();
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
function weaponIcon(kind: OrbKind, x: number, y: number, size: number) {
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

function starPath(x: number, y: number, r: number, turn: number) {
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
function drawEarned(p: Player) {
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
    const held = kindsOf(p.mods).flatMap((kind) => Array<OrbKind>(p.mods[kind] ?? 0).fill(kind));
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
  if (p.shield > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.5, 0, Math.PI * 2);
    g.lineWidth = 0.35 * U;
    g.strokeStyle = "hsla(185, 100%, 72%, 0.75)";
    g.stroke();
  }
  if (p.tired > 0) {
    // Resting after a big blast: it can't charge until this runs down.
    g.beginPath();
    g.arc(p.x, p.y, r * 1.36, -Math.PI / 2, -Math.PI / 2 + (p.tired / BLAST_REST) * Math.PI * 2);
    g.lineWidth = (p.tiredFlash > 0 ? 0.9 : 0.45) * U;
    g.strokeStyle = p.tiredFlash > 0 ? "rgba(255, 255, 255, 0.95)" : color(p.hue, 0.55, 10);
    g.stroke();
  }
  if (p.ko > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.22, -Math.PI / 2, -Math.PI / 2 + (p.ko / difficulty().ko) * Math.PI * 2);
    g.lineWidth = 0.6 * U;
    g.strokeStyle = "hsla(355, 100%, 65%, 0.8)";
    g.stroke();
  }
  // Points made safe, in gold, and under them what is still being carried.
  if (scoring() && (p.points || p.pot)) {
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 ${2.4 * U}px system-ui, sans-serif`;
    g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
    g.fillText(String(p.points), p.x, p.y + r * 2.2);
    if (p.pot) {
      const m = mult(p);
      g.font = `700 ${2 * U}px system-ui, sans-serif`;
      g.fillStyle = "rgba(255, 255, 255, 0.85)";
      g.fillText(`+${p.pot}${m > 1 ? ` ×${m}` : ""}`, p.x, p.y + r * 2.2 + 2.7 * U);
    }
  }
  if (p.banking > 0) {
    g.beginPath();
    g.arc(p.x, p.y, r * 1.4, -Math.PI / 2, -Math.PI / 2 + (p.banking / BANK_HOLD) * Math.PI * 2);
    g.lineWidth = 0.6 * U;
    g.strokeStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
    g.stroke();
  }
  if (settings.play === "versus") {
    // The round's score, big, and under it the rounds won so far.
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 ${4.2 * U}px system-ui, sans-serif`;
    g.fillStyle = color(p.hue, 1, 14);
    g.fillText(String(p.vs), p.x, p.y - r * 3.1);
    if (p.wins) {
      g.font = `700 ${2.2 * U}px system-ui, sans-serif`;
      g.fillStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
      g.fillText("★".repeat(Math.min(p.wins, 8)), p.x, p.y - r * 3.1 - 3.6 * U);
    }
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

function updateVersus(dt: number) {
  if (settings.play !== "versus") {
    return;
  }
  const bodies = [...players.values()].filter((p) => p.kind !== "touch" && !p.asleep);
  if (versus.rest > 0) {
    versus.rest -= dt;
    return;
  }
  if (!versus.running) {
    if (bodies.length >= 2) {
      versus.running = true;
      versus.winner = null;
      versus.tie = false;
      versus.time = VERSUS_TIME;
      for (const p of bodies) {
        p.vs = 0;
      }
      audio.say("Go!", { urgent: true });
      audio.sfx.join();
    }
    return;
  }
  versus.time -= dt;
  if (versus.time > 0 && bodies.length >= 2) {
    return;
  }
  // Time: the most points wins the round.
  versus.running = false;
  versus.rest = 6;
  const best = Math.max(...bodies.map((p) => p.vs));
  const top = bodies.filter((p) => p.vs === best);
  versus.tie = top.length !== 1;
  versus.winner = versus.tie ? null : top[0];
  audio.sfx.fanfare();
  audio.say(versus.tie ? "A tie!" : "Winner!", { urgent: true });
  if (versus.winner) {
    versus.winner.wins += 1;
    versus.winner.boing = 1;
    rumble(versus.winner, 1, 1, 600);
  }
}

/** The versus round's clock, or who won it. */
function drawVersus() {
  if (settings.play !== "versus") {
    return;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  let label = "Waiting for a second player";
  let fill = "rgba(255, 255, 255, 0.6)";
  let size = 3;
  if (versus.rest > 0) {
    label = versus.tie ? "A tie!" : "Winner!";
    fill = versus.winner ? color(versus.winner.hue, 1, 14) : "#fff";
    size = 7;
  } else if (versus.running) {
    const left = Math.ceil(versus.time);
    label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    fill = left <= 10 ? `hsla(355, 100%, 68%, ${0.6 + 0.4 * Math.sin(clock * 10)})` : "rgba(255, 255, 255, 0.9)";
    size = 5;
  }
  g.font = `800 ${size * U}px system-ui, sans-serif`;
  g.fillStyle = fill;
  g.fillText(label, VW / 2, (size > 5 ? 12 : 5.5) * U);
  if (versus.winner && versus.rest > 0) {
    // A ring round whoever won.
    g.beginPath();
    g.arc(versus.winner.x, versus.winner.y, versus.winner.r * 2.4 * U * (1 + 0.08 * Math.sin(clock * 8)), 0, Math.PI * 2);
    g.lineWidth = 0.7 * U;
    g.strokeStyle = `hsl(${GOLD_HUE}, 100%, 65%)`;
    g.stroke();
  }
}

/** The bank: a gold ring to stand in, and how long it stays open. */
function drawBank() {
  if (!bank) {
    return;
  }
  const left = 1 - bank.age / BANK_LIFE;
  if (left < 0.3 && Math.sin(clock * 18) > 0.3) {
    return;
  }
  const r = BANK_R * U * (1 + 0.04 * Math.sin(clock * 5)) * Math.min(1, bank.age * 3);
  g.beginPath();
  g.arc(bank.x, bank.y, r, 0, Math.PI * 2);
  g.fillStyle = `hsla(${GOLD_HUE}, 100%, 60%, 0.12)`;
  g.fill();
  g.setLineDash([2 * U, 1.4 * U]);
  g.lineDashOffset = -clock * 6 * U;
  g.lineWidth = 0.6 * U;
  g.strokeStyle = `hsla(${GOLD_HUE}, 100%, 65%, 0.9)`;
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.arc(bank.x, bank.y, r * 1.15, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2);
  g.lineWidth = 0.35 * U;
  g.strokeStyle = "rgba(255, 255, 255, 0.5)";
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 ${3 * U}px system-ui, sans-serif`;
  g.fillStyle = `hsla(${GOLD_HUE}, 100%, 70%, 0.8)`;
  g.fillText("BANK", bank.x, bank.y);
}

/** The quest's wave, its hearts, and the best wave this device has seen. */
/**
 * The best teams, half way down the right of the screen, clear of the map room's doors: at the start and end of a
 * quest, and in the dungeon's map room. This device's own team is in gold.
 */
function drawBoard(kind: BoardKind) {
  void board.refresh();
  const rows = board.top(kind).slice(0, 5);
  if (!rows.length) {
    return;
  }
  const x = VW - 33 * U;
  const step = 3.1 * U;
  let y = VH / 2 - (rows.length + 1.2) * step * 0.5;
  g.save();
  g.fillStyle = "rgba(0, 0, 0, 0.45)";
  g.fillRect(x - 1.5 * U, y - 2.2 * U, 33 * U, (rows.length + 2.2) * step + 2.6 * U);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.font = `800 ${2.4 * U}px system-ui, sans-serif`;
  g.fillStyle = "rgba(255, 255, 255, 0.7)";
  g.fillText(kind === "quest" ? "Top teams: best wave" : "Top teams: most stars", x, y);
  g.font = `600 ${2.1 * U}px system-ui, sans-serif`;
  rows.forEach((row, n) => {
    y += step;
    g.fillStyle = row.me ? `hsla(${GOLD_HUE}, 100%, 65%, 0.95)` : "rgba(255, 255, 255, 0.6)";
    g.fillText(`${n + 1}. ${row.name}`, x, y);
    g.fillText(kind === "quest" ? `wave ${row.score}` : `★ ${row.score}`, x + 21 * U, y);
  });
  y += step * 1.2;
  g.font = `600 ${1.8 * U}px system-ui, sans-serif`;
  g.fillStyle = `hsla(${GOLD_HUE}, 100%, 65%, 0.8)`;
  g.fillText(`You are the ${board.teamName()}`, x, y);
  g.restore();
}

function drawQuest() {
  if (settings.play !== "quest") {
    return;
  }
  if (quest.over > 0 || !quest.wave) {
    drawBoard("quest");
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `800 ${3.4 * U}px system-ui, sans-serif`;
  g.fillStyle = "rgba(255, 255, 255, 0.85)";
  const bosses = chasers.filter((c) => BADDIES[c.kind].boss);
  const next = quest.wave + 1;
  const bossName = (kind: BaddieKind) => (BOSS_NAMES[kind] || "Boss").replace("!", "");
  const nextBoss = next % 5 === 0 ? bossName(BOSSES[(next / 5 - 1) % BOSSES.length] || "boss") : null;
  let label = "Get ready";
  const notes: string[] = [];
  if (quest.over > 0) {
    label = `You reached wave ${quest.wave}`;
  } else if (quest.fighting) {
    label = bosses.length ? `Wave ${quest.wave}: ${bossName(bosses[0].kind)}` : `Wave ${quest.wave}`;
    notes.push(`${quest.queue.length + chasers.length} left`);
  } else if (quest.wave) {
    label = `Wave ${quest.wave} clear!`;
    notes.push(`${nextBoss || `Wave ${next}`} in ${Math.max(1, Math.ceil(quest.rest))}`);
  }
  if (!nextBoss && quest.over <= 0) {
    notes.push(`boss at wave ${Math.ceil(next / 5) * 5}`);
  }
  if (quest.best) {
    notes.push(`best: wave ${quest.best}`);
  }
  g.fillText(label, VW / 2, 4.5 * U);
  let row = 12.6 * U;
  if (quest.fighting && quest.over <= 0) {
    if (bosses.length) {
      drawBossBars(bosses, row);
      row += 3.4 * U;
    }
    // One dot for every baddie in the wave: beaten ones grey, those in play
    // filled in, and those still to come as rings.
    const dots: ({ kind: BaddieKind; here: boolean } | null)[] = [
      ...Array(Math.min(quest.gone, 30)).fill(null),
      ...chasers.filter((c) => !BADDIES[c.kind].boss).map((c) => ({ kind: c.kind, here: true })),
      ...quest.queue.filter((kind) => !BADDIES[kind].boss).map((kind) => ({ kind, here: false })),
    ].slice(-34);
    dots.forEach((dot, n) => {
      const x = VW / 2 + (n - (dots.length - 1) / 2) * 2.7 * U;
      g.beginPath();
      g.arc(x, row, (dot && dot.kind === "mini" ? 0.6 : 0.95) * U, 0, Math.PI * 2);
      if (!dot) {
        g.fillStyle = "rgba(255, 255, 255, 0.22)";
        g.fill();
      } else if (dot.here) {
        g.fillStyle = `hsl(${BADDIES[dot.kind].hue}, 100%, 62%)`;
        g.fill();
      } else {
        g.lineWidth = 0.35 * U;
        g.strokeStyle = `hsl(${BADDIES[dot.kind].hue}, 100%, 62%)`;
        g.stroke();
      }
    });
    if (dots.length) {
      row += 3.2 * U;
    }
  }
  g.font = `600 ${2.1 * U}px system-ui, sans-serif`;
  g.fillStyle = "rgba(255, 255, 255, 0.55)";
  g.fillText(notes.join("  ·  "), VW / 2, row);
  const slots = Math.max(QUEST_HEARTS, quest.hearts);
  g.font = `${3.2 * U}px system-ui, sans-serif`;
  for (let i = 0; i < slots; i++) {
    g.fillStyle = i < quest.hearts ? "hsl(355, 100%, 62%)" : "rgba(255, 255, 255, 0.2)";
    g.fillText("♥", VW / 2 + (i - (slots - 1) / 2) * 3.8 * U, 8.6 * U);
  }
}

/** How much of a boss is left, from 1 down to 0. */
function bossHealth(c: Baddie) {
  if (c.down > 0) {
    return 0;
  }
  return (c.hp + c.tail.length) / (c.maxHp + c.maxTail);
}

/** A bar for each boss in play, side by side, centred at this height. */
function drawBossBars(bosses: Baddie[], y: number) {
  const width = Math.min(40, 70 / bosses.length) * U;
  const gap = 3 * U;
  bosses.forEach((c, n) => {
    const x = VW / 2 + (n - (bosses.length - 1) / 2) * (width + gap) - width / 2;
    g.fillStyle = "rgba(255, 255, 255, 0.16)";
    g.fillRect(x, y - 0.8 * U, width, 1.6 * U);
    g.fillStyle = c.down > 0 ? "rgba(255, 255, 255, 0.6)" : `hsl(${BADDIES[c.kind].hue}, 100%, 60%)`;
    g.fillRect(x, y - 0.8 * U, width * (c.down > 0 ? c.down / TWIN_TIME : bossHealth(c)), 1.6 * U);
  });
}

function drawJar() {
  if (settings.play !== "count") {
    return;
  }
  const r = 1.8 * U;
  const gap = r * 2.8;
  const left = VW / 2 - (gap * 9) / 2;
  const y = VH - 5 * U;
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
  menu.hidden = players.size > 0 || admin.open;
  controls.hidden = settings.controls === "off" || admin.open;
  if (players.size === 0) {
    g.font = `600 ${4 * U}px system-ui, sans-serif`;
    g.fillStyle = `rgba(255, 255, 255, ${0.85 + 0.12 * Math.sin(clock * 2)})`;
    g.fillText("Press any button, tap, or press a key", VW / 2, VH / 2);
    if (canInstallOnIos) {
      // On an iPhone or iPad, from the home screen the game fills the screen and plays with no network.
      g.font = `500 ${2.2 * U}px system-ui, sans-serif`;
      g.fillStyle = "rgba(255, 255, 255, 0.45)";
      g.fillText("To install: tap Share, then Add to Home Screen", VW / 2, VH / 2 + 7 * U);
    }
    // The version, out of the way, for checking which one a screen is running.
    g.font = `500 ${1.8 * U}px system-ui, sans-serif`;
    g.fillStyle = "rgba(255, 255, 255, 0.35)";
    g.textAlign = "right";
    g.fillText(`v${VERSION}`, VW - 2 * U, VH - 2.5 * U);
    g.textAlign = "center";
  }
  const wantsSound = settings.sfx !== "off" || settings.music !== "off";
  if (wantsSound && audio.locked()) {
    g.font = `500 ${2.6 * U}px system-ui, sans-serif`;
    g.fillStyle = "rgba(255, 255, 255, 0.4)";
    g.fillText("Tap the screen once to turn sound on", VW / 2, (maze || settings.play === "quest" ? 15 : 5) * U);
  }
  updateBox = null;
  if (updateWaiting()) {
    // A new version is waiting for a quiet moment: say so, and how to have it now.
    const text = "New version ready";
    const more = "tap here, or press Menu on a gamepad";
    g.font = `700 ${2.2 * U}px system-ui, sans-serif`;
    const wide = Math.max(g.measureText(text).width, g.measureText(more).width * 0.75) + 7 * U;
    const x = VW - wide - 2 * U;
    const y = controls.hidden ? VH - 9 * U : VH * 0.25;
    updateBox = { x, y, w: wide, h: 7 * U };
    g.fillStyle = "rgba(0, 0, 0, 0.6)";
    g.beginPath();
    g.roundRect(x, y, wide, 7 * U, 2 * U);
    g.fill();
    // A dot that pulses, so the eye finds it.
    g.beginPath();
    g.arc(x + 2.6 * U, y + 3.5 * U, (0.9 + 0.25 * Math.sin(clock * 4)) * U, 0, Math.PI * 2);
    g.fillStyle = `hsl(${GOLD_HUE}, 100%, 62%)`;
    g.fill();
    g.textAlign = "left";
    g.fillStyle = "rgba(255, 255, 255, 0.92)";
    g.fillText(text, x + 5 * U, y + 2.5 * U);
    g.font = `500 ${1.65 * U}px system-ui, sans-serif`;
    g.fillStyle = "rgba(255, 255, 255, 0.6)";
    g.fillText(more, x + 5 * U, y + 5 * U);
    g.textAlign = "center";
  }
  if (cornerHold > 0) {
    for (const x of [0, VW]) {
      g.beginPath();
      g.arc(x, 0, 16 * U * (cornerHold / 1.5), 0, Math.PI * 2);
      g.fillStyle = "rgba(255, 255, 255, 0.18)";
      g.fill();
    }
  }
}

// ---------------------------------------------------------------- loop

let last = 0;

/** Where the "new version" notice is on the screen while it shows, for a tap to find. */
let updateBox: { x: number; y: number; w: number; h: number } | null = null;

/** How long a new version waits for a quiet moment before a pause between rounds will do. */
const UPDATE_PATIENCE = 600;

/**
 * Whether reloading to a new version now would spoil nobody's game: with
 * nobody playing or everyone asleep, or as a quest ends. One that has waited
 * a long while also takes a breather between versus rounds, or the map room.
 */
function goodTimeToUpdate() {
  const awake = [...players.values()].some((p) => !p.asleep);
  if (!awake || (settings.play === "quest" && quest.over > 0)) {
    return true;
  }
  return waitedFor() > UPDATE_PATIENCE && ((settings.play === "versus" && versus.rest > 0) || inHub());
}

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  pollGamepads(dt);
  updateCornerHold(dt);
  if (!admin.open) advance(dt);
  draw(admin.open ? 0 : dt);
  requestAnimationFrame(frame);
}

function advance(dt: number) {
  clock += dt;
  pollKeyboard(dt);
  updateDungeon(dt);
  // Among walls, things move in short steps, so that nothing fast gets through one.
  const steps = maze ? Math.max(1, Math.ceil(dt / 0.017)) : 1;
  for (let step = 0; step < steps; step++) {
    const part = dt / steps;
    updatePlayers(part);
    updateTargets(part);
    updateBuddies(part);
    updateBaddies(part);
    updateWeapons(part);
  }
  updateBank(dt);
  updateVersus(dt);
  if (updateWaiting() && goodTimeToUpdate()) {
    applyUpdate();
  }
  hintWait = Math.max(0, hintWait - dt);
  touchTired = Math.max(0, touchTired - dt);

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
}

function draw(dt: number) {
  g.fillStyle = background || "#000";
  g.fillRect(0, 0, VW, VH);
  drawAmbient(dt);
  g.save();
  g.translate(-cam.x, -cam.y);
  drawMaze();
  for (const t of targets) {
    drawTarget(t);
  }
  drawBank();
  drawBaddies();
  drawWeapons();
  drawParticles();
  drawBuddies();
  for (const p of players.values()) {
    drawPlayer(p);
    if (p.kind !== "touch") {
      drawEarned(p);
    }
    if (p.bubble) {
      drawBubble(p);
    }
  }
  drawFloaters();
  g.restore();
  drawJar();
  drawQuest();
  drawVersus();
  drawDungeonHud();
  drawHints();
}

// ---------------------------------------------------------------- events

let wakeLock: WakeLockSentinel | null = null;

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
  if (admin.open) return;
  if (updateBox && updateWaiting() && event.clientX >= updateBox.x && event.clientX <= updateBox.x + updateBox.w && event.clientY >= updateBox.y && event.clientY <= updateBox.y + updateBox.h) {
    // A tap on the notice: update now.
    applyUpdate();
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  audio.unlock();
  keepAwake();
  const id = `ptr${event.pointerId}`;
  const player = players.get(id) || addPlayer(id, "touch", event.clientX, event.clientY);
  player.sx = event.clientX;
  player.sy = event.clientY;
  player.x = player.sx + cam.x;
  player.y = player.sy + cam.y;
  const index = tapStep++ % BUTTONS.length;
  player.hue = BUTTONS[index].hue;
  const inCorner = event.clientY < VH * 0.2 && (event.clientX < VW * 0.15 || event.clientX > VW * 0.85);
  burst(player.x, player.y, player.hue, 1, player);
  audio.sfx.burst(index);
  if (settings.play !== "count" && !inCorner) {
    audio.say(BUTTONS[index].name);
  }
});

canvas.addEventListener("pointermove", (event) => {
  const player = players.get(`ptr${event.pointerId}`);
  if (player) {
    player.sx = event.clientX;
    player.sy = event.clientY;
    player.x = player.sx + cam.x;
    player.y = player.sy + cam.y;
  }
});

for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
  canvas.addEventListener(type, (event) => {
    if (type === "pointerup") audio.unlock();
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
  if (event.key === "Tab" || (event.target instanceof HTMLButtonElement && ["Enter", " "].includes(event.key))) return;
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  event.preventDefault();
  audio.unlock();
  keepAwake();
  if (event.key === "Escape") {
    if (!event.repeat) {
      toggleSettings(null);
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
  const player = localPlayer();
  const key = event.key.toLowerCase();
  keysDown.add(key);
  if (player.ko > 0) {
    if (!event.repeat) {
      player.ko = Math.max(0.01, player.ko - 0.25);
      player.boing = 0.5;
    }
    return;
  }
  const dash = dashKeys.has(key);
  if (dash || fireKeys.has(key)) {
    if (!event.repeat) {
      steer(player);
      if (dash) startDash(player);
      else shoot(player);
    }
    return;
  }
  if (event.repeat || key.startsWith("arrow") || chargeKeys.includes(key)) {
    return;
  }
  // Any other key makes a burst.
  const index = Math.floor(Math.random() * BUTTONS.length);
  burst(player.x, player.y, BUTTONS[index].hue, 1, player);
  audio.sfx.burst(index);
  player.boing = 0.6;
});

window.addEventListener("keyup", (event) => {
  keysDown.delete(event.key.toLowerCase());
});
// On-screen controls share the keyboard avatar. Other fingers still pop targets.
const controls = document.getElementById("controls")!;
const stick = document.getElementById("stick")!;
let stickPointer: number | null = null;
let stickX = 0;
let stickY = 0;

function localPlayer() {
  const player = players.get("keys") || addPlayer("keys", "keys", rand(0.3, 0.7) * W, rand(0.3, 0.7) * H);
  wake(player);
  return player;
}

function aimStick(event: PointerEvent) {
  if (stickPointer !== event.pointerId) return;
  const box = stick.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  const radius = Math.max(box.width / 4, Math.hypot(x, y));
  stickX = x / radius;
  stickY = y / radius;
  stick.style.setProperty("--offset", `translate(${stickX * 70}%, ${stickY * 70}%)`);
}

function resetStick() {
  stickPointer = null;
  stick.style.removeProperty("--offset");
}

stick.onpointerdown = event => {
  if (stickPointer !== null) return;
  stick.setPointerCapture(event.pointerId);
  stickPointer = event.pointerId;
  localPlayer();
  aimStick(event);
};
stick.onpointermove = aimStick;
stick.onlostpointercapture = event => {
  if (event.pointerId === stickPointer) resetStick();
};
controls.onpointerdown = event => {
  audio.unlock();
  keepAwake();
  if (!(event.target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  touchAction(event.target.id);
};
controls.onclick = event => {
  if (event.detail === 0 && event.target instanceof HTMLButtonElement) touchAction(event.target.id);
};

function touchAction(id: string) {
  const player = localPlayer();
  steer(player);
  if (id === "dash") startDash(player);
  else shoot(player);
}

function cancelInputs() {
  resetStick();
  keysDown.clear();
  cornerHold = 0;
  cornerLatch = false;
  for (const [id, p] of players) {
    if (p.kind === "touch") players.delete(id);
    audio.sfx.chargeEnd(id);
    letGo(p);
    p.charge = 0;
    p.moveX = p.moveY = 0;
  }
}

function toggleSettings(owner: string | null) {
  cancelInputs();
  admin.toggle(owner);
}

const menu = document.querySelector<HTMLButtonElement>("#menu")!;
menu.onclick = () => toggleSettings(null);
window.addEventListener("blur", cancelInputs);

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", resize);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelInputs();
  else void keepAwake();
});
// No zooming, no long-press menu, no text selection: Safari on iOS ignores the viewport's limits, so its gestures are refused here too.
for (const type of ["contextmenu", "dragstart", "selectstart", "gesturestart", "gesturechange", "gestureend", "dblclick"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}
document.addEventListener("touchmove", (event) => {
  if (event.touches.length > 1) event.preventDefault();
}, { passive: false });

// ------------------------------------------------- carrying on after an update

const RESUME_STORE = "padjoy.resume.v1";
/** Raised whenever what is kept changes shape, so an old page's game isn't read wrongly by a new one. */
const RESUME_FORMAT = 2;
/** A kept game is only picked up straight after the reload it was kept for. */
const RESUME_WITHIN = 60_000;

/** The game as it stands, as plain data: who is playing, what is in play, and how far along it is. */
function takeSnapshot() {
  const map = maze;
  return {
    format: RESUME_FORMAT,
    at: Date.now(),
    play: settings.play,
    U,
    W,
    H,
    clock,
    joined,
    themePinned,
    spawned,
    popStep,
    chaserWait,
    pickupWait,
    bankWait,
    celebrating,
    jar,
    bank,
    cam: { ...cam },
    // Fingers have lifted by the time the page is back, so only players with a body are kept.
    players: [...players.values()].filter((p) => p.kind !== "touch").map((p) => ({ ...p, pad: null, prev: [], nav: {} })),
    // One thing pointing at another is kept as where the other is in its list, or its id.
    chasers: chasers.map((c) => ({ ...c, twin: null, twinAt: c.twin ? chasers.indexOf(c.twin) : -1 })),
    targets: targets.map((t) => ({ ...t, by: null, byId: t.by?.id ?? null })),
    shots: shots.map((q) => ({ ...q, last: null })),
    drifters,
    strays,
    pickups,
    bolts,
    rockets,
    quest: { ...quest },
    versus: { ...versus, winner: null, winnerId: versus.winner?.id ?? null },
    dungeon: map && {
      level: dungeon.level,
      gems: dungeon.gems,
      kos: dungeon.kos,
      secrets: dungeon.secrets,
      keys: [...dungeon.keys],
      done: dungeon.done,
      result: dungeon.result,
      homeArmed: dungeon.homeArmed,
      // A level is the same maze every time, so only what has changed in it is kept.
      gemsTaken: map.gems.map((gem) => Boolean(gem.taken)),
      keysTaken: map.keys.map((key) => Boolean(key.taken)),
      treasuresTaken: map.treasures.map((treasure) => Boolean(treasure.taken)),
      densAwake: map.dens.map((den) => Boolean(den.awake)),
      barriersOpen: map.barriers.map((barrier) => barrier.open),
      patchesGone: map.patches.map((patch) => patch.gone),
      platesLeft: map.plates.map((plate) => plate.left || 0),
    },
  };
}

type Snapshot = ReturnType<typeof takeSnapshot>;

function refill<T>(list: T[], kept: T[]) {
  list.length = 0;
  list.push(...kept);
}

/** Puts a kept game back. It throws if what was kept doesn't fit this version. */
function putBack(snap: Snapshot) {
  const kept = snap.dungeon;
  if (kept) {
    loadDungeon(kept.level);
    const map = maze;
    if (!map) {
      throw new Error("no maze");
    }
    map.gems.forEach((gem, n) => (gem.taken = Boolean(kept.gemsTaken[n])));
    map.keys.forEach((key, n) => (key.taken = Boolean(kept.keysTaken[n])));
    map.treasures.forEach((treasure, n) => (treasure.taken = Boolean(kept.treasuresTaken[n])));
    map.dens.forEach((den, n) => (den.awake = Boolean(kept.densAwake[n])));
    map.patches.forEach((patch, n) => (patch.gone = Boolean(kept.patchesGone[n])));
    map.plates.forEach((plate, n) => (plate.left = kept.platesLeft[n] || 0));
    map.barriers.forEach((barrier, n) => {
      if (barrier.open !== Boolean(kept.barriersOpen[n])) {
        setBarrier(map, barrier, !barrier.open);
      }
    });
    dungeon.gems = kept.gems;
    dungeon.kos = kept.kos;
    dungeon.secrets = kept.secrets;
    dungeon.keys = new Set(kept.keys);
    dungeon.done = kept.done;
    dungeon.result = kept.result;
    dungeon.homeArmed = kept.homeArmed;
  }
  for (const saved of snap.players) {
    const p = addPlayer(saved.id, saved.kind, saved.x, saved.y);
    Object.assign(p, saved, { pad: null, prev: [], nav: {} });
  }
  refill(chasers, snap.chasers.map(({ twinAt: _, ...c }) => c));
  snap.chasers.forEach((c, n) => (chasers[n].twin = chasers[c.twinAt] || null));
  refill(targets, snap.targets.map(({ byId, ...t }) => ({ ...t, by: (byId && players.get(byId)) || null })));
  refill(shots, snap.shots);
  refill(drifters, snap.drifters);
  refill(strays, snap.strays);
  refill(pickups, snap.pickups);
  refill(bolts, snap.bolts);
  refill(rockets, snap.rockets);
  const { winnerId, ...round } = snap.versus;
  Object.assign(versus, round, { winner: (winnerId && players.get(winnerId)) || null });
  Object.assign(quest, snap.quest, { best: quest.best });
  bank = snap.bank;
  jar = snap.jar;
  clock = snap.clock;
  joined = snap.joined;
  themePinned = snap.themePinned;
  spawned = snap.spawned;
  popStep = snap.popStep;
  chaserWait = snap.chaserWait;
  pickupWait = snap.pickupWait;
  bankWait = snap.bankWait;
  celebrating = snap.celebrating;
  cam.x = snap.cam.x;
  cam.y = snap.cam.y;
  if (kept) {
    // A dungeon is measured in U, which a screen of another size changes.
    rescale(U / snap.U);
  } else if (snap.W !== W || snap.H !== H) {
    // Outside one, everything is placed on the screen: it keeps its place as a share of it.
    const lists: Iterable<Point & { buddies?: Point[]; tail?: Point[] }>[] = [players.values(), chasers, drifters, targets, pickups, strays, shots, bolts, rockets, bank ? [bank] : []];
    for (const list of lists) {
      for (const o of list) {
        for (const at of [o, ...(o.buddies || []), ...(o.tail || [])]) {
          at.x *= W / snap.W;
          at.y *= H / snap.H;
        }
      }
    }
  }
  syncTheme();
}

/** Picks up the game an update interrupted, if this page is the reload that followed. */
function resume() {
  let snap: Snapshot | null = null;
  try {
    const raw = sessionStorage.getItem(RESUME_STORE);
    sessionStorage.removeItem(RESUME_STORE);
    snap = raw ? JSON.parse(raw) : null;
  } catch {
    // No storage, or nothing readable in it: a fresh start.
    return;
  }
  if (!snap || snap.format !== RESUME_FORMAT || snap.play !== settings.play || Date.now() - snap.at > RESUME_WITHIN) {
    return;
  }
  try {
    putBack(snap);
    floater("Updated!", VW / 2 + cam.x, VH * 0.3 + cam.y, GOLD_HUE, 8);
  } catch {
    // What was kept doesn't fit this version. It has been thrown away, so loading again starts clean.
    location.reload();
  }
}

beforeReload(() => {
  sessionStorage.setItem(RESUME_STORE, JSON.stringify(takeSnapshot()));
});

/** For looking at the game from the browser's console, and for tests. */
Object.assign(window, { padjoy: { state: takeSnapshot } });

onChange(applySettings);
reportScores();
void board.refresh();
seedAmbient();
resize();
applySettings();
resume();
requestAnimationFrame(frame);
