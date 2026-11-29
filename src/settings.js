// Settings: one flat object, saved on the device, with change listeners.

const LEVELS = ["off", "soft", "full"];

export const SCHEMA = [
  { key: "theme", label: "Theme (a dungeon level has its own, until you pick one here)", options: ["space", "ocean", "garden", "lava", "ice", "oil"], initial: "space" },
  { key: "style", label: "Style", options: ["neon", "pastel", "chunky"], initial: "neon" },
  { key: "play", label: "Play", options: ["poke", "pop", "count", "quest", "dungeon", "versus"], initial: "pop" },
  { key: "roam", label: "Auto-move (for buttons-only players)", options: ["off", "on"], initial: "on" },
  { key: "difficulty", label: "Difficulty", options: ["easy", "medium", "hard"], initial: "easy" },
  { key: "danger", label: "Baddies (they ignore auto-move players; a quest always has them)", options: ["off", "some", "lots"], initial: "some" },
  { key: "powerups", label: "Weapon power-ups", options: ["off", "on"], initial: "on" },
  { key: "points", label: "Points (a hit loses what isn't banked)", options: ["off", "on"], initial: "on" },
  { key: "pvp", label: "Dash can hit other players", options: ["off", "on"], initial: "on" },
  { key: "sfx", label: "Sound effects", options: LEVELS, initial: "soft" },
  { key: "music", label: "Music", options: LEVELS, initial: "soft" },
  { key: "voice", label: "Voice", options: LEVELS, initial: "soft" },
  { key: "rumble", label: "Rumble", options: LEVELS, initial: "soft" },
  { key: "brightness", label: "Brightness", options: ["dim", "normal"], initial: "normal" },
];

/** The version, which a commit hook stamps into the page. */
export const VERSION = document.querySelector('meta[name="version"]')?.content || "dev";

const STORE = "padjoy.settings.v1";
const listeners = new Set();

export const settings = {};
for (const item of SCHEMA) {
  settings[item.key] = item.initial;
}

try {
  const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
  for (const item of SCHEMA) {
    if (item.options.includes(saved[item.key])) {
      settings[item.key] = saved[item.key];
    }
  }
} catch {
  // Private browsing, or a damaged save: the defaults stand.
}

export function set(key, value) {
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

export function onChange(listener) {
  listeners.add(listener);
}
