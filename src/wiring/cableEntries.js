import * as THREE from "three";
import { MM } from "../units.js";

/** @typedef {"top" | "bottom" | "left" | "right"} EntrySide */

export const ENTRY_SIDES = /** @type {const} */ (["top", "bottom", "left", "right"]);

const SIDE_LABEL = {
  top: "oben",
  bottom: "unten",
  left: "links",
  right: "rechts",
};

/** Schalter, Taster, Leuchten, Schukos: nur oben/unten + 90°-Drehung. */
const TOP_BOTTOM_ROTATE_IDS = new Set([
  "steckdose",
  "schalter",
  "schalter-aus",
  "schalter-kreuz",
  "schalter-aus-2p",
  "schalter-serie",
  "dimmer",
  "stromstoss",
  "daemmerung",
  "taster",
  "taster-leucht",
  "leuchte",
]);

/**
 * Regeln für Leitungseinführungen je Bauteilklasse.
 * - UV: nur unten
 * - Abzweigdose: alle 4 Seiten, max. 3 pro Seite
 * - Schalter/Taster/Leuchte/Schuko: nur oben/unten + 90°-Drehung
 * - übrige AP-/Allgemein: oben/unten/links/rechts frei
 */
export function entryPolicyFor(objectOrCatalogId) {
  const id =
    typeof objectOrCatalogId === "string"
      ? objectOrCatalogId
      : objectOrCatalogId?.userData?.catalogId ||
        objectOrCatalogId?.userData?.id ||
        "";
  const kind =
    typeof objectOrCatalogId === "object"
      ? objectOrCatalogId?.userData?.kind
      : null;

  if (
    kind === "distributionBoard" ||
    id === "uv-3reihen" ||
    id === "unterverteilung" ||
    String(id).includes("uv-")
  ) {
    return {
      classId: "uv",
      allowed: /** @type {EntrySide[]} */ (["bottom"]),
      maxPerSide: 1,
      multi: false,
      canRotate90: false,
      defaultSides: /** @type {EntrySide[]} */ (["bottom"]),
    };
  }

  if (kind === "junctionBox" || id === "abzweigdose") {
    return {
      classId: "abzweigdose",
      allowed: [...ENTRY_SIDES],
      maxPerSide: 3,
      multi: true,
      canRotate90: false,
      defaultSides: /** @type {EntrySide[]} */ (["bottom"]),
    };
  }

  if (TOP_BOTTOM_ROTATE_IDS.has(id) || String(id).startsWith("serie-")) {
    return {
      classId: "schalter-schuko",
      allowed: /** @type {EntrySide[]} */ (["top", "bottom"]),
      maxPerSide: 1,
      multi: false,
      canRotate90: true,
      defaultSides: /** @type {EntrySide[]} */ (["bottom"]),
    };
  }

  return {
    classId: "allgemein",
    allowed: [...ENTRY_SIDES],
    maxPerSide: 1,
    multi: false,
    canRotate90: false,
    defaultSides: /** @type {EntrySide[]} */ (["bottom"]),
  };
}

export function sideLabel(side) {
  return SIDE_LABEL[side] || side;
}

/**
 * Normalisiert gespeicherte Einführungen.
 * @returns {{ sides: EntrySide[], counts: Record<EntrySide, number>, rotation90: number }}
 */
export function normalizeCableEntries(object) {
  const policy = entryPolicyFor(object);
  const raw = object?.userData?.cableEntries || {};
  let sides = Array.isArray(raw.sides)
    ? raw.sides.filter((s) => policy.allowed.includes(s))
    : [];
  const counts = { top: 0, bottom: 0, left: 0, right: 0 };
  if (raw.counts && typeof raw.counts === "object") {
    for (const side of ENTRY_SIDES) {
      const n = Number(raw.counts[side]) || 0;
      counts[side] = Math.max(0, Math.min(policy.maxPerSide, n));
    }
  }
  if (policy.multi) {
    for (const side of policy.allowed) {
      if (!counts[side] && sides.includes(side)) counts[side] = 1;
    }
    sides = policy.allowed.filter((s) => counts[s] > 0);
    if (!sides.length) {
      for (const d of policy.defaultSides) {
        counts[d] = 1;
        sides.push(d);
      }
    }
  } else {
    if (!sides.length) sides = [...policy.defaultSides];
    sides = sides.filter((s) => policy.allowed.includes(s)).slice(0, 1);
    if (!sides.length) sides = [...policy.defaultSides];
    for (const side of ENTRY_SIDES) counts[side] = 0;
    counts[sides[0]] = 1;
  }

  const rotation90 = policy.canRotate90
    ? (((Number(raw.rotation90) || 0) % 4) + 4) % 4
    : 0;

  return { sides, counts, rotation90 };
}

/** Schreibt Defaults / normalisierte Werte auf das Bauteil. */
export function ensureCableEntries(object) {
  if (!object?.userData) return null;
  const next = normalizeCableEntries(object);
  object.userData.cableEntries = next;
  return next;
}

/**
 * Ein-/Ausschalten einer Seite (Abzweigdose: Zähler; sonst Single-Choice).
 */
export function setEntrySide(object, side, enabledOrCount = true) {
  const policy = entryPolicyFor(object);
  if (!policy.allowed.includes(side)) return ensureCableEntries(object);
  const cur = normalizeCableEntries(object);

  if (policy.multi) {
    let n =
      typeof enabledOrCount === "number"
        ? enabledOrCount
        : enabledOrCount
          ? Math.min(policy.maxPerSide, Math.max(1, cur.counts[side] || 1))
          : 0;
    n = Math.max(0, Math.min(policy.maxPerSide, n));
    cur.counts[side] = n;
    cur.sides = policy.allowed.filter((s) => cur.counts[s] > 0);
    if (!cur.sides.length) {
      cur.counts[policy.defaultSides[0]] = 1;
      cur.sides = [...policy.defaultSides];
    }
  } else {
    cur.sides = [side];
    for (const s of ENTRY_SIDES) cur.counts[s] = 0;
    cur.counts[side] = 1;
  }

  object.userData.cableEntries = cur;
  return cur;
}

export function cycleEntryCount(object, side) {
  const policy = entryPolicyFor(object);
  if (!policy.multi || !policy.allowed.includes(side)) {
    return setEntrySide(object, side, true);
  }
  const cur = normalizeCableEntries(object);
  const next = ((cur.counts[side] || 0) + 1) % (policy.maxPerSide + 1);
  return setEntrySide(object, side, next);
}

/** 90°-Schritte um die lokale Geräteachse (0…3). */
export function setRotation90(object, steps) {
  const policy = entryPolicyFor(object);
  if (!policy.canRotate90) return ensureCableEntries(object);
  const cur = normalizeCableEntries(object);
  cur.rotation90 = (((Number(steps) || 0) % 4) + 4) % 4;
  object.userData.cableEntries = cur;
  applyDeviceYaw(object);
  return cur;
}

export function rotateDevice90(object) {
  const cur = normalizeCableEntries(object);
  return setRotation90(object, cur.rotation90 + 1);
}

/**
 * Wendet die gespeicherte 90°-Drehung relativ zur Montage-Pose an.
 * Speichert die Basis-Rotation aus dem Placement einmalig.
 */
export function applyDeviceYaw(object) {
  if (!object) return;
  const cur = normalizeCableEntries(object);
  const placement = object.userData?.placement;
  if (!object.userData.baseRotation) {
    object.userData.baseRotation = {
      x: placement?.rotation?.x ?? object.rotation.x,
      y: placement?.rotation?.y ?? object.rotation.y,
      z: placement?.rotation?.z ?? object.rotation.z,
    };
  }
  const base = object.userData.baseRotation;
  object.rotation.set(base.x, base.y, base.z);
  // In-plane Drehung um lokale Z (nach Montage: aus der Fläche heraus)
  object.rotateZ(cur.rotation90 * (Math.PI / 2));
}

/**
 * Lokaler Einführpunkt (Meter) an einer Gehäuseseite.
 * rotation90 dreht top/bottom/left/right mit.
 */
export function localEntryOffset(object, side, slotIndex = 0) {
  const w = (object.userData?.widthMm || 80) * MM;
  const h = (object.userData?.heightMm || 80) * MM;
  const d = (object.userData?.depthMm || 40) * MM;
  const cur = normalizeCableEntries(object);
  const mapped = mapSideByRotation(side, cur.rotation90);
  const count = Math.max(1, cur.counts[side] || 1);
  const spread = mapped === "left" || mapped === "right" ? h * 0.55 : w * 0.55;
  const t = count <= 1 ? 0 : (slotIndex / (count - 1) - 0.5) * spread;

  const z = d * 0.35;
  switch (mapped) {
    case "top":
      return new THREE.Vector3(t, h / 2 + 6 * MM, z);
    case "bottom":
      return new THREE.Vector3(t, -h / 2 - 6 * MM, z);
    case "left":
      return new THREE.Vector3(-w / 2 - 6 * MM, t, z);
    case "right":
      return new THREE.Vector3(w / 2 + 6 * MM, t, z);
    default:
      return new THREE.Vector3(0, -h / 2 - 6 * MM, z);
  }
}

function mapSideByRotation(side, rotation90) {
  const order = ["top", "right", "bottom", "left"];
  const idx = order.indexOf(side);
  if (idx < 0) return side;
  const steps = ((rotation90 % 4) + 4) % 4;
  return order[(idx + steps) % 4];
}

export function getEntryWorldPosition(
  object,
  side,
  slotIndex = 0,
  target = new THREE.Vector3(),
) {
  const local = localEntryOffset(object, side, slotIndex);
  object.updateWorldMatrix(true, false);
  return target.copy(local).applyMatrix4(object.matrixWorld);
}

/** Wählt die beste Einführseite Richtung eines Zielpunkts (Welt). */
export function pickBestEntrySide(object, towardWorld) {
  const cur = normalizeCableEntries(object);
  const sides = cur.sides.length
    ? cur.sides
    : entryPolicyFor(object).defaultSides;
  let best = sides[0];
  let bestDist = Infinity;
  const tmp = new THREE.Vector3();
  for (const side of sides) {
    getEntryWorldPosition(object, side, 0, tmp);
    const d = tmp.distanceToSquared(towardWorld);
    if (d < bestDist) {
      bestDist = d;
      best = side;
    }
  }
  return best;
}

/**
 * Orthogonale Annäherung über Einführungen für Klemmen-Verdrahtung.
 */
export function routeViaEntries(fromObject, fromPos, toObject, toPos) {
  const a = fromPos.clone();
  const b = toPos.clone();
  const points = [a];

  if (fromObject) {
    ensureCableEntries(fromObject);
    const side = pickBestEntrySide(fromObject, b);
    const entry = getEntryWorldPosition(fromObject, side);
    if (entry.distanceTo(a) > 2 * MM) points.push(entry);
  }

  if (toObject) {
    ensureCableEntries(toObject);
    const side = pickBestEntrySide(toObject, a);
    const entry = getEntryWorldPosition(toObject, side);
    if (fromObject) {
      const mid = points[points.length - 1].clone().lerp(entry, 0.5);
      mid.y += Math.min(0.015, a.distanceTo(b) * 0.05);
      points.push(mid);
    }
    if (entry.distanceTo(b) > 2 * MM) points.push(entry);
  } else if (points.length === 1) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y += Math.min(0.02, a.distanceTo(b) * 0.08);
    points.push(mid);
  }

  points.push(b);
  return points;
}
