import { getComponentDefinition } from "../data/components.ts";
import type {
  ComponentDefinition,
  PlacedComponent,
  TerminalRole,
  WireSegment,
} from "../types/electrical.ts";
import { parseTerminalKey, terminalKey } from "./terminalUtils.ts";

/** Aufschlag für Abisolieren und Klemmenanschluss (mm). */
export const STRIP_AND_CLAMP_MM = 30;

/**
 * Verlegefaktor auf der geraden Distanz zwischen Klemmen-Weltpositionen,
 * wenn keine gemessene `wire.lengthMm` vorliegt (Umwege an Flächen / Schellen).
 */
export const WIRE_ROUTING_FACTOR = 1.2;

/** Fallback-Gehäuse-ID, wenn kein Bauteil ein Gehäuse referenziert. */
export const DEFAULT_HOUSING_ID = "default-housing";

/** Fallback-Gehäuselänge (E-Box-Breite) in mm. */
export const DEFAULT_HOUSING_LENGTH_MM = 1020;

export type CircuitIssueSeverity = "error" | "warning";

export interface CircuitIssue {
  severity: CircuitIssueSeverity;
  code: string;
  message: string;
  keys?: string[];
}

export interface RequiredConnection {
  fromKey: string;
  toKey: string;
  label?: string;
}

export interface HousingInfo {
  housingId: string;
  /** Gehäuselänge für Verschnitt (mm). */
  lengthMm: number;
  /** Woher die Zuordnung kommt. */
  source:
    | "explicit"
    | "parent"
    | "sole-housing"
    | "default";
}

export interface WireWasteResult {
  wireId: string;
  fromKey: string;
  toKey: string;
  baseLengthMm: number;
  wasteMm: number;
  totalWithWasteMm: number;
  wastePercent: number;
  differentHousings: boolean;
  startCompLengthMm: number;
  endCompLengthMm: number;
  startHousingLengthMm: number;
  endHousingLengthMm: number;
}

export interface CircuitWasteSummary {
  wires: WireWasteResult[];
  baseLengthMm: number;
  wasteMm: number;
  totalWithWasteMm: number;
  wastePercent: number;
}

export interface ValidateCircuitInput {
  components: PlacedComponent[];
  wires: Array<Pick<WireSegment, "id" | "fromKey" | "toKey" | "lengthMm"> & {
    /** Optional: Distanz in Metern (Three.js), falls lengthMm fehlt. */
    distanceM?: number | null;
  }>;
  /** Optional: Definitionen; sonst Lookup über Katalog-IDs. */
  definitions?: ComponentDefinition[];
  requiredConnections?: RequiredConnection[];
  forbiddenConnections?: RequiredConnection[];
  /**
   * Weltpositionen als Map key → [x,y,z] in Metern.
   * Wird genutzt, wenn `lengthMm` fehlt (× WIRE_ROUTING_FACTOR → baseMm).
   */
  terminalWorldPositions?: Record<string, [number, number, number]>;
}

export interface ValidateCircuitResult {
  ok: boolean;
  passed: boolean;
  errors: CircuitIssue[];
  warnings: CircuitIssue[];
  issues: CircuitIssue[];
  waste: CircuitWasteSummary;
  graphNodeCount: number;
  graphEdgeCount: number;
}

function definitionFor(
  component: PlacedComponent,
  byId: Map<string, ComponentDefinition>,
): ComponentDefinition | null {
  return byId.get(component.definitionId) || getComponentDefinition(component.definitionId);
}

function buildDefinitionMap(
  definitions?: ComponentDefinition[],
): Map<string, ComponentDefinition> {
  const map = new Map<string, ComponentDefinition>();
  if (definitions) {
    for (const def of definitions) map.set(def.id, def);
  }
  return map;
}

/**
 * Bauteillänge (mm) für Verschnitt.
 * Prefer `component.lengthMm`, sonst widthTE×18, sonst typische 5,2-mm-Klemme /
 * 18 mm (1 TE) — markiert über Kommentare in der Ableitungslogik.
 */
export function resolveComponentLengthMm(
  component: PlacedComponent,
  definition: ComponentDefinition | null,
): number {
  if (component.lengthMm != null && Number.isFinite(component.lengthMm)) {
    return Number(component.lengthMm);
  }
  if (definition?.widthTE != null && definition.widthTE > 0) {
    // DIN-Modulbreite: 1 TE = 18 mm
    return definition.widthTE * 18;
  }
  // Reihenklemmen o. ä. ohne TE: typische Doppelstockbreite 5,2 mm
  if (definition?.id?.includes("reihenklemme")) return 5.2;
  // Fallback 1 TE
  return 18;
}

function isHousingDefinition(definition: ComponentDefinition | null | undefined): boolean {
  if (!definition) return false;
  const id = definition.id || "";
  return (
    id.includes("uv") ||
    id.includes("verteiler") ||
    id.includes("gehause") ||
    id.includes("gehäuse") ||
    id === "unterverteilung" ||
    id === "uv-3x12"
  );
}

/** Gehäuse-Bauteil ohne Katalog-Definition (z. B. distributionBoard). */
function looksLikeHousingComponent(component: PlacedComponent): boolean {
  const id = component.definitionId || "";
  return (
    id.includes("uv") ||
    id.includes("verteiler") ||
    id === "unterverteilung" ||
    id === "uv-3x12" ||
    id === "uv-3reihen"
  );
}

function housingLengthFromDefinition(definition: ComponentDefinition | null): number {
  if (!definition) return DEFAULT_HOUSING_LENGTH_MM;
  if (definition.widthTE != null && definition.widthTE > 0) {
    // UV-ähnlich: äußere Modulbreite grob als Gehäusetiefe-/breiten-Proxy
    return Math.max(definition.widthTE * 18, 100);
  }
  if (
    definition.id === "unterverteilung" ||
    definition.id === "uv-3reihen" ||
    definition.id.includes("uv")
  ) {
    return 305; // UV.outerW aus layout.js
  }
  return DEFAULT_HOUSING_LENGTH_MM;
}

/**
 * Gehäuse-Erkennung: zuerst explizite `housingId` / übergeordnetes Gehäuse,
 * dann Fallback auf einziges Gehäuse-Bauteil oder `default-housing`.
 * Dadurch liefert `areInDifferentHousings` immer ein deterministisches boolean.
 */
export function resolveHousingInfo(
  component: PlacedComponent,
  definition: ComponentDefinition | null,
  allComponents: PlacedComponent[],
): HousingInfo {
  const byId = new Map(allComponents.map((c) => [c.instanceId, c]));

  if (component.housingId) {
    const housingComp = byId.get(component.housingId);
    const housingDef = housingComp
      ? getComponentDefinition(housingComp.definitionId)
      : isHousingDefinition(definition)
        ? definition
        : null;
    const lengthMm = housingComp
      ? resolveComponentLengthMm(housingComp, housingDef) ||
        housingLengthFromDefinition(housingDef)
      : housingLengthFromDefinition(housingDef);
    return {
      housingId: component.housingId,
      lengthMm: lengthMm || DEFAULT_HOUSING_LENGTH_MM,
      source: "explicit",
    };
  }

  // Übergeordnetes Gehäuse: wenn dieses Bauteil selbst ein Gehäuse ist
  if (isHousingDefinition(definition)) {
    return {
      housingId: component.instanceId,
      lengthMm: housingLengthFromDefinition(definition),
      source: "explicit",
    };
  }

  // Parent über housingId anderer Komponenten? — Suche Gehäuse-Bauteile
  const housings = allComponents.filter((c) => {
    if (c.instanceId === component.instanceId) return false;
    const def = getComponentDefinition(c.definitionId);
    return isHousingDefinition(def) || looksLikeHousingComponent(c);
  });

  if (housings.length === 1) {
    const sole = housings[0];
    const soleDef = getComponentDefinition(sole.definitionId);
    return {
      housingId: sole.instanceId,
      lengthMm: housingLengthFromDefinition(soleDef),
      source: "sole-housing",
    };
  }

  return {
    housingId: DEFAULT_HOUSING_ID,
    lengthMm: DEFAULT_HOUSING_LENGTH_MM,
    source: "default",
  };
}

export function areInDifferentHousings(
  compA: PlacedComponent,
  compB: PlacedComponent,
  allComponents: PlacedComponent[],
): boolean {
  const defA = getComponentDefinition(compA.definitionId);
  const defB = getComponentDefinition(compB.definitionId);
  const a = resolveHousingInfo(compA, defA, allComponents);
  const b = resolveHousingInfo(compB, defB, allComponents);
  return a.housingId !== b.housingId;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function distanceMmFromPositions(
  a: [number, number, number] | undefined,
  b: [number, number, number] | undefined,
): number | null {
  if (!a || !b) return null;
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  // Meter → mm, dann Verlegefaktor
  return Math.sqrt(dx * dx + dy * dy + dz * dz) * 1000 * WIRE_ROUTING_FACTOR;
}

/**
 * Verschnitt pro Draht:
 * baseMm
 * + 30 mm Abisolieren/Klemmen
 * + 2.5 × (startComp + endComp)
 * + 2.5 × (startHousing + endHousing) nur bei unterschiedlichen Gehäusen
 */
export function computeWireWaste(
  wire: Pick<WireSegment, "id" | "fromKey" | "toKey" | "lengthMm"> & {
    distanceM?: number | null;
  },
  components: PlacedComponent[],
  options: {
    definitions?: Map<string, ComponentDefinition>;
    terminalWorldPositions?: Record<string, [number, number, number]>;
  } = {},
): WireWasteResult {
  const byInstance = new Map(components.map((c) => [c.instanceId, c]));
  const from = parseTerminalKey(wire.fromKey);
  const to = parseTerminalKey(wire.toKey);
  const startComp = from ? byInstance.get(from.instanceId) : null;
  const endComp = to ? byInstance.get(to.instanceId) : null;

  const startDef = startComp
    ? options.definitions?.get(startComp.definitionId) ||
      getComponentDefinition(startComp.definitionId)
    : null;
  const endDef = endComp
    ? options.definitions?.get(endComp.definitionId) ||
      getComponentDefinition(endComp.definitionId)
    : null;

  const startCompLengthMm = startComp
    ? resolveComponentLengthMm(startComp, startDef)
    : 18;
  const endCompLengthMm = endComp ? resolveComponentLengthMm(endComp, endDef) : 18;

  const startHousing = startComp
    ? resolveHousingInfo(startComp, startDef, components)
    : { housingId: DEFAULT_HOUSING_ID, lengthMm: DEFAULT_HOUSING_LENGTH_MM, source: "default" as const };
  const endHousing = endComp
    ? resolveHousingInfo(endComp, endDef, components)
    : { housingId: DEFAULT_HOUSING_ID, lengthMm: DEFAULT_HOUSING_LENGTH_MM, source: "default" as const };

  const differentHousings = Boolean(
    startComp &&
      endComp &&
      areInDifferentHousings(startComp, endComp, components),
  );

  let baseLengthMm: number;
  if (wire.lengthMm != null && Number.isFinite(wire.lengthMm) && wire.lengthMm > 0) {
    baseLengthMm = Number(wire.lengthMm);
  } else if (wire.distanceM != null && Number.isFinite(wire.distanceM)) {
    baseLengthMm = Number(wire.distanceM) * 1000 * WIRE_ROUTING_FACTOR;
  } else {
    const fromPos = options.terminalWorldPositions?.[wire.fromKey];
    const toPos = options.terminalWorldPositions?.[wire.toKey];
    const dist = distanceMmFromPositions(fromPos, toPos);
    baseLengthMm = dist != null ? dist : 0;
  }

  const housingExtra = differentHousings
    ? 2.5 * (startHousing.lengthMm + endHousing.lengthMm)
    : 0;
  const wasteMm =
    STRIP_AND_CLAMP_MM +
    2.5 * (startCompLengthMm + endCompLengthMm) +
    housingExtra;

  const totalWithWasteMm = baseLengthMm + wasteMm;
  const wastePercent =
    totalWithWasteMm > 0 ? (wasteMm / totalWithWasteMm) * 100 : 0;

  return {
    wireId: String(wire.id),
    fromKey: wire.fromKey,
    toKey: wire.toKey,
    baseLengthMm: round1(baseLengthMm),
    wasteMm: round1(wasteMm),
    totalWithWasteMm: round1(totalWithWasteMm),
    wastePercent: round1(wastePercent),
    differentHousings,
    startCompLengthMm: round1(startCompLengthMm),
    endCompLengthMm: round1(endCompLengthMm),
    startHousingLengthMm: round1(startHousing.lengthMm),
    endHousingLengthMm: round1(endHousing.lengthMm),
  };
}

export function summarizeWaste(wires: WireWasteResult[]): CircuitWasteSummary {
  const baseLengthMm = round1(wires.reduce((s, w) => s + w.baseLengthMm, 0));
  const wasteMm = round1(wires.reduce((s, w) => s + w.wasteMm, 0));
  const totalWithWasteMm = round1(baseLengthMm + wasteMm);
  const wastePercent =
    totalWithWasteMm > 0 ? round1((wasteMm / totalWithWasteMm) * 100) : 0;
  return { wires, baseLengthMm, wasteMm, totalWithWasteMm, wastePercent };
}

type Adj = Map<string, Set<string>>;

function addEdge(adj: Adj, a: string, b: string) {
  if (!adj.has(a)) adj.set(a, new Set());
  if (!adj.has(b)) adj.set(b, new Set());
  adj.get(a)!.add(b);
  adj.get(b)!.add(a);
}

function buildGraph(
  components: PlacedComponent[],
  wires: ValidateCircuitInput["wires"],
  defMap: Map<string, ComponentDefinition>,
): { adj: Adj; roleByKey: Map<string, TerminalRole> } {
  const adj: Adj = new Map();
  const roleByKey = new Map<string, TerminalRole>();

  for (const comp of components) {
    const def = definitionFor(comp, defMap);
    if (!def) continue;
    for (const term of def.terminals) {
      const key = terminalKey(comp.instanceId, term.id);
      roleByKey.set(key, term.role);
      if (!adj.has(key)) adj.set(key, new Set());
    }
    for (const c of def.contacts || []) {
      // NO immer als leitend (ON / Brücke); NC nur wenn nicht gedrückt
      const closed =
        c.type === "NO" ? true : !comp.isPressed;
      if (!closed) continue;
      addEdge(
        adj,
        terminalKey(comp.instanceId, c.from),
        terminalKey(comp.instanceId, c.to),
      );
    }
  }

  for (const wire of wires) {
    if (!wire.fromKey || !wire.toKey) continue;
    addEdge(adj, wire.fromKey, wire.toKey);
  }

  return { adj, roleByKey };
}

function bfsReachable(adj: Adj, start: string): Set<string> {
  const seen = new Set<string>();
  if (!adj.has(start)) return seen;
  const queue = [start];
  seen.add(start);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

function areConnected(adj: Adj, a: string, b: string): boolean {
  if (a === b) return true;
  return bfsReachable(adj, a).has(b);
}

const PHASE_ROLES: TerminalRole[] = ["line", "load"];
const NEUTRAL_ROLES: TerminalRole[] = ["neutral"];
const PE_ROLES: TerminalRole[] = ["pe"];

function isPhaseRole(role: TerminalRole | undefined): boolean {
  return role === "line" || role === "load";
}

function isNeutralRole(role: TerminalRole | undefined): boolean {
  return role === "neutral";
}

function isPeRole(role: TerminalRole | undefined): boolean {
  return role === "pe";
}

/**
 * Client-seitiger Graph-Check: Kurzschluss, PE-Pfad, Pflichtverbindungen, Verschnitt.
 */
export function validateCircuit(input: ValidateCircuitInput): ValidateCircuitResult {
  const components = input.components || [];
  const wires = (input.wires || []).filter((w) => w.fromKey && w.toKey);
  const defMap = buildDefinitionMap(input.definitions);
  const { adj, roleByKey } = buildGraph(components, wires, defMap);

  const errors: CircuitIssue[] = [];
  const warnings: CircuitIssue[] = [];

  // Kurzschluss: Phase-Knoten erreichbar zu Neutral oder PE
  const phaseKeys = [...roleByKey.entries()]
    .filter(([, role]) => isPhaseRole(role))
    .map(([k]) => k);
  const neutralKeys = [...roleByKey.entries()]
    .filter(([, role]) => isNeutralRole(role))
    .map(([k]) => k);
  const peKeys = [...roleByKey.entries()]
    .filter(([, role]) => isPeRole(role))
    .map(([k]) => k);

  const reportedShort = new Set<string>();
  for (const phase of phaseKeys) {
    const reach = bfsReachable(adj, phase);
    for (const n of neutralKeys) {
      if (!reach.has(n)) continue;
      const sig = [phase, n].sort().join("|");
      if (reportedShort.has(sig)) continue;
      reportedShort.add(sig);
      errors.push({
        severity: "error",
        code: "SHORT_PHASE_NEUTRAL",
        message: `Kurzschluss Phase ↔ Neutral: ${phase} — ${n}`,
        keys: [phase, n],
      });
    }
    for (const pe of peKeys) {
      if (!reach.has(pe)) continue;
      const sig = [phase, pe].sort().join("|");
      if (reportedShort.has(sig)) continue;
      reportedShort.add(sig);
      errors.push({
        severity: "error",
        code: "SHORT_PHASE_PE",
        message: `Kurzschluss Phase ↔ PE: ${phase} — ${pe}`,
        keys: [phase, pe],
      });
    }
  }

  // PE-Pfad: Bauteile mit PE-Klemme brauchen Verbindung zum PE-Netz
  for (const comp of components) {
    const def = definitionFor(comp, defMap);
    if (!def) continue;
    const peTerminals = def.terminals.filter((t) => t.role === "pe");
    if (!peTerminals.length) continue;
    for (const term of peTerminals) {
      const key = terminalKey(comp.instanceId, term.id);
      const reach = bfsReachable(adj, key);
      const linkedToOtherPe = peKeys.some((pe) => pe !== key && reach.has(pe));
      const hasWire = [...(adj.get(key) || [])].some((n) => {
        const parsed = parseTerminalKey(n);
        return parsed && parsed.instanceId !== comp.instanceId;
      });
      if (!linkedToOtherPe && !hasWire && peKeys.length > 1) {
        warnings.push({
          severity: "warning",
          code: "PE_PATH_MISSING",
          message: `PE-Klemme ohne erkennbaren PE-Pfad: ${key}`,
          keys: [key],
        });
      } else if (peKeys.length <= 1 && !hasWire) {
        warnings.push({
          severity: "warning",
          code: "PE_PATH_ISOLATED",
          message: `PE-Klemme isoliert (kein weiteres PE / keine Leitung): ${key}`,
          keys: [key],
        });
      }
    }
  }

  for (const req of input.requiredConnections || []) {
    if (!areConnected(adj, req.fromKey, req.toKey)) {
      errors.push({
        severity: "error",
        code: "REQUIRED_MISSING",
        message: `Fehlende Verbindung${req.label ? ` (${req.label})` : ""}: ${req.fromKey} ↔ ${req.toKey}`,
        keys: [req.fromKey, req.toKey],
      });
    }
  }

  for (const forb of input.forbiddenConnections || []) {
    if (areConnected(adj, forb.fromKey, forb.toKey)) {
      errors.push({
        severity: "error",
        code: "FORBIDDEN_PRESENT",
        message: `Verbotene Verbindung${forb.label ? ` (${forb.label})` : ""}: ${forb.fromKey} ↔ ${forb.toKey}`,
        keys: [forb.fromKey, forb.toKey],
      });
    }
  }

  const wireWaste = wires.map((w) =>
    computeWireWaste(w, components, {
      definitions: defMap,
      terminalWorldPositions: input.terminalWorldPositions,
    }),
  );
  const waste = summarizeWaste(wireWaste);

  let edgeCount = 0;
  for (const [, set] of adj) edgeCount += set.size;
  edgeCount = Math.floor(edgeCount / 2);

  const issues = [...errors, ...warnings];
  const passed = errors.length === 0;

  return {
    ok: passed,
    passed,
    errors,
    warnings,
    issues,
    waste,
    graphNodeCount: adj.size,
    graphEdgeCount: edgeCount,
  };
}

/** Kurzer Pass/Fail-Text inkl. Verschnitt für UI / Konsole. */
export function formatCircuitCheckSummary(result: ValidateCircuitResult): string {
  const status = result.passed ? "PASS" : "FAIL";
  const err = result.errors.length;
  const warn = result.warnings.length;
  const w = result.waste;
  return (
    `${status} · ${err} Fehler · ${warn} Warnungen · ` +
    `Verschnitt ${w.wasteMm} mm (${w.wastePercent} %) · ` +
    `Gesamt mit Verschnitt ${w.totalWithWasteMm} mm · ` +
    `Basis ${w.baseLengthMm} mm`
  );
}

// Quiet unused-role helpers (kept for clarity / future filters)
void PHASE_ROLES;
void NEUTRAL_ROLES;
void PE_ROLES;
