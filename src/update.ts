// New versions, and playing offline. Revision reloads a page as soon as there
// is a new version of it; a game in full swing would rather wait, so this holds
// the reload until the game says it's a good moment. It also turns on
// revision's service worker, which keeps the whole game on the device.

let waiting = false;
let reloading = false;
/** When the new version was first heard of, in milliseconds. */
let since = 0;

function found(): void {
  if (!waiting) {
    waiting = true;
    since = Date.now();
  }
}

const appUpdate = window.appUpdate;
if (appUpdate) {
  appUpdate.onupdatefound = (event) => {
    event.preventDefault();
    found();
  };
  if (appUpdate.waiting) {
    found();
  }
}

/** Whether there's a new version the page hasn't reloaded to yet. */
export function updateWaiting(): boolean {
  return waiting && !reloading;
}

/** How many seconds a new version has been waiting. */
export function waitedFor(): number {
  return waiting ? (Date.now() - since) / 1000 : 0;
}

const leaving: (() => void)[] = [];

/** Something to do just before the page reloads to a new version, such as keeping the game as it stands. */
export function beforeReload(task: () => void): void {
  leaving.push(task);
}

/** Reloads to the new version. Call it when nobody would mind, or when someone asks. */
export function applyUpdate(): void {
  if (!waiting || reloading) {
    return;
  }
  reloading = true;
  for (const task of leaving) {
    try {
      task();
    } catch {
      // The reload matters more than what was to be kept.
    }
  }
  if (appUpdate) {
    appUpdate.reload().catch(() => {
      // Avoid an automatic retry every frame when a download fails.
      window.setTimeout(() => { reloading = false; }, 30_000);
    });
  } else {
    location.reload();
  }
}

/**
 * Whether this is Safari on an iPhone or iPad with the game open in a tab, not yet put on the home screen.
 * Only Safari there has `navigator.standalone`, and an iPad that calls itself a Mac has it too.
 */
export const canInstallOnIos = (navigator as Navigator & { standalone?: boolean }).standalone === false;

// Keeping the game on the device, to play with no network and to install.
// Anywhere but on revision there's no such worker, and the game does without.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/_revision/sw.js", { scope: "/" }).catch(() => {});
}
