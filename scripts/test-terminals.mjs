/**
 * Smoke-Test: Klemmen-Typen, Keys, Weltposition, Handles.
 */
import assert from "node:assert/strict";
import * as THREE from "three";
import { COMPONENT_DEFINITIONS, getComponentDefinition } from "../src/data/components.ts";
import {
  attachTerminalHandles,
  getTerminalWorldPosition,
  parseTerminalKey,
  terminalKey,
} from "../src/lib/terminalUtils.ts";

const required = [
  "ls-1p",
  "ls-3p",
  "fi-4p",
  "fils-1p",
  "schuetz-3p",
  "taster",
  "schalter",
  "steckdose",
  "leuchte",
  "cee-16a",
  "abzweigdose",
  "schalter-serie",
  "reihenklemme-l",
  "reihenklemme-n",
  "reihenklemme-pe",
];

for (const id of required) {
  const def = getComponentDefinition(id);
  assert.ok(def, `Definition fehlt: ${id}`);
  assert.ok(def.terminals.length > 0, `${id} ohne Klemmen`);
  for (const term of def.terminals) {
    assert.equal(term.localPos.length, 3);
    assert.ok(term.id && term.label && term.role);
  }
}

const key = terminalKey("cmp-1", "1");
assert.equal(key, "cmp-1:1");
assert.deepEqual(parseTerminalKey(key), {
  instanceId: "cmp-1",
  terminalId: "1",
  key: "cmp-1:1",
});
assert.equal(parseTerminalKey("bad"), null);

const def = getComponentDefinition("ls-1p");
const root = new THREE.Group();
root.position.set(1, 2, 3);
root.userData = { catalogId: "ls-1p", placed: true };
const handles = attachTerminalHandles(root, def);
assert.ok(handles);
assert.equal(handles.children.length, def.terminals.length);

const world = getTerminalWorldPosition(root, def.terminals[0]);
assert.ok(Number.isFinite(world.x));
assert.ok(Math.abs(world.x - (1 + def.terminals[0].localPos[0])) < 1e-9);
assert.ok(Math.abs(world.y - (2 + def.terminals[0].localPos[1])) < 1e-9);
assert.ok(Math.abs(world.z - (3 + def.terminals[0].localPos[2])) < 1e-9);

const handle = handles.children[0];
assert.equal(handle.userData.terminalKey, terminalKey(root.userData.instanceId, def.terminals[0].id));
assert.ok(handle.userData.isTerminalHandle);

console.log(
  `OK · ${COMPONENT_DEFINITIONS.length} Bauteil-Definitionen · Keys & Weltposition geprüft`,
);
