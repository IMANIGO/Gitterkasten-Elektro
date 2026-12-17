/**
 * Leitungseinführungen & 90°-Policy.
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  entryPolicyFor,
  ensureCableEntries,
  cycleEntryCount,
  setEntrySide,
  rotateDevice90,
  routeViaEntries,
} from "../src/wiring/cableEntries.js";
import { getComponentDefinition } from "../src/data/components.ts";

const uv = entryPolicyFor("uv-3reihen");
assert.deepEqual(uv.allowed, ["bottom"]);
assert.equal(uv.canRotate90, false);

const schuko = entryPolicyFor("steckdose");
assert.deepEqual(schuko.allowed, ["top", "bottom"]);
assert.equal(schuko.canRotate90, true);

const dose = entryPolicyFor("abzweigdose");
assert.deepEqual(dose.allowed, ["top", "bottom", "left", "right"]);
assert.equal(dose.maxPerSide, 3);
assert.equal(dose.multi, true);

const allg = entryPolicyFor("cee-16a");
assert.deepEqual(allg.allowed, ["top", "bottom", "left", "right"]);
assert.equal(allg.canRotate90, false);

const outlet = new THREE.Group();
outlet.userData = {
  catalogId: "steckdose",
  kind: "surfaceDevice",
  widthMm: 80,
  heightMm: 80,
  depthMm: 45,
  placed: true,
};
const e1 = ensureCableEntries(outlet);
assert.deepEqual(e1.sides, ["bottom"]);
setEntrySide(outlet, "top", true);
assert.deepEqual(ensureCableEntries(outlet).sides, ["top"]);
rotateDevice90(outlet);
assert.equal(ensureCableEntries(outlet).rotation90, 1);

const box = new THREE.Group();
box.userData = {
  catalogId: "abzweigdose",
  kind: "junctionBox",
  widthMm: 85,
  heightMm: 85,
  depthMm: 40,
  placed: true,
};
ensureCableEntries(box);
cycleEntryCount(box, "left");
cycleEntryCount(box, "left");
const counts = ensureCableEntries(box).counts;
assert.equal(counts.left, 2);
assert.ok(ensureCableEntries(box).sides.includes("left"));

const a = new THREE.Group();
a.position.set(0, 1, 0.5);
a.userData = { ...outlet.userData, catalogId: "schalter" };
ensureCableEntries(a);
const b = new THREE.Group();
b.position.set(0.2, 1, 0.5);
b.userData = { ...outlet.userData };
ensureCableEntries(b);
const path = routeViaEntries(
  a,
  new THREE.Vector3(0, 1, 0.52),
  b,
  new THREE.Vector3(0.2, 1, 0.52),
);
assert.ok(path.length >= 3);

for (const id of ["steckdose", "schalter", "taster", "leuchte", "cee-16a", "abzweigdose"]) {
  const def = getComponentDefinition(id);
  assert.ok(def, `Definition fehlt: ${id}`);
  assert.ok(def.terminals.length >= 2, `${id} braucht Klemmen`);
}

console.log("OK · cable entries, 90° rotate, Schuko/Schalter/Leuchte terminals");
