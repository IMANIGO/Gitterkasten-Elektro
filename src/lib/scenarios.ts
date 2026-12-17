/**
 * 5 Pilot-Szenarien (GP1 / GP2 / Fehlersuche) inkl. Auswertung.
 */
import type { PlacedComponent, WireSegment } from "../types/electrical.ts";
import {
  formatCircuitCheckSummary,
  validateCircuit,
  type CircuitWasteSummary,
  type ValidateCircuitResult,
} from "./circuitValidator.ts";
import { terminalKey } from "./terminalUtils.ts";
import { getComponentDefinition } from "../data/components.ts";

export type ScenarioHitKind = "device" | "path" | "rule" | "fault";

export interface ScenarioHit {
  kind: ScenarioHitKind;
  ok: boolean;
  label: string;
  detail?: string;
}

export interface ScenarioDeviceReq {
  definitionId: string;
  min: number;
  label: string;
}

/** Verbindung zwischen Bauteiltypen (erste passende Instanz-Paare). */
export interface ScenarioPathReq {
  label: string;
  fromDef: string;
  fromTerm: string;
  toDef: string;
  toTerm: string;
  /** Wenn true: Verbindung darf NICHT bestehen. */
  forbidden?: boolean;
}

export interface PilotScenario {
  id: string;
  group: "GP1" | "GP2" | "Fehlersuche";
  title: string;
  short: string;
  goal: string;
  checks: string[];
  devices: ScenarioDeviceReq[];
  paths: ScenarioPathReq[];
  /** Versteckter Fehler (nur Fehlersuche) — Text + optionale Open-Keys-Simulation. */
  hiddenFault?: {
    summary: string;
    hint: string;
    /** Wenn diese Pfade alle ok sind, gilt der Fehler als behoben. */
    repairPaths: ScenarioPathReq[];
  };
}

export interface ScenarioEvalResult {
  scenarioId: string;
  passed: boolean;
  hits: ScenarioHit[];
  errors: ScenarioHit[];
  warnings: ScenarioHit[];
  waste: CircuitWasteSummary;
  circuit: ValidateCircuitResult;
  summary: string;
  faultStatus: "none" | "open" | "fixed";
}

export const PILOT_SCENARIOS: PilotScenario[] = [
  {
    id: "gp1-ausschaltung-steckdose",
    group: "GP1",
    title: "Ausschaltung mit Steckdose",
    short: "GP1 · Aus + SSD",
    goal: "Einfache Ausschaltung: Phase über Ausschalter zur Schuko-Steckdose, N und PE durchverbunden.",
    checks: [
      "Ausschalter und Steckdose platziert",
      "Phase: Schalter-Eingang → Schalter-Ausgang → Steckdose L",
      "Neutral und PE zur Steckdose",
    ],
    devices: [
      { definitionId: "schalter-aus", min: 1, label: "AP-Ausschalter" },
      { definitionId: "steckdose", min: 1, label: "Schuko-Steckdose" },
    ],
    paths: [
      {
        label: "Phase Schalter → Steckdose L",
        fromDef: "schalter-aus",
        fromTerm: "1",
        toDef: "steckdose",
        toTerm: "L",
      },
      {
        label: "Neutral zur Steckdose",
        fromDef: "reihenklemme-n",
        fromTerm: "deck-low",
        toDef: "steckdose",
        toTerm: "N",
      },
      {
        label: "PE zur Steckdose",
        fromDef: "reihenklemme-pe",
        fromTerm: "deck-low",
        toDef: "steckdose",
        toTerm: "PE",
      },
    ],
  },
  {
    id: "gp1-wechselschaltung",
    group: "GP1",
    title: "Wechselschaltung",
    short: "GP1 · Wechsel",
    goal: "Zwei Wechselschalter steuern eine Leuchte (Korrespondierende + Schaltphase).",
    checks: [
      "2× Wechselschalter und 1× Leuchte",
      "Korrespondierende zwischen den Schaltern",
      "Schaltphase zur Leuchte L, Neutral zur Leuchte N",
    ],
    devices: [
      { definitionId: "schalter", min: 2, label: "Wechselschalter" },
      { definitionId: "leuchte", min: 1, label: "Leuchte" },
    ],
    paths: [
      {
        label: "Korrespondierende 1",
        fromDef: "schalter",
        fromTerm: "1",
        toDef: "schalter",
        toTerm: "1",
      },
      {
        label: "Korrespondierende 2",
        fromDef: "schalter",
        fromTerm: "2",
        toDef: "schalter",
        toTerm: "2",
      },
      {
        label: "Schaltphase → Leuchte",
        fromDef: "schalter",
        fromTerm: "L",
        toDef: "leuchte",
        toTerm: "L",
      },
      {
        label: "Neutral → Leuchte",
        fromDef: "reihenklemme-n",
        fromTerm: "deck-low",
        toDef: "leuchte",
        toTerm: "N",
      },
    ],
  },
  {
    id: "gp1-uv-fi-ls",
    group: "GP1",
    title: "Unterverteilung mit FI/RCD + LS",
    short: "GP1 · UV FI+LS",
    goal: "UV mit FI (RCD) und nachgeordneten Leitungsschutzschaltern aufgebaut und verdrahtet.",
    checks: [
      "Unterverteilung vorhanden",
      "FI 4P oder FI/LS + LS platziert",
      "Lastseite FI/LS mit Abgang verbunden",
    ],
    devices: [
      { definitionId: "uv-3reihen", min: 1, label: "Unterverteilung 3-reihig" },
      { definitionId: "fi-4p", min: 0, label: "FI 4P (oder FI/LS)" },
      { definitionId: "fils-1p", min: 0, label: "FI/LS" },
      { definitionId: "ls-1p", min: 0, label: "LS 1P" },
      { definitionId: "ls-3p", min: 0, label: "LS 3P" },
    ],
    paths: [
      {
        label: "FI-Last L → LS-Eingang (wenn FI+LS)",
        fromDef: "fi-4p",
        fromTerm: "2",
        toDef: "ls-1p",
        toTerm: "1",
      },
    ],
  },
  {
    id: "gp2-schuetz-selbsthaltung",
    group: "GP2",
    title: "Schützschaltung mit Selbsthaltung",
    short: "GP2 · Selbsthaltung",
    goal: "Schütz mit Ein-/Austaster und Selbsthaltung über Hilfsschließer 13–14.",
    checks: [
      "Schütz 3P + Taster vorhanden",
      "Spule A1 erreichbar vom Steuertaster",
      "Selbsthaltung: Hilfskontakt 13/14 parallel zum Eintaster",
    ],
    devices: [
      { definitionId: "schuetz-3p", min: 1, label: "Leistungsschütz 3P" },
      { definitionId: "taster", min: 2, label: "Taster (Ein/Aus)" },
    ],
    paths: [
      {
        label: "Steuerung → Spule A1",
        fromDef: "taster",
        fromTerm: "2",
        toDef: "schuetz-3p",
        toTerm: "A1",
      },
      {
        label: "Selbsthaltung 13–14 an Spulenkreis",
        fromDef: "schuetz-3p",
        fromTerm: "14",
        toDef: "schuetz-3p",
        toTerm: "A1",
      },
    ],
  },
  {
    id: "fault-wendeschuetz",
    group: "Fehlersuche",
    title: "Wendeschützschaltung — versteckter Fehler",
    short: "Fehlersuche · Wende",
    goal: "Wendeschaltung mit zwei Schützen. Ein Verdrahtungsfehler (Verriegelung/Phasen) ist versteckt — messtechnisch finden und beheben.",
    checks: [
      "2× Schütz + Steuer-Taster",
      "Beide Spulenkreise verdrahtet",
      "Elektrische Verriegelung (kein gleichzeitiges Einziehen)",
      "Versteckter Fehler: fehlende/falsche Verriegelung oder vertauschte Phasen am Rückwärtsschütz",
    ],
    devices: [
      { definitionId: "schuetz-3p", min: 2, label: "2× Leistungsschütz" },
      { definitionId: "taster", min: 2, label: "Steuer-Taster" },
    ],
    paths: [
      {
        label: "Vorwärts-Spule A1 angebunden",
        fromDef: "taster",
        fromTerm: "2",
        toDef: "schuetz-3p",
        toTerm: "A1",
      },
      {
        label: "Hauptstrom L1 → Schütz 1",
        fromDef: "reihenklemme-l",
        fromTerm: "deck-low",
        toDef: "schuetz-3p",
        toTerm: "1",
      },
    ],
    hiddenFault: {
      summary: "Verriegelung unvollständig oder Phasenfolge am Rückwärtsschütz vertauscht",
      hint: "Mit dem Duspol: Spulenkreise und Hauptstrom L1/L2/L3 am 2. Schütz prüfen. Verriegelung über Hilfskontakte / Austaster sicherstellen.",
      repairPaths: [
        {
          label: "Beide Schütz-Spulen separat ansteuerbar",
          fromDef: "schuetz-3p",
          fromTerm: "A1",
          toDef: "schuetz-3p",
          toTerm: "A2",
          forbidden: true,
        },
        {
          label: "Hauptstrom am 2. Schütz (Klemme 1) angebunden",
          fromDef: "reihenklemme-l",
          fromTerm: "deck-low",
          toDef: "schuetz-3p",
          toTerm: "1",
        },
      ],
    },
  },
];

export function getScenario(id: string | null | undefined): PilotScenario | null {
  if (!id) return null;
  return PILOT_SCENARIOS.find((s) => s.id === id) || null;
}

function countDevices(components: PlacedComponent[], definitionId: string): number {
  return components.filter((c) => c.definitionId === definitionId).length;
}

function instancesOf(components: PlacedComponent[], definitionId: string): PlacedComponent[] {
  return components.filter((c) => c.definitionId === definitionId);
}

/**
 * Sucht eine Draht-/Kontaktverbindung zwischen zwei Def+Terminal-Mustern.
 * Bei gleichem fromDef/toDef und mehreren Instanzen: verschiedene Instanzen bevorzugen.
 */
export function findTypedConnection(
  components: PlacedComponent[],
  wires: Array<Pick<WireSegment, "fromKey" | "toKey">>,
  path: ScenarioPathReq,
  circuitConnected: (a: string, b: string) => boolean,
): { ok: boolean; fromKey?: string; toKey?: string } {
  const fromList = instancesOf(components, path.fromDef);
  const toList = instancesOf(components, path.toDef);
  if (!fromList.length || !toList.length) {
    return { ok: false };
  }

  for (const a of fromList) {
    for (const b of toList) {
      if (path.fromDef === path.toDef && a.instanceId === b.instanceId) continue;
      const fromKey = terminalKey(a.instanceId, path.fromTerm);
      const toKey = terminalKey(b.instanceId, path.toTerm);
      const linked = circuitConnected(fromKey, toKey);
      if (path.forbidden) {
        if (!linked) return { ok: true, fromKey, toKey };
      } else if (linked) {
        return { ok: true, fromKey, toKey };
      }
    }
  }

  // Fallback: gleiche Instanz nur wenn fromDef !== toDef nicht greift — Korrespondierende brauchen 2 Instanzen
  if (path.fromDef === path.toDef && fromList.length < 2) {
    return { ok: false };
  }

  // forbidden: keine verbotene Verbindung gefunden → ok
  if (path.forbidden) {
    return { ok: true };
  }
  return { ok: false };
}

function buildConnectivity(
  components: PlacedComponent[],
  wires: Array<Pick<WireSegment, "fromKey" | "toKey">>,
): (a: string, b: string) => boolean {
  // Nutze validateCircuit-Graph indirekt über required check helper:
  // Einfacher Adjazenz-Graph inkl. geschlossener Kontakte (Validator-Semantik).
  const adj = new Map<string, Set<string>>();
  const add = (x: string, y: string) => {
    if (!adj.has(x)) adj.set(x, new Set());
    if (!adj.has(y)) adj.set(y, new Set());
    adj.get(x)!.add(y);
    adj.get(y)!.add(x);
  };

  for (const comp of components) {
    const def = getComponentDefinition(comp.definitionId);
    if (!def) continue;
    for (const term of def.terminals) {
      const k = terminalKey(comp.instanceId, term.id);
      if (!adj.has(k)) adj.set(k, new Set());
    }
    for (const c of def.contacts || []) {
      const closed = c.type === "NO" ? true : !comp.isPressed;
      if (!closed) continue;
      add(
        terminalKey(comp.instanceId, c.from),
        terminalKey(comp.instanceId, c.to),
      );
    }
  }
  for (const w of wires) {
    if (w.fromKey && w.toKey) add(w.fromKey, w.toKey);
  }

  return (a, b) => {
    if (a === b) return true;
    if (!adj.has(a)) return false;
    const seen = new Set<string>();
    const q = [a];
    seen.add(a);
    while (q.length) {
      const cur = q.shift()!;
      if (cur === b) return true;
      for (const n of adj.get(cur) || []) {
        if (seen.has(n)) continue;
        seen.add(n);
        q.push(n);
      }
    }
    return false;
  };
}

function evalUvProtection(components: PlacedComponent[]): ScenarioHit {
  const hasUv = countDevices(components, "uv-3reihen") >= 1;
  const hasFi = countDevices(components, "fi-4p") >= 1;
  const hasFils = countDevices(components, "fils-1p") >= 1;
  const hasLs =
    countDevices(components, "ls-1p") >= 1 || countDevices(components, "ls-3p") >= 1;
  const ok = hasUv && ((hasFi && hasLs) || hasFils || (hasFi && hasFils));
  return {
    kind: "rule",
    ok,
    label: "UV mit FI/RCD + LS-Konzept",
    detail: ok
      ? "Schutzorgane in der UV erkannt"
      : "Benötigt UV plus FI(+LS) oder FI/LS",
  };
}

export function evaluateScenario(
  scenario: PilotScenario,
  components: PlacedComponent[],
  wires: Array<Pick<WireSegment, "id" | "fromKey" | "toKey" | "lengthMm">>,
  options: {
    terminalWorldPositions?: Record<string, [number, number, number]>;
  } = {},
): ScenarioEvalResult {
  const hits: ScenarioHit[] = [];
  const errors: ScenarioHit[] = [];
  const warnings: ScenarioHit[] = [];
  const connected = buildConnectivity(components, wires);

  // Geräte
  if (scenario.id === "gp1-uv-fi-ls") {
    for (const req of scenario.devices) {
      if (req.definitionId === "uv-3reihen") {
        const n = countDevices(components, req.definitionId);
        const hit: ScenarioHit = {
          kind: "device",
          ok: n >= req.min,
          label: req.label,
          detail: `${n}× vorhanden (min. ${req.min})`,
        };
        (hit.ok ? hits : errors).push(hit);
      }
    }
    const uvHit = evalUvProtection(components);
    (uvHit.ok ? hits : errors).push(uvHit);
  } else {
    for (const req of scenario.devices) {
      if (req.min <= 0) continue;
      const n = countDevices(components, req.definitionId);
      const hit: ScenarioHit = {
        kind: "device",
        ok: n >= req.min,
        label: req.label,
        detail: `${n}× vorhanden (min. ${req.min})`,
      };
      (hit.ok ? hits : errors).push(hit);
    }
  }

  // Pfade
  for (const path of scenario.paths) {
    // UV-Pfad nur wenn FI und LS existieren
    if (
      scenario.id === "gp1-uv-fi-ls" &&
      path.fromDef === "fi-4p" &&
      (countDevices(components, "fi-4p") < 1 || countDevices(components, "ls-1p") < 1)
    ) {
      continue;
    }
    // Neutral/PE-Pfade soft, wenn keine Reihenklemme
    const needsClamp =
      path.fromDef.startsWith("reihenklemme") || path.toDef.startsWith("reihenklemme");
    if (needsClamp) {
      const clampDef = path.fromDef.startsWith("reihenklemme")
        ? path.fromDef
        : path.toDef;
      if (countDevices(components, clampDef) < 1) {
        warnings.push({
          kind: "path",
          ok: false,
          label: path.label,
          detail: `Keine ${clampDef} — optional mit Einspeiseklemmen prüfen`,
        });
        continue;
      }
    }

    const found = findTypedConnection(components, wires, path, connected);
    const hit: ScenarioHit = {
      kind: "path",
      ok: found.ok,
      label: path.label,
      detail: found.ok
        ? path.forbidden
          ? "Keine verbotene Verbindung"
          : `${found.fromKey} ↔ ${found.toKey}`
        : path.forbidden
          ? "Verbotene Verbindung besteht noch"
          : "Verbindung fehlt",
    };
    (hit.ok ? hits : errors).push(hit);
  }

  let faultStatus: ScenarioEvalResult["faultStatus"] = "none";
  if (scenario.hiddenFault) {
    const repairHits: ScenarioHit[] = [];
    for (const path of scenario.hiddenFault.repairPaths) {
      const found = findTypedConnection(components, wires, path, connected);
      repairHits.push({
        kind: "fault",
        ok: found.ok,
        label: path.label,
        detail: found.ok ? "ok" : "noch offen",
      });
    }
    const fixed = repairHits.every((h) => h.ok);
    faultStatus = fixed ? "fixed" : "open";
    if (fixed) {
      hits.push({
        kind: "fault",
        ok: true,
        label: "Versteckter Fehler behoben",
        detail: scenario.hiddenFault.summary,
      });
    } else {
      errors.push({
        kind: "fault",
        ok: false,
        label: "Versteckter Fehler noch aktiv",
        detail: `${scenario.hiddenFault.summary} — ${scenario.hiddenFault.hint}`,
      });
      for (const h of repairHits.filter((x) => !x.ok)) errors.push(h);
    }
  }

  const circuit = validateCircuit({
    components,
    wires,
    terminalWorldPositions: options.terminalWorldPositions,
  });

  // Kurzschlüsse als Fehler übernehmen
  for (const e of circuit.errors) {
    if (!e.code.startsWith("SHORT_")) continue;
    errors.push({
      kind: "rule",
      ok: false,
      label: e.code,
      detail: e.message,
    });
  }
  for (const w of circuit.warnings) {
    warnings.push({
      kind: "rule",
      ok: false,
      label: w.code,
      detail: w.message,
    });
  }

  const finalPassed = errors.length === 0;
  const summary =
    `${finalPassed ? "BESTANDEN" : "NICHT BESTANDEN"} · ` +
    `${hits.length} Treffer · ${errors.length} Fehler · ` +
    `Verschnitt ${circuit.waste.wasteMm} mm (${circuit.waste.wastePercent} %) · ` +
    formatCircuitCheckSummary(circuit);

  return {
    scenarioId: scenario.id,
    passed: finalPassed,
    hits,
    errors,
    warnings,
    waste: circuit.waste,
    circuit,
    summary,
    faultStatus,
  };
}

export function formatScenarioEval(result: ScenarioEvalResult): string {
  const lines = [result.summary];
  for (const h of result.hits.slice(0, 6)) {
    lines.push(`✓ ${h.label}${h.detail ? ` — ${h.detail}` : ""}`);
  }
  for (const e of result.errors.slice(0, 6)) {
    lines.push(`✗ ${e.label}${e.detail ? ` — ${e.detail}` : ""}`);
  }
  return lines.join("\n");
}
