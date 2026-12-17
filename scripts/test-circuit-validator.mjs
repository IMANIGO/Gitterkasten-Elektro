/**
 * Unit-Test: Graph-Check, Housing, Verschnitt-Formel.
 */
import assert from "node:assert/strict";
import {
  areInDifferentHousings,
  computeWireWaste,
  DEFAULT_HOUSING_ID,
  formatCircuitCheckSummary,
  resolveHousingInfo,
  STRIP_AND_CLAMP_MM,
  validateCircuit,
  WIRE_ROUTING_FACTOR,
} from "../src/lib/circuitValidator.ts";
import { getComponentDefinition } from "../src/data/components.ts";

const lsA = {
  instanceId: "ls-a",
  definitionId: "ls-1p",
  position: [0, 0, 0],
  isEnergized: true,
  isPressed: false,
  housingId: "uv-1",
  lengthMm: 18,
};
const lsB = {
  instanceId: "ls-b",
  definitionId: "ls-1p",
  position: [0.2, 0, 0],
  isEnergized: true,
  isPressed: false,
  housingId: "box-2",
  lengthMm: 18,
};
const socket = {
  instanceId: "sock-1",
  definitionId: "steckdose",
  position: [0.5, 0, 0],
  isEnergized: false,
  isPressed: false,
  housingId: "box-2",
};
const all = [lsA, lsB, socket];

const housingA = resolveHousingInfo(lsA, getComponentDefinition("ls-1p"), all);
assert.equal(housingA.housingId, "uv-1");
assert.equal(housingA.source, "explicit");

assert.equal(areInDifferentHousings(lsA, lsB, all), true);
assert.equal(areInDifferentHousings(lsB, socket, all), false);

const lone = {
  instanceId: "lone",
  definitionId: "ls-1p",
  position: [0, 0, 0],
  isEnergized: false,
  isPressed: false,
};
const fallback = resolveHousingInfo(lone, getComponentDefinition("ls-1p"), [lone]);
assert.equal(fallback.housingId, DEFAULT_HOUSING_ID);
assert.equal(fallback.source, "default");

// Verschnitt-Formel
const wire = {
  id: "w1",
  fromKey: "ls-a:1",
  toKey: "ls-b:1",
  lengthMm: 100,
};
const waste = computeWireWaste(wire, all);
assert.equal(waste.baseLengthMm, 100);
assert.equal(waste.differentHousings, true);
// 30 + 2.5*(18+18) + 2.5*(housingA+housingB)
const expectedWaste =
  STRIP_AND_CLAMP_MM +
  2.5 * (18 + 18) +
  2.5 * (waste.startHousingLengthMm + waste.endHousingLengthMm);
assert.ok(Math.abs(waste.wasteMm - expectedWaste) < 0.2);
assert.ok(Math.abs(waste.totalWithWasteMm - (100 + waste.wasteMm)) < 0.2);
assert.ok(
  Math.abs(waste.wastePercent - (waste.wasteMm / waste.totalWithWasteMm) * 100) < 0.2,
);

// Kurzschluss Phase ↔ Neutral
const shortResult = validateCircuit({
  components: [lsA, socket],
  wires: [
    { id: "s1", fromKey: "ls-a:1", toKey: "sock-1:L", lengthMm: 50 },
    { id: "s2", fromKey: "ls-a:1", toKey: "sock-1:N", lengthMm: 50 },
  ],
});
assert.equal(shortResult.passed, false);
assert.ok(
  shortResult.errors.some((e) => e.code === "SHORT_PHASE_NEUTRAL"),
  "erwartet SHORT_PHASE_NEUTRAL",
);

// Pflichtverbindung fehlt
const missing = validateCircuit({
  components: [lsA, lsB],
  wires: [],
  requiredConnections: [{ fromKey: "ls-a:1", toKey: "ls-b:2", label: "Test" }],
});
assert.equal(missing.passed, false);
assert.ok(missing.errors.some((e) => e.code === "REQUIRED_MISSING"));

// Passende Verbindung
const ok = validateCircuit({
  components: [lsA, lsB],
  wires: [{ id: "ok1", fromKey: "ls-a:2", toKey: "ls-b:1", lengthMm: 80 }],
  requiredConnections: [{ fromKey: "ls-a:2", toKey: "ls-b:1" }],
});
assert.equal(ok.passed, true);
assert.ok(ok.waste.totalWithWasteMm > ok.waste.baseLengthMm);
assert.match(formatCircuitCheckSummary(ok), /^PASS/);

assert.equal(WIRE_ROUTING_FACTOR, 1.2);

console.log(
  `OK · Housing/Verschnitt/Kurzschluss/required · ${formatCircuitCheckSummary(ok)}`,
);
