/**
 * Smoke: OrbitControls Gesten-Swap + Klemmen Hover/Klick inkl. Raycast.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("PAGE:", msg.text());
});
await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__pruefwand?.terminalSelection);

const result = await page.evaluate(async () => {
  const pw = window.__pruefwand;
  const THREE = pw.THREE;

  // --- Gesten: Pan/Rechts-Drehen + Wheel=Orbit / Pinch=Zoom ---
  const buttons = pw.controls.mouseButtons;
  const touches = pw.controls.touches;
  const gestures = {
    leftIsPan: buttons.LEFT === THREE.MOUSE.PAN,
    rightIsRotate: buttons.RIGHT === THREE.MOUSE.ROTATE,
    oneIsPan: touches.ONE === THREE.TOUCH.PAN,
    twoIsDollyPan: touches.TWO === THREE.TOUCH.DOLLY_PAN,
    wheelRotates: pw.controls.trackpadWheelRotates === true,
    pinchZooms: pw.controls.trackpadPinchZooms === true,
    zoomDisabledOnControls: pw.controls.enableZoom === false,
  };

  // --- Gerät mit Handles platzieren ---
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
  if (!handles.length) return { ok: false, error: "no handles", gestures };

  // Kamera auf Handle ausrichten
  const handle = handles[0];
  const world = new THREE.Vector3();
  handle.getWorldPosition(world);
  pw.camera.position.set(world.x, world.y + 0.05, world.z + 0.35);
  pw.controls.target.copy(world);
  pw.controls.update();
  pw.camera.updateMatrixWorld(true);

  // NDC des Handles
  const ndc = world.clone().project(pw.camera);
  const canvas = document.getElementById("viewport");
  const rect = canvas.getBoundingClientRect();
  const clientX = rect.left + ((ndc.x + 1) / 2) * rect.width;
  const clientY = rect.top + ((1 - ndc.y) / 2) * rect.height;

  pw.setState({ mode: "verdrahtung" });

  // Synthetischer Hover
  canvas.dispatchEvent(
    new PointerEvent("pointermove", {
      clientX,
      clientY,
      bubbles: true,
      pointerId: 1,
      pointerType: "mouse",
    }),
  );

  const hovered = pw.state.hoveredTerminalKey || pw.terminalSelection.getHoveredKey();

  // Klick: down + up ohne Bewegung
  canvas.dispatchEvent(
    new PointerEvent("pointerdown", {
      clientX,
      clientY,
      button: 0,
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
    }),
  );
  canvas.dispatchEvent(
    new PointerEvent("pointerup", {
      clientX,
      clientY,
      button: 0,
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
    }),
  );

  const selected =
    pw.state.selectedTerminalKey || pw.terminalSelection.getSelectedKey();
  const draft = pw.terminalSelection.getDraftFromKey();
  const statusEl = document.getElementById("status-terminal");

  return {
    ok: true,
    gestures,
    handleCount: handles.length,
    key: handle.userData.terminalKey,
    hovered,
    selected,
    draft,
    statusText: statusEl?.textContent || "",
    statusVisible: statusEl ? !statusEl.hidden : false,
    client: { x: clientX, y: clientY, ndc: { x: ndc.x, y: ndc.y } },
  };
});

assert.equal(result.ok, true, result.error || "failed");
assert.equal(result.gestures.leftIsPan, true, "LEFT should be PAN");
assert.equal(result.gestures.rightIsRotate, true, "RIGHT should be ROTATE");
assert.equal(result.gestures.oneIsPan, true, "ONE touch should be PAN");
assert.equal(result.gestures.twoIsDollyPan, true, "TWO should be DOLLY_PAN (pinch zoom)");
assert.equal(result.gestures.wheelRotates, true, "wheel/two-finger scroll rotates orbit");
assert.equal(result.gestures.pinchZooms, true, "pinch (ctrl+wheel) zooms");
assert.equal(result.gestures.zoomDisabledOnControls, true, "default wheel-zoom off");
assert.ok(result.handleCount >= 2, "need handles");
assert.ok(result.hovered || result.selected, "hover or select should fire");
assert.equal(result.selected, result.key, "click should select handle key");
assert.equal(result.draft, result.key, "verdrahtung draft = start terminal");
assert.match(result.statusText, /Klemme /, "status bar shows terminal");

console.log(
  `OK · gestures swapped · hover=${result.hovered} · selected=${result.selected} · status="${result.statusText}"`,
);

await browser.close();
