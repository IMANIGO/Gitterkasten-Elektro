/**
 * Unit-Test: 2-Pol-Duspol — 400 V / 230 V / 0 V / OL / Durchgang.
 */
import assert from "node:assert/strict";
import { measureBetweenTips } from "../src/lib/voltageSim.ts";

const l1 = {
  instanceId: "kl-l1",
  definitionId: "reihenklemme-l",
  position: [0, 0, 0],
  isEnergized: true,
  isPressed: false,
};
const l2 = {
  instanceId: "kl-l2",
  definitionId: "reihenklemme-l",
  position: [0.01, 0, 0],
  isEnergized: true,
  isPressed: false,
};
const n = {
  instanceId: "kl-n",
  definitionId: "reihenklemme-n",
  position: [0.02, 0, 0],
  isEnergized: true,
  isPressed: false,
};
const sock = {
  instanceId: "sock",
  definitionId: "steckdose",
  position: [0.3, 0, 0],
  isEnergized: false,
  isPressed: false,
};
const sw = {
  instanceId: "sw1",
  definitionId: "schalter-aus",
  position: [0.2, 0, 0],
  isEnergized: true,
  isPressed: true, // Aus-Schalter geschlossen
};

const components = [l1, l2, n, sock, sw];
const wires = [
  { fromKey: "kl-l1:deck-low", toKey: "sw1:L" },
  { fromKey: "sw1:1", toKey: "sock:L" },
  { fromKey: "kl-n:deck-low", toKey: "sock:N" },
];

// L1 ↔ L2 = 400 V
const v400 = measureBetweenTips(
  components,
  [],
  "kl-l1:deck-low",
  "kl-l2:deck-low",
);
assert.equal(v400.volts, 400, `erwartet 400 V, got ${v400.label}`);
assert.equal(v400.kind, "voltage");

// L1 ↔ N = 230 V
const v230 = measureBetweenTips(
  components,
  [],
  "kl-l1:deck-high",
  "kl-n:deck-low",
);
assert.equal(v230.volts, 230, `erwartet 230 V, got ${v230.label}`);

// Durchgang N-Klemme unten↔oben
const cont = measureBetweenTips(
  components,
  [],
  "kl-n:deck-low",
  "kl-n:deck-high",
);
assert.equal(cont.continuity, true);
assert.equal(cont.volts, 0);

// OL ohne Verbindung / ohne Potential
const ol = measureBetweenTips(components, [], "sock:PE", "sw1:L");
assert.equal(ol.kind, "open");
assert.equal(ol.label, "OL");

// Steckdose L unter Spannung wenn Schalter zu
const sockL = measureBetweenTips(
  components,
  wires,
  "sock:L",
  "kl-n:deck-low",
);
assert.equal(sockL.volts, 230, `Steckdose L↔N erwartet 230 V, got ${sockL.label}`);

// Schalter offen → OL / kein 230 an Last
const swOpen = { ...sw, isPressed: false };
const off = measureBetweenTips(
  [l1, l2, n, sock, swOpen],
  wires,
  "sock:L",
  "kl-n:deck-low",
);
assert.ok(
  off.volts !== 230,
  `bei offenem Schalter keine 230 V erwartet, got ${off.label}`,
);

console.log("test-duspol: ok");
