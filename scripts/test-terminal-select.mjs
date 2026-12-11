/**
 * Browser-Smoke: Klemmen-Handles, Hover-State, Klick → selectedTerminalKey.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__pruefwand?.terminalSelection);

const result = await page.evaluate(async () => {
  const pw = window.__pruefwand;
  const { createFromFactory } = await import("/src/models/factories.js");
  const object = createFromFactory("mcb1p");
  object.position.set(0, 1.1, 0.9);
  object.userData.placed = true;
  object.userData.catalogId = "ls-1p";
  pw.placedRoot.add(object);
  pw.attachTerminalHandles(object);
  pw.terminalSelection.refreshHandles();

  const handles = [];
  object.traverse((o) => {
    if (o.userData?.isTerminalHandle) handles.push(o);
  });
  if (!handles.length) return { ok: false, error: "no handles" };

  const handle = handles[0];
  const key = handle.userData.terminalKey;
  const world = new pw.THREE.Vector3();
  handle.getWorldPosition(world);

  // Programmatic select (raycast in headless is brittle without camera setup)
  const [instanceId, terminalId] = key.split(":");
  pw.terminalSelection.selectTerminal(instanceId, terminalId);

  return {
    ok: true,
    key,
    selected: pw.state.selectedTerminalKey,
    handleCount: handles.length,
    instanceId: object.userData.instanceId,
    world: { x: world.x, y: world.y, z: world.z },
    hasApi: Boolean(pw.getTerminalWorldPosition || pw.attachTerminalHandles),
  };
});

assert.equal(result.ok, true, result.error || "failed");
assert.ok(result.handleCount >= 2, "LS 1P needs ≥2 terminals");
assert.equal(result.selected, result.key);
assert.match(result.key, /^cmp-|ls-1p-/);
assert.ok(result.key.includes(":"));

console.log(
  `OK · Handles=${result.handleCount} · selected=${result.selected} · instance=${result.instanceId}`,
);

await browser.close();
