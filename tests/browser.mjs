// Run with Playwright and its Chromium installed on the test machine.
// node tests/browser.mjs https://<project>---<branch>.revision.site/
import assert from "node:assert/strict";
import { chromium } from "playwright";

const home = new URL("/", process.argv[2]).href;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 375, height: 780 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(15_000);
  const state = () => page.evaluate(() => window.padjoy.state());
  const escape = () => page.keyboard.press("Escape");

  await page.goto(home);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert(await page.evaluate(() => [...document.images].every(image => image.naturalWidth)));
  const manifest = await page.evaluate(async () => {
    const url = document.querySelector('link[rel="manifest"]').href;
    return (await fetch(url)).json();
  });
  assert.equal(manifest.id, "/");
  assert.equal(manifest.start_url, "/play/");
  await page.click(".play");
  assert.equal(page.url(), new URL(manifest.start_url, home).href);
  await page.click("#menu");
  await page.getByText("Ready offline").waitFor();
  assert(await page.evaluate(() => !!navigator.serviceWorker.controller));
  await page.getByText("Resume", { exact: true }).click();

  await page.keyboard.down("ArrowRight");
  await page.waitForFunction(() => window.padjoy.state().players.length);
  await escape();
  await page.keyboard.up("ArrowRight");
  const paused = await state();
  await page.waitForTimeout(300);
  assert.equal((await state()).clock, paused.clock);
  await escape();
  await page.waitForFunction(time => window.padjoy.state().clock > time, paused.clock);

  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.padjoy);
  for (const mode of ["poke", "count", "quest", "dungeon", "versus", "pop"]) {
    await escape();
    await page.getByRole("button", { name: mode, exact: true }).click();
    await escape();
    const start = await state();
    assert.equal(start.play, mode);
    await page.keyboard.down("ArrowRight");
    await page.waitForFunction(time => window.padjoy.state().clock > time + 0.15, start.clock);
    await page.keyboard.up("ArrowRight");
    await page.waitForFunction(() => window.padjoy.state().players[0].cool === 0);
    await page.keyboard.press("z");
    await page.keyboard.press("x");
    const avatar = (await state()).players[0];
    assert(avatar.fireCool > 0 && avatar.cool > 0, mode);
  }
  await page.goto(home);
  await page.click(".play");
  await page.waitForFunction(() => window.padjoy);
  await page.click("#menu");
  await page.getByRole("group", { name: "Touch stick and buttons" }).getByText("on", { exact: true }).click();
  await escape();
  await page.tap("#dash");
  await page.tap("#fire");
  const touch = (await state()).players[0];
  assert(touch.cool > 0 && touch.fireCool > 0);

  // Join with a bumper, then restore both avatars with stacked upgrades.
  await page.addInitScript(() => {
    // Keep collisions and new pickups from changing the two-shot fixture.
    localStorage.setItem("padjoy.settings.v1", JSON.stringify({
      pvp: "off", danger: "off", powerups: "off", roam: "off",
    }));
    window.buttons = [];
    navigator.getGamepads = () => [{
      connected: true, index: 0, axes: [0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: window.buttons.includes(i), value: 0 })),
    }];
  });
  await page.reload();
  await page.keyboard.press("ArrowLeft");
  await page.evaluate(() => { window.buttons = [5]; });
  await page.waitForFunction(() => window.padjoy.state().players.some(p => p.id === "pad0" && p.fireCool > 0));
  await page.evaluate(() => {
    const snap = window.padjoy.state();
    for (const player of snap.players) {
      Object.assign(player, { weapon: "spread", mods: { spread: 1, bouncer: 1 }, ammo: 2, fireCool: 0 });
    }
    sessionStorage.setItem("padjoy.resume.v1", JSON.stringify(snap));
  });
  await page.reload();
  await page.keyboard.press("Shift+KeyF");
  await page.evaluate(() => { window.buttons = [4, 5]; });
  await page.waitForFunction(() => window.padjoy.state().players.some(p => p.id === "pad0" && p.cool > 0));
  const armed = await state();
  assert.equal(armed.players.length, 2);
  for (const player of armed.players) {
    assert(player.cool > 0 && player.fireCool > 0);
    assert.equal(player.ammo, 1);
  }
  await page.evaluate(() => { window.buttons = []; });
  await page.waitForFunction(() => window.padjoy.state().players.every(p => p.fireCool === 0));
  await page.keyboard.press("f");
  await page.evaluate(() => { window.buttons = [5]; });
  await page.waitForFunction(() => window.padjoy.state().players.every(p => !p.weapon));
  await page.waitForFunction(() => window.padjoy.state().players[0].fireCool === 0);
  await page.keyboard.press("Enter");
  const basic = (await state()).players[0];
  assert(basic.fireCool > 0 && basic.ammo === 0);
  await page.keyboard.down("Shift");
  await page.keyboard.down("KeyC");
  await page.waitForFunction(() => window.padjoy.state().players[0].charge > 0);
  await page.keyboard.up("Shift");
  await page.keyboard.up("KeyC");
  await page.waitForFunction(() => window.padjoy.state().players[0].charge === 0);
  assert.deepEqual(errors, []);
  console.log("Passed mobile layout, launch, pause, offline reload, six modes, dash and fire");
} finally {
  await browser.close();
}
