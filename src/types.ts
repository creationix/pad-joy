// The shapes of the things in play. Positions and speeds are in screen pixels;
// sizes named `r` are in U, one hundredth of the screen's short side.

import type { BaddieKind, OrbKind, Perk, Point } from "./dungeon.ts";

export type PlayerKind = "pad" | "keys" | "touch";

/** Something that moves, and so can bounce off a wall. */
export interface Mover extends Point {
  vx: number;
  vy: number;
}

/** One of the little followers a player hatches. */
export interface Buddy extends Point {
  hue: number;
  phase: number;
}

/** A buddy knocked loose, drifting until someone gathers it or it fades. */
export interface Stray extends Buddy {
  vx: number;
  vy: number;
  age: number;
}

/** How many of each weapon a player holds. */
export type Mods = Partial<Record<OrbKind, number>>;
export type Perks = Partial<Record<Perk, boolean>>;

/** What is kept of a player between visits. */
export interface LedgerEntry {
  points: number;
  perks: Perks;
}

/** The D-pad as the settings panel reads it. */
export interface Nav {
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
}

export interface Player extends Point {
  id: string;
  kind: PlayerKind;
  /** Where a finger is on the screen; its x and y are where that is in the world. */
  sx: number;
  sy: number;
  bubble: boolean;
  bubbleAge: number;
  away: number;
  tired: number;
  tiredFlash: number;
  steered: boolean;
  vx: number;
  vy: number;
  moveX: number;
  moveY: number;
  r: number;
  hue: number;
  idle: number;
  asleep: boolean;
  charge: number;
  chargeBuzz: number;
  combo: number;
  comboLatch: boolean;
  boing: number;
  ko: number;
  weapon: OrbKind | null;
  mods: Mods;
  ammo: number;
  fierce: number;
  safe: number;
  dash: number;
  dashX: number;
  dashY: number;
  strike: number;
  cool: number;
  coolMax: number;
  fireCool: number;
  faceX: number;
  faceY: number;
  driving: boolean;
  feed: number;
  buddies: Buddy[];
  level: number;
  paradeIn: number;
  vs: number;
  wins: number;
  streak: number;
  pot: number;
  points: number;
  perks: Perks;
  shield: number;
  shieldWait: number;
  banking: number;
  fullFor: number;
  spent: boolean;
  flash: number;
  flashHue: number;
  steerIdle: number;
  auto: boolean;
  goalX: number;
  goalY: number;
  goalWait: number;
  /** Which buttons were down last frame. */
  prev: boolean[];
  nav: Nav;
  pad: Gamepad | null;
  born: number;
}

export type TargetKind = "normal" | "big" | "gold";

export interface Target extends Point {
  kind: TargetKind;
  hits: number;
  shake: number;
  vx: number;
  vy: number;
  r: number;
  hue: number;
  age: number;
  turn: number;
  phase: number;
  /** Seconds until a golden one's chain reaction sets this off, and who gets the credit. */
  fuse?: number;
  by?: Player | null;
}

export interface Particle extends Point {
  vx: number;
  vy: number;
  life: number;
  max: number;
  hue: number;
  r: number;
}

export interface Floater extends Point {
  text: string;
  hue: number;
  size: number;
  life: number;
  max: number;
}

export interface Rocket extends Point {
  vx: number;
  vy: number;
  hue: number;
  fuse: number;
}

export interface Baddie extends Point {
  kind: BaddieKind;
  heading: number;
  r: number;
  age: number;
  stun: number;
  calm: number;
  flinch: number;
  /** Knock-back, which dies away. */
  kx: number;
  ky: number;
  hp: number;
  maxHp: number;
  fire: number;
  spin: number;
  /** Which of its tricks a boss does next. */
  trick: number;
  cracked: boolean;
  /** Buddies a thief has snatched. */
  loot: Buddy[];
  flee: Point | null;
  tail: Point[];
  maxTail: number;
  tailSafe: number;
  whirl: number;
  down: number;
  doomed: boolean;
  twin: Baddie | null;
  /** In a dungeon, the den it came from and stays near. */
  home?: Point;
}

/** A spiky thing that drifts about and hurts to touch. */
export interface Drifter extends Point {
  vx: number;
  vy: number;
  r: number;
  age: number;
  phase: number;
}

export interface Pickup extends Point {
  kind: OrbKind;
  age: number;
  phase: number;
  /** One placed by a dungeon level, which never fades. */
  keep?: boolean;
}

export interface Shot extends Point {
  owner: string;
  vx: number;
  vy: number;
  r: number;
  hue: number;
  life: number;
  bounces: number;
  pierce: boolean;
  stops: boolean;
  /** What it last went through, so that isn't struck twice in one pass. */
  last: Point | null;
}

export interface Bolt extends Point {
  vx: number;
  vy: number;
  life: number;
}

export interface Bank extends Point {
  age: number;
}

export interface Mote extends Point {
  size: number;
  phase: number;
  drift: number;
}

/** How a dungeon level went. */
export interface LevelResult {
  level: number;
  stars: number;
  gems: number;
  total: number;
  kos: number;
  secrets: number;
  hidden: number;
}

/** The best that has been done on a dungeon level. */
export interface LevelDetail {
  gems: number;
  total?: number;
  secrets: number;
  hidden?: number;
  clean: boolean;
}
