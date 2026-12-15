// Settings: one flat object, saved on the device, with change listeners.

const LEVELS = ["off", "soft", "full"] as const;

/** How loud or strong a sound or rumble channel is. */
export type Level = (typeof LEVELS)[number];
export type Theme = "space" | "ocean" | "garden" | "lava" | "ice" | "oil";
export type Play = "poke" | "pop" | "count" | "quest" | "dungeon" | "versus";
export type Difficulty = "easy" | "medium" | "hard";
type Switch = "off" | "on";

/** Every setting and the values it can take. */
export interface Settings {
  theme: Theme;
  style: "neon" | "pastel" | "chunky";
  play: Play;
  controls: Switch;
  roam: Switch;
  difficulty: Difficulty;
  danger: "off" | "some" | "lots";
  powerups: Switch;
  points: Switch;
  pvp: Switch;
  sfx: Level;
  music: Level;
  voice: Level;
  rumble: Level;
  brightness: "dim" | "normal";
}

export type SettingKey = keyof Settings;

/** One row of the settings panel. */
export interface SchemaItem<K extends SettingKey = SettingKey> {
  key: K;
  label: string;
  options: readonly Settings[K][];
  initial: Settings[K];
}

function item<K extends SettingKey>(key: K, label: string, options: readonly Settings[K][], initial: Settings[K]): SchemaItem {
  return { key, label, options, initial };
}

export const SCHEMA: readonly SchemaItem[] = [
  item("theme", "Theme (a dungeon level has its own, until you pick one here)", ["space", "ocean", "garden", "lava", "ice", "oil"], "space"),
  item("style", "Style", ["neon", "pastel", "chunky"], "neon"),
  item("play", "Play", ["poke", "pop", "count", "quest", "dungeon", "versus"], "pop"),
  item("controls", "Touch stick and buttons", ["off", "on"], "off"),
  item("roam", "Auto-move (for buttons-only players)", ["off", "on"], "on"),
  item("difficulty", "Difficulty", ["easy", "medium", "hard"], "easy"),
  item("danger", "Baddies (they ignore auto-move players; a quest always has them)", ["off", "some", "lots"], "some"),
  item("powerups", "Weapon power-ups", ["off", "on"], "on"),
  item("points", "Points (a hit loses what isn't banked)", ["off", "on"], "on"),
  item("pvp", "Dash can hit other players", ["off", "on"], "on"),
  item("sfx", "Sound effects", LEVELS, "soft"),
  item("music", "Music", LEVELS, "soft"),
  item("voice", "Voice", LEVELS, "soft"),
  item("rumble", "Rumble", LEVELS, "soft"),
  item("brightness", "Brightness", ["dim", "normal"], "normal"),
];

/** The version, which a commit hook stamps into the page. */
export const VERSION = document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content || "dev";

const STORE = "padjoy.settings.v1";
const listeners = new Set<(key: SettingKey) => void>();

const values: Record<string, string> = {};
for (const entry of SCHEMA) {
  values[entry.key] = entry.initial;
}

try {
  const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
  for (const entry of SCHEMA) {
    if ((entry.options as readonly unknown[]).includes(saved[entry.key])) {
      values[entry.key] = saved[entry.key];
    }
  }
} catch {
  // Private browsing, or a damaged save: the defaults stand.
}

/** The schema fills every key above, which is what makes this cast sound. */
export const settings = values as unknown as Settings;

export function set<K extends SettingKey>(key: K, value: Settings[K]): void {
  if (settings[key] === value) {
    return;
  }
  settings[key] = value;
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {
    // Not saved; it still applies to this session.
  }
  for (const listener of listeners) {
    listener(key);
  }
}

export function onChange(listener: (key: SettingKey) => void): void {
  listeners.add(listener);
}
