/**
 * Browser-Smoke: zwei Klemmen verbinden → fromKey/toKey + lengthMm.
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

  const a = createFromFactory("mcb1p");
  a.position.set(-0.05, 1.1, 0.9);
  a.userData.placed = true;
  a.userData.catalogId = "ls-1p";
  pw.placedRoot.add(a);

  const b = createFromFactory("mcb1p");
  b.position.set(0.08, 1.1, 0.9);
  b.userData.placed = true;
  b.userData.catalogId = "ls-1p";
  pw.placedRoot.add(b);

  pw.attachTerminalHandles(a);
  pw.attachTerminalHandles(b);
  pw.terminalSelection.refreshHandles();
  pw.setState({ mode: "verdrahtung" });

  const keyA = pw.terminalKey(a.userData.instanceId, "1");
  const keyB = pw.terminalKey(b.userData.instanceId, "2");
  pw.terminalSelection.connectKeys(keyA, keyB);

  const wires = pw.wiring.wires.filter((w) => w.fromKey && w.toKey);
  const last = wires[wires.length - 1];
  const check = pw.runCircuitCheck();

  return {
    ok: Boolean(last),
    fromKey: last?.fromKey,
    toKey: last?.toKey,
    lengthMm: last?.lengthMm,
    wireCount: wires.length,
    checkPassed: check.passed,
    summary: pw.state.circuitCheckSummary,
    wasteMm: check.waste?.wasteMm,
  };
});

assert.equal(result.ok, true, "terminal wire missing");
assert.equal(result.fromKey?.includes(":1"), true);
assert.equal(result.toKey?.includes(":2"), true);
assert.ok(result.lengthMm > 0);
assert.ok(result.wasteMm > 0);
assert.ok(result.summary);

console.log(
  `OK · ${result.fromKey} → ${result.toKey} · ${result.lengthMm} mm · ${result.summary}`,
);

await browser.close();
