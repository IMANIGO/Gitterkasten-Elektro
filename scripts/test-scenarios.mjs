/**
 * Unit-Test: 5 Pilot-Szenarien + Auswertung Treffer/Fehler/Verschnitt.
 */
import assert from "node:assert/strict";
import {
  evaluateScenario,
  getScenario,
  PILOT_SCENARIOS,
} from "../src/lib/scenarios.ts";

assert.equal(PILOT_SCENARIOS.length, 5);
assert.ok(getScenario("gp1-ausschaltung-steckdose"));
assert.ok(getScenario("fault-wendeschuetz")?.hiddenFault);

const sw = {
  instanceId: "sw-a",
  definitionId: "schalter-aus",
  position: [0, 0, 0],
  isEnergized: true,
  isPressed: true,
};
const sock = {
  instanceId: "ssd-1",
  definitionId: "steckdose",
  position: [0.4, 0, 0],
  isEnergized: false,
  isPressed: false,
};
const kn = {
  instanceId: "n1",
  definitionId: "reihenklemme-n",
  position: [0.1, 0, 0],
  isEnergized: true,
  isPressed: false,
};
const kpe = {
  instanceId: "pe1",
  definitionId: "reihenklemme-pe",
  position: [0.12, 0, 0],
  isEnergized: true,
  isPressed: false,
};

const empty = evaluateScenario(
  getScenario("gp1-ausschaltung-steckdose"),
  [],
  [],
);
assert.equal(empty.passed, false);
assert.ok(empty.errors.length >= 2);

const wired = evaluateScenario(
  getScenario("gp1-ausschaltung-steckdose"),
  [sw, sock, kn, kpe],
  [
    { id: "w1", fromKey: "sw-a:1", toKey: "ssd-1:L", lengthMm: 120 },
    { id: "w2", fromKey: "n1:deck-low", toKey: "ssd-1:N", lengthMm: 100 },
    { id: "w3", fromKey: "pe1:deck-low", toKey: "ssd-1:PE", lengthMm: 100 },
  ],
);
assert.equal(wired.passed, true, wired.summary);
assert.ok(wired.hits.length >= 3);
assert.ok(wired.waste.totalWithWasteMm > 0);

const uv = evaluateScenario(
  getScenario("gp1-uv-fi-ls"),
  [
    {
      instanceId: "uv1",
      definitionId: "uv-3reihen",
      position: [0, 0, 0],
      isEnergized: true,
      isPressed: false,
    },
    {
      instanceId: "fi1",
      definitionId: "fi-4p",
      position: [0, 0.1, 0],
      isEnergized: true,
      isPressed: false,
      housingId: "uv1",
    },
    {
      instanceId: "ls1",
      definitionId: "ls-1p",
      position: [0.1, 0.1, 0],
      isEnergized: true,
      isPressed: false,
      housingId: "uv1",
    },
  ],
  [{ id: "f", fromKey: "fi1:2", toKey: "ls1:1", lengthMm: 40 }],
);
assert.equal(uv.passed, true, uv.summary);

const fault = evaluateScenario(getScenario("fault-wendeschuetz"), [], []);
assert.equal(fault.passed, false);
assert.equal(fault.faultStatus, "open");

console.log("test-scenarios: ok");
