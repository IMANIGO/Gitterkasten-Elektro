import * as THREE from "three";
import { getCatalog } from "./catalog/index.js";
import { createEBox } from "./models/eBox.js";
import { createEnvironment } from "./models/environment.js";
import { createWorkbench } from "./models/workbench.js";
import { createPlacementController } from "./placement/controller.js";
import { createSelectionController } from "./selection/controller.js";
import { cameraPresets, createCamera } from "./scene/cameras.js";
import { createUvIsolate } from "./scene/uvIsolate.js";
import { createInteraction } from "./scene/interaction.js";
import { addLighting } from "./scene/lighting.js";
import { createRenderer } from "./scene/renderer.js";
import { createTakeoff } from "./takeoff/index.js";
import { bindUi } from "./ui/bindUi.js";
import { createWiringLayer } from "./wiring/index.js";
import { createTerminalSelection } from "./lib/terminalSelection.ts";
import {
  formatCircuitCheckSummary,
  validateCircuit,
} from "./lib/circuitValidator.ts";
import {
  collectKeyedWires,
  collectPlacedComponents,
  collectTerminalWorldPositions,
} from "./lib/circuitScene.ts";
import {
  attachTerminalHandles,
  getTerminalWorldPosition,
  syncTerminalHandlesOnPlaced,
  terminalKey,
} from "./lib/terminalUtils.ts";
import { measureBetweenTips } from "./lib/voltageSim.ts";
import {
  evaluateScenario,
  getScenario,
  PILOT_SCENARIOS,
} from "./lib/scenarios.ts";
import { setState, state } from "./state.js";
import {
  BUILTIN_PLANS,
  buildPlanInScene,
  capturePlanFromScene,
  exportPlanJson,
  getPlan,
  parsePlanJson,
  renderAufbauplanSvg,
  renderKlemmenlisteHtml,
  renderStromlaufplanSvg,
} from "./plans/index.js";

const canvas = document.getElementById("viewport");
const { renderer } = createRenderer(canvas);
const { camera, controls, applyPreset: applyCameraPreset, update: updateCamera } = createCamera(canvas);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x141618, 6, 14);
addLighting(scene);

scene.add(createEnvironment());
scene.add(createWorkbench());
scene.add(createEBox());

const placedRoot = new THREE.Group();
placedRoot.name = "Betriebsmittel";
scene.add(placedRoot);

const wiring = createWiringLayer({ canvas, camera, scene, controls });
scene.add(wiring.group);

const takeoff = createTakeoff({
  wiring,
  getPlacedItems() {
    const items = [];
    placedRoot.traverse((o) => {
      if (o.userData?.placed) items.push(o);
    });
    return items;
  },
});

getCatalog();

createInteraction(canvas, camera, scene);

let selection = null;
let uvIsolate = null;
const placement = createPlacementController({
  canvas,
  camera,
  scene,
  placedRoot,
  controls,
  getSelection: () => selection,
  getUvView: () => uvIsolate,
});

selection = createSelectionController({
  canvas,
  camera,
  scene,
  placedRoot,
  placement,
  controls,
  getUvView: () => uvIsolate,
});

const terminalSelection = createTerminalSelection({
  canvas,
  camera,
  placedRoot,
  getUvView: () => uvIsolate,
  wiring,
  controls,
});

/** Client-seitiger Graph-Check + Verschnitt (UI / Konsole). */
function runCircuitCheck(options = {}) {
  const components = collectPlacedComponents(placedRoot);
  const wires = collectKeyedWires(wiring.wires);
  const keys = wires.flatMap((w) => [w.fromKey, w.toKey]);
  const terminalWorldPositions = collectTerminalWorldPositions(placedRoot, keys);
  const result = validateCircuit({
    components,
    wires,
    terminalWorldPositions,
    requiredConnections: options.requiredConnections,
    forbiddenConnections: options.forbiddenConnections,
  });
  const summary = formatCircuitCheckSummary(result);
  setState({
    circuitCheckResult: result,
    circuitCheckSummary: summary,
    wiringFeedback:
      state.mode === "verdrahtung" ? summary : state.wiringFeedback,
    placementFeedback:
      state.mode === "aufmass" || state.mode === "betriebsmittel"
        ? summary
        : state.placementFeedback,
  });
  return result;
}

/** Duspol-Messwert aus aktuellen Spitzen + Schaltung aktualisieren. */
function refreshDuspol() {
  const components = collectPlacedComponents(placedRoot);
  const wires = collectKeyedWires(wiring.wires);
  const reading = measureBetweenTips(
    components,
    wires,
    state.duspolTip1Key,
    state.duspolTip2Key,
  );
  const prev = state.duspolReading;
  const same =
    prev &&
    prev.label === reading.label &&
    prev.detail === reading.detail &&
    prev.tip1Key === reading.tip1Key &&
    prev.tip2Key === reading.tip2Key &&
    prev.volts === reading.volts;
  if (!same) setState({ duspolReading: reading });
  return reading;
}

/** Aktives Pilot-Szenario gegen den 3D-Aufbau prüfen. */
function evaluateActiveScenario() {
  const scenario = getScenario(state.activeScenarioId);
  if (!scenario) {
    const empty = {
      scenarioId: null,
      passed: false,
      hits: [],
      errors: [
        {
          kind: "rule",
          ok: false,
          label: "Kein Szenario gewählt",
          detail: "Bitte eines der 5 Pilot-Szenarien auswählen",
        },
      ],
      warnings: [],
      waste: { wires: [], baseLengthMm: 0, wasteMm: 0, totalWithWasteMm: 0, wastePercent: 0 },
      circuit: null,
      summary: "Kein Szenario gewählt",
      faultStatus: "none",
    };
    setState({ scenarioEvalResult: empty, scenarioEvalSummary: empty.summary });
    return empty;
  }
  const components = collectPlacedComponents(placedRoot);
  const wires = collectKeyedWires(wiring.wires);
  const keys = wires.flatMap((w) => [w.fromKey, w.toKey]);
  const terminalWorldPositions = collectTerminalWorldPositions(placedRoot, keys);
  const result = evaluateScenario(scenario, components, wires, {
    terminalWorldPositions,
  });
  setState({
    scenarioEvalResult: result,
    scenarioEvalSummary: result.summary,
    circuitCheckResult: result.circuit,
    circuitCheckSummary: formatCircuitCheckSummary(result.circuit),
  });
  return result;
}

const importedPlans = [];
/** @type {'live' | string} */
let activePlanId = "live-aufbau";
let cachedLivePlan = null;

function captureLive() {
  cachedLivePlan = capturePlanFromScene(placedRoot, wiring);
  return cachedLivePlan;
}

const plansApi = {
  listPlans() {
    const live = cachedLivePlan || {
      id: "live-aufbau",
      planNr: "LIVE",
      title: "Aufbauplan — Live aus 3D-Aufbau",
      live: true,
    };
    return [live, ...BUILTIN_PLANS, ...importedPlans];
  },
  getPlan(id) {
    if (id === "live-aufbau") return captureLive();
    return [...BUILTIN_PLANS, ...importedPlans].find((p) => p.id === id) || getPlan(id);
  },
  getActivePlan() {
    if (activePlanId === "live-aufbau") return captureLive();
    return plansApi.getPlan(activePlanId) || captureLive();
  },
  setActivePlan(plan) {
    activePlanId = plan?.id || "live-aufbau";
    if (activePlanId === "live-aufbau") captureLive();
  },
  /** Re-read 3D scene into the live plan document. */
  refreshLive() {
    return captureLive();
  },
  isLive() {
    return activePlanId === "live-aufbau";
  },
  registerPlan(plan) {
    if (!importedPlans.some((p) => p.id === plan.id)) importedPlans.push(plan);
  },
  build(plan) {
    return buildPlanInScene(plan, placedRoot);
  },
  renderAufbau: renderAufbauplanSvg,
  renderStromlauf: renderStromlaufplanSvg,
  renderKlemmen: renderKlemmenlisteHtml,
  exportJson: exportPlanJson,
  importJson: parsePlanJson,
};

captureLive();

uvIsolate = createUvIsolate({ scene, placedRoot });

function syncUvButton() {
  const button = document.querySelector('[data-preset="uv"]');
  if (!button) return;
  const on = uvIsolate.hasBoard();
  button.disabled = !on;
  button.title = on ? "Unterverteilung vor dem Kasten zeigen" : "Keine Unterverteilung platziert";
  if (!on) button.classList.remove("active");
}

function applyPreset(id, opts) {
  if (id === "uv") {
    if (!uvIsolate.enter()) return false;
    applyCameraPreset(id, opts);
    syncUvButton();
    return true;
  }
  if (!cameraPresets[id]) return false;
  uvIsolate.leave();
  applyCameraPreset(id, opts);
  syncUvButton();
  return true;
}

bindUi({
  applyPreset,
  takeoff,
  selection,
  plansApi,
  runCircuitCheck,
  refreshDuspol,
  evaluateActiveScenario,
  scenarios: PILOT_SCENARIOS,
});

window.addEventListener(
  "keydown",
  (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    const camMap = { 1: "gesamt", 2: "uv", 3: "draufsicht", 4: "draufsicht" };
    const id = camMap[event.key];
    if (!id) return;
    event.stopImmediatePropagation();
    applyPreset(id);
  },
  true,
);

let pointerDown = null;
canvas.addEventListener("pointerdown", (event) => {
  canvas.classList.add("is-dragging");
  pointerDown = { x: event.clientX, y: event.clientY, t: performance.now() };
  controls._didOrbit = false;
});
window.addEventListener("pointerup", (event) => {
  canvas.classList.remove("is-dragging");
  if (pointerDown) {
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    controls._didOrbit = Math.hypot(dx, dy) > 6;
  }
  pointerDown = null;
});

const clock = new THREE.Clock();
function tick() {
  const dt = clock.getDelta();
  if (uvIsolate.update() === "lost") applyPreset("gesamt");
  syncUvButton();
  updateCamera(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

tick();

window.__pruefwand = {
  THREE,
  scene,
  camera,
  controls,
  applyPreset,
  takeoff,
  wiring,
  placedRoot,
  selection,
  terminalSelection,
  attachTerminalHandles,
  syncTerminalHandlesOnPlaced,
  getTerminalWorldPosition,
  terminalKey,
  validateCircuit,
  runCircuitCheck,
  formatCircuitCheckSummary,
  refreshDuspol,
  evaluateActiveScenario,
  measureBetweenTips,
  PILOT_SCENARIOS,
  collectPlacedComponents: () => collectPlacedComponents(placedRoot),
  plansApi,
  state,
  setState,
  uvView: uvIsolate,
};
