// The leaderboard: each device is a team with a made-up name, and the server
// keeps every team's best quest wave and dungeon stars. Where there's no
// server, as when the page is opened from a file, the game plays on without it.

const COLOURS = ["Red", "Orange", "Yellow", "Green", "Blue", "Purple", "Pink", "Golden", "Silver", "Tiny", "Giant", "Speedy", "Sleepy", "Bouncy", "Sparkly", "Brave"];
const ANIMALS = ["Otters", "Foxes", "Owls", "Pandas", "Tigers", "Dragons", "Robots", "Rockets", "Dolphins", "Penguins", "Turtles", "Bunnies", "Koalas", "Wizards", "Pirates", "Comets", "Lions", "Bears", "Frogs", "Sharks", "Unicorns", "Yetis", "Geckos", "Bees"];
const STORE = "padjoy.team.v1";
const REFRESH_EVERY = 60_000;

export type BoardKind = "quest" | "dungeon";

export interface BoardRow {
  name: string;
  score: number;
  me: boolean;
}

/** The team's name is two picks from the lists above, so nobody can write anything rude. */
const team = { a: 0, b: 0 };
const best = { wave: 0, stars: 0 };
const rows: Record<BoardKind, BoardRow[]> = { quest: [], dungeon: [] };
let fetched = 0;
let busy = false;

const roll = (n: number) => Math.floor(Math.random() * n);
const pickName = () => {
  team.a = roll(COLOURS.length);
  team.b = roll(ANIMALS.length);
};

pickName();
try {
  const saved = JSON.parse(localStorage.getItem(STORE) || "null");
  if (saved && COLOURS[saved.a] && ANIMALS[saved.b]) {
    team.a = saved.a;
    team.b = saved.b;
  }
} catch {
  // No storage: the team has a new name each visit.
}

function keep(): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(team));
  } catch {
    // Not saved; the name lasts for this visit.
  }
}
keep();

const nameOf = (a: number, b: number) => `${COLOURS[a] || "Mystery"} ${ANIMALS[b] || "Team"}`;

export function teamName(): string {
  return nameOf(team.a, team.b);
}

/** The best teams on one board, best first. Empty until the server has answered. */
export function top(kind: BoardKind): readonly BoardRow[] {
  return rows[kind];
}

async function call(action: string, params: Record<string, unknown>): Promise<Record<string, unknown>[] | null> {
  try {
    const { sql } = await import("/_revision/sql.js");
    return await sql(action, params);
  } catch {
    // No server, or no connection: there's no leaderboard just now.
    return null;
  }
}

/** Asks the server for the boards again, if it has been a while. */
export async function refresh(force = false): Promise<void> {
  const now = Date.now();
  if (busy || (!force && fetched && now - fetched < REFRESH_EVERY)) {
    return;
  }
  busy = true;
  fetched = now;
  const found = await call("top-scores", {});
  busy = false;
  if (!found) {
    return;
  }
  for (const kind of ["quest", "dungeon"] as const) {
    rows[kind] = found
      .filter((row) => row.board === kind)
      .map((row) => ({ name: nameOf(Number(row.a), Number(row.b)), score: Number(row.score), me: Boolean(row.me), at: String(row.updated) }))
      .sort((x, y) => y.score - x.score || x.at.localeCompare(y.at))
      .map(({ name, score, me }) => ({ name, score, me }));
  }
}

async function send(): Promise<void> {
  if (!best.wave && !best.stars) {
    return;
  }
  await call("save-score", { a: team.a, b: team.b, wave: best.wave, stars: best.stars });
  await refresh(true);
}

/** Tells the server the best this device has done. It only ever counts upward. */
export function report(wave: number, stars: number): void {
  if (wave <= best.wave && stars <= best.stars) {
    return;
  }
  best.wave = Math.max(best.wave, wave);
  best.stars = Math.max(best.stars, stars);
  void send();
}

/** A new name for the team, picked at random. Its scores stay with it. */
export function rename(): void {
  const was = teamName();
  while (teamName() === was) {
    pickName();
  }
  keep();
  void send();
}

// Scores earned while disconnected are already kept with local progress.
window.addEventListener("online", () => {
  if (best.wave || best.stars) void send();
  else void refresh(true);
});
