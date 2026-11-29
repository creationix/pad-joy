// Dungeon maps: mazes on a grid of tiles, each made from a seed, so a level is
// the same maze every time it is played. Everything here is measured in tiles;
// the game scales it to the screen.

import type { Theme } from "./settings.ts";
import type { Player } from "./types.ts";

/** Tiles from one maze cell to the next: four open, and one of wall. */
export const CELL = 5;
export const LEVELS = 12;
/** Each level is set in a theme, in turn, and has that theme's hazard. */
export const LEVEL_THEMES: readonly Theme[] = ["garden", "ocean", "ice", "lava", "oil", "space"];

export type HazardKind = "vine" | "current" | "ice" | "lava" | "geyser" | "well";
export type BossKind = "boss" | "worm" | "spinner" | "twin" | "warden";
export type BaddieKind = "chaser" | "shooter" | "thief" | "splitter" | "mini" | "armoured" | BossKind;
export type OrbKind = "spread" | "bouncer" | "comet";
export type Perk = "dash" | "rest" | "shield";

const HAZARDS: Record<Theme, HazardKind> = { garden: "vine", ocean: "current", ice: "ice", lava: "lava", oil: "geyser", space: "well" };
/** The bosses, in the order the dungeon and the quest bring them out. */
export const BOSSES: readonly BossKind[] = ["boss", "worm", "spinner", "twin", "warden"];
/** What the map room's shop sells, and for how many points. */
export interface Point {
  x: number;
  y: number;
}

/** Something the shop sells. */
export interface Ware {
  item: Perk | "orb";
  name: string;
  cost: number;
}

/** A way through that starts shut. Its place and size are in tiles. */
export interface Barrier extends Point {
  kind: "door" | "crack" | "gate";
  /** Which key opens a door. */
  colour: number;
  cell: number;
  /** An index into the four sides. */
  side: number;
  open: boolean;
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** A switch that holds a gate open. */
export interface Plate extends Point {
  barrier: Barrier;
  time: number;
  /** Whether someone stands on it, and how long the gate has left once they step off. The game sets these. */
  pressed?: boolean;
  left?: number;
}

/** A stretch of floor with the theme's hazard on it. */
export interface Patch extends Point {
  kind: HazardKind;
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** The way a current flows. */
  dx: number;
  dy: number;
  phase: number;
  gone: boolean;
}

export interface Den extends Point {
  kind: BaddieKind;
  /** Whether its baddie has come out. The game sets it. */
  awake?: boolean;
}

/** Something to pick up. The game marks it once it is taken. */
export interface Find extends Point {
  taken?: boolean;
}

export interface OrbSpot extends Point {
  kind: OrbKind;
}

export interface Door extends Point {
  level: number;
  /** How long someone has stood in it. The game counts it. */
  hold?: number;
}

export interface Stall extends Ware, Point {
  /** Who stands at it, and for how long. The game sets these. */
  buyer?: Player | null;
  hold?: number;
}

export interface KeySpot extends Find {
  colour: number;
}

export interface MazeMap {
  /** 0 is the map room. */
  level: number;
  theme: Theme | null;
  cols: number;
  rows: number;
  /** Width and height in tiles. */
  tw: number;
  th: number;
  /** One per tile: 1 is wall. */
  solid: Uint8Array;
  /** One per tile: the hazard patch it is part of, counting from 1, or 0. */
  floor: Uint8Array;
  /** One per tile: the barrier it is part of, counting from 1, or 0. */
  mark: Uint8Array;
  /** One per cell: which of its sides are open. */
  open: Uint8Array;
  start: Point;
  exit: Point | null;
  gems: Find[];
  dens: Den[];
  spikes: Point[];
  orbs: OrbSpot[];
  doors: Door[];
  shop: Stall[];
  /** Ways through that start shut: locked doors, cracked walls, and gates. */
  barriers: Barrier[];
  keys: KeySpot[];
  plates: Plate[];
  treasures: Find[];
  patches: Patch[];
  /** How far every cell is from a cell, kept until a barrier moves. */
  routes: Map<number, Int16Array>;
}

export const SHOP: readonly Ware[] = [
  { item: "dash", name: "Long dash", cost: 60 },
  { item: "rest", name: "Quick rest", cost: 80 },
  { item: "shield", name: "Shield", cost: 100 },
  { item: "orb", name: "Power-up", cost: 30 },
];

const EAST = 1;
const SOUTH = 2;
const WEST = 4;
const NORTH = 8;
interface Side {
  bit: number;
  back: number;
  dx: number;
  dy: number;
}

const SIDES: readonly Side[] = [
  { bit: EAST, back: WEST, dx: 1, dy: 0 },
  { bit: SOUTH, back: NORTH, dx: 0, dy: 1 },
  { bit: WEST, back: EAST, dx: -1, dy: 0 },
  { bit: NORTH, back: SOUTH, dx: 0, dy: -1 },
];

const EAST_SIDE = SIDES[0]!;
const SOUTH_SIDE = SIDES[1]!;

/** A small seeded generator: the same seed gives the same numbers. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blank(level: number, cols: number, rows: number): MazeMap {
  const tw = cols * CELL + 1;
  const th = rows * CELL + 1;
  return {
    level,
    theme: null,
    cols,
    rows,
    tw,
    th,
    solid: new Uint8Array(tw * th).fill(1),
    floor: new Uint8Array(tw * th),
    mark: new Uint8Array(tw * th),
    open: new Uint8Array(cols * rows),
    start: { x: 0, y: 0 },
    exit: null,
    gems: [],
    dens: [],
    spikes: [],
    orbs: [],
    doors: [],
    shop: [],
    barriers: [],
    keys: [],
    plates: [],
    treasures: [],
    patches: [],
    routes: new Map(),
  };
}

function clear(map: MazeMap, x0: number, y0: number, w: number, h: number, value = 0): void {
  for (let y = y0; y < y0 + h; y++) {
    map.solid.fill(value, y * map.tw + x0, y * map.tw + x0 + w);
  }
}

/** The tiles of the way through one side of a cell. */
function passage(map: MazeMap, cell: number, side: Side) {
  const cx = cell % map.cols;
  const cy = Math.floor(cell / map.cols);
  return side.dx
    ? { x0: Math.max(cx, cx + side.dx) * CELL, y0: cy * CELL + 1, w: 1, h: CELL - 1 }
    : { x0: cx * CELL + 1, y0: Math.max(cy, cy + side.dy) * CELL, w: CELL - 1, h: 1 };
}

function link(map: MazeMap, cell: number, side: Side): void {
  map.open[cell] |= side.bit;
  map.open[cell + side.dx + side.dy * map.cols] |= side.back;
  const { x0, y0, w, h } = passage(map, cell, side);
  clear(map, x0, y0, w, h);
}

/** Shuts a way through, as a barrier that can be opened again. */
function seal(map: MazeMap, cell: number, side: Side, kind: Barrier["kind"], colour = 0): Barrier {
  const { x0, y0, w, h } = passage(map, cell, side);
  const barrier: Barrier = { kind, colour, cell, side: SIDES.indexOf(side), open: true, x0, y0, w, h, x: x0 + w / 2, y: y0 + h / 2 };
  map.barriers.push(barrier);
  for (let y = y0; y < y0 + h; y++) {
    map.mark.fill(map.barriers.length, y * map.tw + x0, y * map.tw + x0 + w);
  }
  setBarrier(map, barrier, false);
  return barrier;
}

/** Opens or shuts a barrier. The routes through the maze change with it. */
export function setBarrier(map: MazeMap, barrier: Barrier, open: boolean): void {
  const side = SIDES[barrier.side]!;
  const other = barrier.cell + side.dx + side.dy * map.cols;
  if (open) {
    map.open[barrier.cell] |= side.bit;
    map.open[other] |= side.back;
  } else {
    map.open[barrier.cell] &= ~side.bit;
    map.open[other] &= ~side.back;
  }
  clear(map, barrier.x0, barrier.y0, barrier.w, barrier.h, open ? 0 : 1);
  barrier.open = open;
  map.routes.clear();
}

/** The middle of a cell, in tiles. */
export function middle(map: MazeMap, cell: number): Point {
  return { x: (cell % map.cols) * CELL + 3, y: Math.floor(cell / map.cols) * CELL + 3 };
}

/** The cell a point, in tiles, is in. A wall belongs to the cells either side of it. */
export function cellAt(map: MazeMap, x: number, y: number): number {
  const cx = Math.max(0, Math.min(map.cols - 1, Math.floor((x - 0.5) / CELL)));
  const cy = Math.max(0, Math.min(map.rows - 1, Math.floor((y - 0.5) / CELL)));
  return cy * map.cols + cx;
}

export function isSolid(map: MazeMap, tx: number, ty: number): boolean {
  return tx < 0 || ty < 0 || tx >= map.tw || ty >= map.th || map.solid[ty * map.tw + tx] === 1;
}

/** The hazard patch under a point, in tiles, or null. */
export function patchAt(map: MazeMap, x: number, y: number): Patch | null {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.tw || ty >= map.th) {
    return null;
  }
  return map.patches[map.floor[ty * map.tw + tx]! - 1] || null;
}

/** The barrier a wall tile is part of, or null. */
export function barrierAt(map: MazeMap, tx: number, ty: number): Barrier | null {
  return map.barriers[(map.mark[ty * map.tw + tx] ?? 0) - 1] || null;
}

function walk(map: MazeMap, from: number): Int16Array {
  const found = new Int16Array(map.cols * map.rows).fill(-1);
  found[from] = 0;
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const side of SIDES) {
      const next = cell + side.dx + side.dy * map.cols;
      if (map.open[cell] & side.bit && found[next] < 0) {
        found[next] = found[cell] + 1;
        queue.push(next);
      }
    }
  }
  return found;
}

/** How many cells it is from every cell to this one, walking the maze as it now stands. */
export function distances(map: MazeMap, to: number): Int16Array {
  let found = map.routes.get(to);
  if (!found) {
    found = walk(map, to);
    map.routes.set(to, found);
  }
  return found;
}

/** The next cell on the way from one cell to another, or -1 when there is none. */
export function toward(map: MazeMap, from: number, to: number): number {
  const far = distances(map, to);
  for (const side of SIDES) {
    const next = from + side.dx + side.dy * map.cols;
    if (map.open[from] & side.bit && far[next] === far[from] - 1) {
      return next;
    }
  }
  return -1;
}

/** The map room: one open hall with a door for each level, and a shop at the far end. */
export function buildHub(): MazeMap {
  const cols = LEVELS / 2 + 3;
  const map = blank(0, cols, 3);
  clear(map, 1, 1, map.tw - 2, map.th - 2);
  for (let cell = 0; cell < cols * 3; cell++) {
    const cx = cell % cols;
    const cy = Math.floor(cell / cols);
    map.open[cell] = (cx < cols - 1 ? EAST : 0) | (cy < 2 ? SOUTH : 0) | (cx > 0 ? WEST : 0) | (cy > 0 ? NORTH : 0);
  }
  for (let n = 0; n < LEVELS; n++) {
    const column = n % (LEVELS / 2);
    map.doors.push({ level: n + 1, x: (column + 1) * CELL + 0.5, y: n < LEVELS / 2 ? 4 : 12 });
  }
  map.shop = SHOP.map((entry, n) => ({ ...entry, x: (LEVELS / 2 + 1.6 + (n % 2)) * CELL, y: n < 2 ? 4 : 12 }));
  map.start = { x: 3, y: 8 };
  return map;
}

/** A level's maze. Later levels are bigger, and hold more of everything. */
export function buildLevel(level: number): MazeMap {
  const rng = random(level * 7919 + 17);
  const roll = (n: number) => Math.floor(rng() * n);
  const cols = Math.min(20, 6 + level);
  const rows = Math.min(13, 4 + Math.ceil(level * 0.75));
  const map = blank(level, cols, rows);
  const theme = LEVEL_THEMES[(level - 1) % LEVEL_THEMES.length]!;
  map.theme = theme;
  const count = cols * rows;
  for (let cell = 0; cell < count; cell++) {
    clear(map, (cell % cols) * CELL + 1, Math.floor(cell / cols) * CELL + 1, CELL - 1, CELL - 1);
  }
  const inside = (cell: number, side: Side) => {
    const x = (cell % cols) + side.dx;
    const y = Math.floor(cell / cols) + side.dy;
    return x >= 0 && y >= 0 && x < cols && y < rows;
  };
  const beside = (cell: number, side: Side) => cell + side.dx + side.dy * cols;

  // Carve a maze that reaches every cell, by wandering and backing up.
  const seen = new Uint8Array(count);
  const first = roll(rows) * cols;
  const stack = [first];
  seen[first] = 1;
  while (stack.length) {
    const cell = stack[stack.length - 1]!;
    const ways = SIDES.filter((side) => inside(cell, side) && !seen[beside(cell, side)]);
    if (!ways.length) {
      stack.pop();
      continue;
    }
    const side = ways[roll(ways.length)]!;
    link(map, cell, side);
    seen[beside(cell, side)] = 1;
    stack.push(beside(cell, side));
  }
  // Knock through some extra walls, so there are loops to dodge round.
  for (let cell = 0; cell < count; cell++) {
    for (const side of [EAST_SIDE, SOUTH_SIDE]) {
      if (inside(cell, side) && !(map.open[cell] & side.bit) && rng() < 0.14) {
        link(map, cell, side);
      }
    }
  }
  // And open a few rooms, two cells by two.
  for (let n = 0; n < 1 + Math.floor(level / 3); n++) {
    const cx = roll(cols - 1);
    const cy = roll(rows - 1);
    const cell = cy * cols + cx;
    link(map, cell, EAST_SIDE);
    link(map, cell, SOUTH_SIDE);
    link(map, cell + 1, SOUTH_SIDE);
    link(map, cell + cols, EAST_SIDE);
    clear(map, (cx + 1) * CELL, (cy + 1) * CELL, 1, 1);
  }

  // The way out is as far from the start as the maze goes.
  let fromStart = walk(map, first);
  let last = first;
  for (let cell = 0; cell < count; cell++) {
    if (fromStart[cell] > fromStart[last]) {
      last = cell;
    }
  }
  map.start = middle(map, first);
  map.exit = middle(map, last);
  const spot = (cell: number, spread: number): Point => {
    const at = middle(map, cell);
    return { x: at.x + (rng() - 0.5) * spread, y: at.y + (rng() - 0.5) * spread };
  };
  const ends = (cell: number) => [1, 2, 4, 8].includes(map.open[cell]!);
  const taken = new Set([first, last]);

  const kinds: readonly OrbKind[] = ["spread", "bouncer", "comet"];

  // Secrets: dead ends shut off behind a cracked wall, which a full blast
  // breaks, or behind a gate, which stays open only while its switch is held
  // and for a short while after.
  const vaults: number[] = [];
  for (let cell = 0; cell < count && vaults.length < 1 + Math.floor(level / 3); cell++) {
    const at = (cell * 7 + roll(count)) % count;
    if (ends(at) && !taken.has(at)) {
      taken.add(at);
      vaults.push(at);
    }
  }
  vaults.forEach((cell, n) => {
    // A dead end has exactly one open side.
    const side = SIDES.find((s) => map.open[cell]! & s.bit)!;
    const next = beside(cell, side);
    const gated = level >= 3 && n % 2 === 1;
    let plate = -1;
    if (gated) {
      // The switch goes a few cells off, so that it is a run to get through in time.
      const near = walk(map, next);
      for (let other = 0; other < count; other++) {
        if (!taken.has(other) && near[other] >= 2 && near[other] <= 4 && (plate < 0 || near[other] > near[plate])) {
          plate = other;
        }
      }
    }
    const barrier = seal(map, cell, side, plate >= 0 ? "gate" : "crack");
    if (plate >= 0) {
      taken.add(plate);
      const far = walk(map, next)[plate]!;
      map.plates.push({ ...middle(map, plate), barrier, time: 2.5 + far * 1.1 });
    }
    map.treasures.push(middle(map, cell));
    map.orbs.push({ kind: kinds[roll(3)]!, x: middle(map, cell).x + 1.2, y: middle(map, cell).y });
  });
  fromStart = walk(map, first);

  // Locked doors across the way to the exit, each with its key on the near side.
  const colours = level >= 6 ? 2 : level >= 2 ? 1 : 0;
  const edge = (cell: number, side: Side) => {
    const n = SIDES.indexOf(side);
    return n === 0 ? cell * 2 : n === 1 ? cell * 2 + 1 : n === 2 ? (cell - 1) * 2 : (cell - cols) * 2 + 1;
  };
  /** How far every cell is from the start with these ways through shut. */
  const without = (shut: Set<number>) => {
    const found = new Int16Array(count).fill(-1);
    found[first] = 0;
    const queue = [first];
    for (let i = 0; i < queue.length; i++) {
      for (const side of SIDES) {
        const cell = queue[i]!;
        const next = beside(cell, side);
        if (map.open[cell]! & side.bit && found[next]! < 0 && !shut.has(edge(cell, side))) {
          found[next] = found[cell]! + 1;
          queue.push(next);
        }
      }
    }
    return found;
  };
  interface Step {
    cell: number;
    side: Side;
  }
  const locks: { colour: number; shut: Set<number>; picked: Step[] }[] = [];
  for (let colour = 0; colour < colours; colour++) {
    const shut = new Set<number>();
    const picked: Step[] = [];
    // Shut the shortest way, then the next shortest, until there is no way round.
    for (let tries = 0; tries < 6; tries++) {
      const found = without(shut);
      if (found[last]! < 0) {
        break;
      }
      const path: Step[] = [];
      for (let cell = last; cell !== first; ) {
        // The search just reached this cell, so one side leads a step back.
        const side = SIDES.find((s) => map.open[cell]! & s.bit && !shut.has(edge(cell, s)) && found[beside(cell, s)] === found[cell]! - 1)!;
        path.unshift({ cell, side });
        cell = beside(cell, side);
      }
      const at = path[Math.max(1, Math.min(path.length - 1, Math.floor(path.length * (colours === 1 ? 0.55 : 0.35 + colour * 0.35))))] || path[0]!;
      shut.add(edge(at.cell, at.side));
      picked.push(at);
    }
    if (without(shut)[last]! < 0) {
      locks.push({ colour, shut, picked });
    }
  }
  const allShut = new Set(locks.flatMap((lock) => [...lock.shut]));
  let before = new Int16Array(count).fill(-1);
  locks.forEach((lock, n) => {
    // A key lies where it can be reached with the doors before it open and the rest shut.
    const later = new Set(locks.slice(n).flatMap((other) => [...other.shut]));
    const here = n === 0 ? without(allShut) : without(later);
    let best = first;
    for (let cell = 0; cell < count; cell++) {
      const fresh = before[cell]! < 0;
      const further = here[cell]! > here[best]!;
      const bestFresh = before[best]! < 0;
      if (here[cell]! > 0 && !taken.has(cell) && (best === first || (fresh && (!bestFresh || further)) || (fresh === bestFresh && further))) {
        best = cell;
      }
    }
    taken.add(best);
    map.keys.push({ colour: lock.colour, ...spot(best, best === first ? 2.4 : 1) });
    before = here;
  });
  for (const lock of locks) {
    for (const at of lock.picked) {
      seal(map, at.cell, at.side, "door", lock.colour);
    }
  }

  // Everything else goes in cells picked by the seed: dead ends first.
  const order: number[] = [];
  for (let cell = 0; cell < count; cell++) {
    if (!taken.has(cell) && fromStart[cell]! >= 0) {
      order.push(cell);
    }
  }
  for (let i = order.length - 1; i > 0; i--) {
    const j = roll(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const gems = [...order.filter(ends), ...order.filter((cell) => !ends(cell))].slice(0, 4 + level);
  map.gems = gems.map((cell) => spot(cell, 1.5));

  const pool: BaddieKind[] = ["chaser"];
  if (level >= 2) pool.push("thief");
  if (level >= 3) pool.push("splitter");
  if (level >= 4) pool.push("shooter");
  if (level >= 6) pool.push("armoured");
  const far = order.filter((cell) => fromStart[cell]! >= 3);
  const dens = far.slice(0, Math.min(far.length, 2 + Math.floor(level * 1.3)));
  map.dens = dens.map((cell, n) => ({ kind: (n === 0 ? pool[pool.length - 1] : pool[roll(pool.length)])!, ...middle(map, cell) }));
  const rest = far.slice(dens.length);
  if (level % 3 === 0) {
    // A boss stands guard at the way out: a different one each time.
    map.dens.push({ kind: BOSSES[(level / 3 - 1) % BOSSES.length]!, ...middle(map, last) });
  }
  const loose = level === LEVELS ? rest.pop() : undefined;
  if (loose !== undefined) {
    // The last level has one more, loose in the maze.
    map.dens.push({ kind: "warden", ...middle(map, loose) });
  }
  map.spikes = rest.slice(0, Math.floor(level / 2)).map((cell) => spot(cell, 2));
  map.orbs.push(
    ...order
      .filter((cell) => !gems.includes(cell))
      .slice(-(1 + Math.floor(count / 24)))
      .map((cell) => ({ kind: kinds[roll(kinds.length)]!, ...spot(cell, 1) })),
  );

  // The theme's hazard, in patches that never sit side by side, so a dash
  // always clears one.
  const kind = HAZARDS[theme];
  const patched = new Set<number>();
  for (const cell of order) {
    if (map.patches.length >= Math.floor(count / 8)) {
      break;
    }
    const ways = SIDES.filter((side) => map.open[cell]! & side.bit);
    if (ways.some((side) => patched.has(beside(cell, side)) || beside(cell, side) === first)) {
      continue;
    }
    patched.add(cell);
    const cx = cell % cols;
    const cy = Math.floor(cell / cols);
    const small = kind === "geyser";
    const x0 = cx * CELL + (small ? 2 : 1);
    const y0 = cy * CELL + (small ? 2 : 1);
    const size = small ? 2 : CELL - 1;
    const way = ways[roll(ways.length)]!;
    map.patches.push({ kind, x0, y0, w: size, h: size, x: x0 + size / 2, y: y0 + size / 2, dx: way.dx, dy: way.dy, phase: rng() * 4, gone: false });
    for (let y = y0; y < y0 + size; y++) {
      map.floor.fill(map.patches.length, y * map.tw + x0, y * map.tw + x0 + size);
    }
  }
  return map;
}
