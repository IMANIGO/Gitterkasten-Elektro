import * as THREE from "three";
import { getComponentDefinition } from "../data/components.ts";
import type {
  ComponentDefinition,
  PlacedComponent,
  TerminalRef,
  TerminalSpec,
} from "../types/electrical.ts";

const MM = 0.001;

const HOVER_COLOR = 0xe8b84a;
const SELECT_COLOR = 0x3d8bfd;
const IDLE_COLOR = 0xf2f0ea;
const IDLE_EMISSIVE = 0x222428;

let instanceSeq = 0;

/** Eindeutiger Klemmen-Key: `${instanceId}:${terminalId}` */
export function terminalKey(instanceId: string, terminalId: string): string {
  return `${instanceId}:${terminalId}`;
}

export function parseTerminalKey(key: string | null | undefined): TerminalRef | null {
  if (!key || typeof key !== "string") return null;
  const idx = key.indexOf(":");
  if (idx <= 0 || idx === key.length - 1) return null;
  const instanceId = key.slice(0, idx);
  const terminalId = key.slice(idx + 1);
  if (!instanceId || !terminalId) return null;
  return { instanceId, terminalId, key };
}

export function nextInstanceId(prefix = "cmp"): string {
  instanceSeq += 1;
  return `${prefix}-${instanceSeq}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Weltposition einer Klemme aus Bauteil-Objekt + TerminalSpec.
 * Nutzt die lokale Matrix des Three.js-Objekts.
 */
export function getTerminalWorldPosition(
  object: THREE.Object3D,
  terminal: TerminalSpec | [number, number, number],
  target: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  const local = Array.isArray(terminal)
    ? terminal
    : terminal.localPos;
  target.set(local[0], local[1], local[2]);
  object.updateWorldMatrix(true, false);
  return target.applyMatrix4(object.matrixWorld);
}

export function getTerminalWorldPositionByIds(
  object: THREE.Object3D,
  definitionId: string,
  terminalId: string,
  target?: THREE.Vector3,
): THREE.Vector3 | null {
  const def = getComponentDefinition(definitionId);
  const terminal = def?.terminals.find((t) => t.id === terminalId);
  if (!terminal) return null;
  return getTerminalWorldPosition(object, terminal, target);
}

export function ensureInstanceId(object: THREE.Object3D): string {
  if (object.userData?.instanceId) return object.userData.instanceId as string;
  const id = nextInstanceId(object.userData?.catalogId || "cmp");
  object.userData.instanceId = id;
  return id;
}

export function toPlacedComponent(object: THREE.Object3D): PlacedComponent | null {
  const definitionId = object.userData?.catalogId || object.userData?.id;
  if (!definitionId) return null;
  const instanceId = ensureInstanceId(object);
  const p = object.position;
  return {
    instanceId,
    definitionId,
    position: [p.x, p.y, p.z],
    isEnergized: Boolean(object.userData?.isEnergized),
    isPressed: Boolean(object.userData?.isPressed),
  };
}

function handleMaterial(kind: "idle" | "hover" | "selected"): THREE.MeshStandardMaterial {
  // depthTest aus: Handles bleiben über Gehäuse sichtbar und pickbar
  const base = {
    roughness: 0.35,
    metalness: 0.12,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  };
  if (kind === "hover") {
    return new THREE.MeshStandardMaterial({
      ...base,
      color: HOVER_COLOR,
      emissive: HOVER_COLOR,
      emissiveIntensity: 1.05,
      opacity: 0.98,
    });
  }
  if (kind === "selected") {
    return new THREE.MeshStandardMaterial({
      ...base,
      color: SELECT_COLOR,
      emissive: SELECT_COLOR,
      emissiveIntensity: 1.15,
      opacity: 1,
    });
  }
  return new THREE.MeshStandardMaterial({
    ...base,
    color: IDLE_COLOR,
    emissive: IDLE_EMISSIVE,
    emissiveIntensity: 0.45,
    roughness: 0.45,
    metalness: 0.08,
    opacity: 0.88,
  });
}

/**
 * Sichtbare, pickbare Klemmen-Handles am Bauteil.
 * userData.terminalKey = `${instanceId}:${terminalId}`
 */
export function attachTerminalHandles(
  object: THREE.Object3D,
  definition?: ComponentDefinition | null,
): THREE.Group | null {
  const def =
    definition ||
    getComponentDefinition(object.userData?.catalogId || object.userData?.id);
  if (!def?.terminals?.length) return null;

  const instanceId = ensureInstanceId(object);
  object.userData.definitionId = def.id;

  const existing = object.getObjectByName("terminal-handles");
  if (existing) {
    // Bereits vorhanden und zur gleichen Instanz → nicht neu erzeugen
    // (verhindert Hover-Flackern und kaputte Material-Referenzen beim Pick).
    if (existing.userData?.instanceId === instanceId) {
      object.userData.hasTerminalHandles = true;
      return existing as THREE.Group;
    }
    existing.removeFromParent();
  }

  const group = new THREE.Group();
  group.name = "terminal-handles";
  group.userData = { terminalHandles: true, instanceId };
  group.renderOrder = 20;

  // Sichtbare Kugel + etwas größere unsichtbare Pick-Kugel
  const radius = 3.2 * MM;
  const pickRadius = 5.5 * MM;
  for (const terminal of def.terminals) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 14, 12),
      handleMaterial("idle"),
    );
    mesh.position.set(
      terminal.localPos[0],
      terminal.localPos[1],
      terminal.localPos[2],
    );
    mesh.name = `terminal:${terminal.id}`;
    mesh.renderOrder = 21;
    const key = terminalKey(instanceId, terminal.id);
    mesh.userData = {
      pickable: true,
      isTerminalHandle: true,
      terminalKey: key,
      instanceId,
      terminalId: terminal.id,
      terminalLabel: terminal.label,
      role: terminal.role,
      definitionId: def.id,
    };

    const pick = new THREE.Mesh(
      new THREE.SphereGeometry(pickRadius, 10, 8),
      new THREE.MeshBasicMaterial({
        visible: false,
        depthTest: false,
        depthWrite: false,
      }),
    );
    pick.name = `terminal-pick:${terminal.id}`;
    pick.renderOrder = 22;
    // Kein isTerminalHandle: findTerminalHandleRoot steigt zum sichtbaren Mesh auf
    pick.userData = {
      isTerminalPickProxy: true,
      terminalKey: key,
      instanceId,
      terminalId: terminal.id,
    };
    mesh.add(pick);
    group.add(mesh);
  }

  object.add(group);
  object.userData.hasTerminalHandles = true;
  return group;
}

export function findTerminalHandleRoot(
  object: THREE.Object3D | null | undefined,
): THREE.Object3D | null {
  let current: THREE.Object3D | null | undefined = object;
  while (current) {
    if (current.userData?.isTerminalHandle) return current;
    current = current.parent;
  }
  return null;
}

export function setTerminalHandleFeedback(
  handle: THREE.Object3D | null | undefined,
  kind: "idle" | "hover" | "selected",
): void {
  if (!handle || !(handle as THREE.Mesh).isMesh) return;
  const mesh = handle as THREE.Mesh;
  if (mesh.userData._feedbackKind === kind) return;
  if (mesh.material && "dispose" in mesh.material) {
    (mesh.material as THREE.Material).dispose();
  }
  mesh.material = handleMaterial(kind);
  mesh.userData._feedbackKind = kind;
  // leichter Scale-Puls für Sichtbarkeit
  const scale = kind === "idle" ? 1 : kind === "hover" ? 1.35 : 1.55;
  mesh.scale.setScalar(scale);
}

/**
 * Alle Terminal-Handles unter einem Root (z. B. placedRoot) zurücksetzen,
 * außer dem ausgewählten Key.
 */
export function resetTerminalFeedback(
  root: THREE.Object3D,
  selectedKey: string | null = null,
  hoveredKey: string | null = null,
): void {
  root.traverse((child) => {
    if (!child.userData?.isTerminalHandle) return;
    const key = child.userData.terminalKey as string;
    if (key === selectedKey) setTerminalHandleFeedback(child, "selected");
    else if (key === hoveredKey) setTerminalHandleFeedback(child, "hover");
    else setTerminalHandleFeedback(child, "idle");
  });
}

export function listTerminalHandles(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((child) => {
    if (child.userData?.isTerminalHandle) out.push(child);
  });
  return out;
}

/**
 * Hängt Handles an alle platzierten Bauteile, die eine Definition haben.
 */
export function syncTerminalHandlesOnPlaced(root: THREE.Object3D): number {
  let count = 0;
  const devices: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!o.userData) return;
    if (o.userData.ghost || o.userData.terminalHandles) return;
    const catalogId = o.userData.catalogId || o.userData.id;
    if (!catalogId) return;
    if (
      o.userData.placed ||
      o.userData.kind === "dinDevice" ||
      o.userData.kind === "terminal" ||
      o.userData.kind === "surfaceDevice"
    ) {
      if (getComponentDefinition(catalogId)) devices.push(o);
    }
  });
  for (const device of devices) {
    if (attachTerminalHandles(device)) count += 1;
  }
  return count;
}
