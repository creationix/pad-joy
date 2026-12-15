// The grown-up settings panel. It opens over the paused game and can be
// driven by touch, mouse, keyboard, or the gamepad that opened it.

import { SCHEMA, VERSION, settings, set } from "./settings.ts";
import type { SchemaItem } from "./settings.ts";
import { rename, teamName } from "./board.ts";
import { applyUpdate, canInstallOnIos, updateWaiting } from "./update.ts";

interface Action {
  /** What its button says. One that changes is asked for each time the panel is drawn. */
  label: string | (() => string);
  run(): void;
}

/** A row of the panel: a setting with its option buttons, or an action. */
interface Row {
  row: HTMLElement;
  item?: SchemaItem;
  action?: Action;
  buttons: HTMLButtonElement[];
}

const ACTIONS: Action[] = [
  {
    label: "Movie mode (dim and quiet)",
    run() {
      set("brightness", "dim");
      set("music", "off");
      set("voice", "off");
      set("sfx", "soft");
      set("rumble", "soft");
    },
  },
  {
    label: () => `Leaderboard team: ${teamName()} (press for a new name)`,
    run() {
      rename();
    },
  },
  {
    label: () => (updateWaiting() ? "A new version is ready: press to update now" : `Current version (${VERSION})`),
    run() {
      applyUpdate();
    },
  },
  {
    label: "Done",
    run() {
      admin.close();
    },
  },
];

const root = document.getElementById("admin") as HTMLElement;
const rows: Row[] = [];

function build() {
  const title = document.createElement("h1");
  title.textContent = "Paused";
  const resume = document.createElement("button");
  resume.textContent = "Resume";
  resume.onclick = () => admin.close();
  const status = document.createElement("p");
  if (window.appUpdate) {
    status.textContent = "Preparing offline play…";
    window.appUpdate.offlineReady.then(
      () => status.textContent = "Ready offline",
      () => status.textContent = "Offline play unavailable",
    );
  }
  const help = document.createElement("p");
  help.textContent =
    "Fire with Z or RB. Dash with X or LB. Hold C or a trigger to charge. " +
    "Pause with Esc, both top corners, or LB + RB + both stick clicks. " +
    "On the gamepad: D-pad to move, A to change, B to close.";
  root.append(resume, title, status, help);
  if (document.fullscreenEnabled) {
    ACTIONS.unshift({
      label: () => document.fullscreenElement ? "Exit full screen" : "Full screen",
      run() {
        const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        change.catch(() => {});
      },
    });
    document.addEventListener("fullscreenchange", render);
  }

  for (const item of SCHEMA) {
    const row = document.createElement("div");
    row.className = "row";
    const label = document.createElement("div");
    label.className = "label";
    label.textContent = item.label;
    const opts = document.createElement("div");
    opts.className = "opts";
    const buttons = item.options.map((option) => {
      const button = document.createElement("button");
      button.textContent = option;
      button.addEventListener("click", () => {
        set(item.key, option);
        admin.row = rows.findIndex((r) => r.item === item);
        render();
      });
      opts.append(button);
      return button;
    });
    opts.setAttribute("role", "group");
    opts.setAttribute("aria-label", item.label);
    row.append(label, opts);
    root.append(row);
    rows.push({ row, item, buttons });
  }

  for (const action of ACTIONS) {
    const row = document.createElement("div");
    row.className = "row action";
    const opts = document.createElement("div");
    opts.className = "opts";
    const button = document.createElement("button");
    button.textContent = typeof action.label === "string" ? action.label : action.label();
    button.addEventListener("click", () => {
      action.run();
      render();
    });
    opts.append(button);
    row.append(opts);
    root.append(row);
    rows.push({ row, action, buttons: [button] });
  }
  if (canInstallOnIos) {
    const install = document.createElement("p");
    install.textContent =
      "To install: in Safari, tap Share, then Add to Home Screen. From its icon the game fills the screen and plays with no network. " +
      "To keep a child in the game, turn on Guided Access in Settings, under Accessibility, then triple-click the top or Home button.";
    root.append(install);
  }
  const version = document.createElement("p");
  version.textContent = `Pad Joy, version ${VERSION}`;
  root.append(version);
}

function render() {
  rows.forEach((entry, index) => {
    entry.row.classList.toggle("sel", index === admin.row);
    const { item, action } = entry;
    if (action && typeof action.label !== "string") {
      entry.buttons[0].textContent = action.label();
    }
    if (item) {
      entry.buttons.forEach((button, i) => {
        const selected = item.options[i] === settings[item.key];
        button.classList.toggle("on", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
    }
  });
}

export const admin = {
  open: false,
  /** The player id whose gamepad drives the panel, if a gamepad opened it. */
  owner: null as string | null,
  row: 0,

  toggle(owner: string | null = null) {
    if (this.open) {
      this.close();
    } else {
      this.open = true;
      this.owner = owner;
      this.row = 0;
      root.hidden = false;
      root.scrollTop = 0;
      render();
    }
  },

  close() {
    this.open = false;
    this.owner = null;
    root.hidden = true;
  },

  /** Moves the highlighted row up (-1) or down (1). */
  move(step: number) {
    this.row = (this.row + step + rows.length) % rows.length;
    render();
    rows[this.row]!.row.scrollIntoView?.({ block: "nearest" });
  },

  /** Steps the highlighted setting left (-1) or right (1), or runs the action. */
  change(step: number) {
    const entry = rows[this.row]!;
    if (entry.action) {
      entry.action.run();
    } else if (entry.item) {
      const { key, options } = entry.item;
      const next = (options.indexOf(settings[key]) + step + options.length) % options.length;
      set(key, options[next]!);
    }
    render();
  },
};

build();
