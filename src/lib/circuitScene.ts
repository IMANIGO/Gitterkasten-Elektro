import type { Object3D } from "three";
import { getComponentDefinition } from "../data/components.ts";
import type { PlacedComponent, WireSegment } from "../types/electrical.ts";
import {
  ensureInstanceId,
  getTerminalWorldPosition,
  parseTerminalKey,
  toPlacedComponent,
} from "./terminalUtils.ts";

function findParentHousingId(object: Object3D): string | null {
  let parent: Object3D | null = object.parent;
  while (parent) {
    if (
      parent.userData?.kind === "distributionBoard" ||
      parent.userData?.container
    ) {
      return ensureInstanceId(parent);
    }
    parent = parent.parent;
  }
  return null;
}

/**
 * Sammelt platzierte Bauteile inkl. housingId (übergeordnete UV / Gehäuse).
 */
export function collectPlacedComponents(placedRoot: Object3D): PlacedComponent[] {
  const devices: Object3D[] = [];
  placedRoot.traverse((o) => {
    if (!o.userData) return;
    if (o.userData.ghost || o.userData.terminalHandles) return;
    const catalogId = o.userData.catalogId || o.userData.id;
    if (!catalogId) return;
    if (
      o.userData.placed ||
      o.userData.kind === "dinDevice" ||
      o.userData.kind === "terminal" ||
      o.userData.kind === "surfaceDevice" ||
      o.userData.kind === "distributionBoard"
    ) {
      if (
        getComponentDefinition(catalogId) ||
        o.userData.kind === "distributionBoard"
      ) {
        devices.push(o);
      }
    }
  });

  return devices.map((object) => {
    const base = toPlacedComponent(object);
    const housingId =
      (object.userData?.housingId as string) || findParentHousingId(object);
    const lengthMm =
      object.userData?.widthMm != null
        ? Number(object.userData.widthMm)
        : object.userData?.te != null
          ? Number(object.userData.te) * 18
          : null;

    if (base) {
      return { ...base, housingId, lengthMm: lengthMm ?? base.lengthMm ?? null };
    }

    return {
      instanceId: ensureInstanceId(object),
      definitionId: object.userData?.catalogId || object.userData?.id || "unknown",
      position: [object.position.x, object.position.y, object.position.z] as [
        number,
        number,
        number,
      ],
      isEnergized: Boolean(object.userData?.isEnergized),
      isPressed: Boolean(object.userData?.isPressed),
      housingId,
      lengthMm,
    };
  });
}

export function findObjectByInstanceId(
  root: Object3D,
  instanceId: string,
): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((o) => {
    if (found) return;
    if (o.userData?.instanceId === instanceId) found = o;
  });
  return found;
}

/**
 * Leitungen mit fromKey/toKey aus dem Wiring-Layer
 * (Flächen-Leitungen ohne Keys werden übersprungen).
 */
export function collectKeyedWires(
  wiringRuns: Array<{
    id: string | number;
    fromKey?: string | null;
    toKey?: string | null;
    lengthMm?: number;
  }>,
): WireSegment[] {
  const out: WireSegment[] = [];
  for (const run of wiringRuns || []) {
    if (!run.fromKey || !run.toKey) continue;
    out.push({
      id: String(run.id),
      fromKey: run.fromKey,
      toKey: run.toKey,
      color: "#888",
      lengthMm: run.lengthMm || 0,
    });
  }
  return out;
}

/** Weltpositionen aller bekannten Klemmen-Keys (für Verschnitt-Basis). */
export function collectTerminalWorldPositions(
  placedRoot: Object3D,
  keys: string[],
): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const key of keys) {
    const parsed = parseTerminalKey(key);
    if (!parsed) continue;
    const object = findObjectByInstanceId(placedRoot, parsed.instanceId);
    if (!object) continue;
    const def = getComponentDefinition(
      object.userData?.catalogId ||
        object.userData?.definitionId ||
        object.userData?.id,
    );
    const term = def?.terminals.find((t) => t.id === parsed.terminalId);
    if (!term) continue;
    const world = getTerminalWorldPosition(object, term);
    out[key] = [world.x, world.y, world.z];
  }
  return out;
}
