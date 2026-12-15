// Run with Playwright and its Chromium installed on the test machine.
// node tests/browser.mjs https://<project>---<branch>.revision.site/
import assert from "node:assert/strict";
import { chromium } from "playwright";

const home = new URL("/", process.argv[2]).href;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 780 } });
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
  }
  await page.goto(home);
  await page.click(".play");
  await page.waitForFunction(() => window.padjoy);
  assert.deepEqual(errors, []);
  console.log("Passed mobile layout, launch, pause, offline reload and six game modes");
} finally {
  await browser.close();
}
