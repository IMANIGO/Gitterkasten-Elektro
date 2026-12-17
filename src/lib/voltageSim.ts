/**
 * Spannungs-/Durchgangssimulation für den virtuellen 2-Pol-Duspol.
 * Nutzt denselben Komponenten-/Leitungsgraphen, mit realistischeren Kontaktzuständen
 * als der reine Schaltungs-Validator (NO immer zu).
 */
import { getComponentDefinition } from "../data/components.ts";
import type {
  ComponentDefinition,
  ContactSpec,
  PlacedComponent,
  TerminalRole,
  WireSegment,
} from "../types/electrical.ts";
import { parseTerminalKey, terminalKey } from "./terminalUtils.ts";

export type SupplyRail = "L1" | "L2" | "L3" | "N" | "PE";

export type MeasureKind = "voltage" | "continuity" | "open";

export interface MeasureResult {
  kind: MeasureKind;
  /** Angezeigte Spannung (AC eff., gerundet). */
  volts: number | null;
  /** true wenn ohmsch verbunden und spannungslos. */
  continuity: boolean;
  label: string;
  detail: string;
  tip1Rail: SupplyRail | null;
  tip2Rail: SupplyRail | null;
  tip1Key: string | null;
  tip2Key: string | null;
}

type Adj = Map<string, Set<string>>;

const SUPPLY_NODE: Record<SupplyRail, string> = {
  L1: "__supply:L1",
  L2: "__supply:L2",
  L3: "__supply:L3",
  N: "__supply:N",
  PE: "__supply:PE",
};

const PHASE_PAIR_V: Record<string, number> = {
  "L1|L2": 400,
  "L1|L3": 400,
  "L2|L3": 400,
  "L1|N": 230,
  "L2|N": 230,
  "L3|N": 230,
  "L1|PE": 230,
  "L2|PE": 230,
  "L3|PE": 230,
  "N|PE": 0,
};

function addEdge(adj: Adj, a: string, b: string) {
  if (!adj.has(a)) adj.set(a, new Set());
  if (!adj.has(b)) adj.set(b, new Set());
  adj.get(a)!.add(b);
  adj.get(b)!.add(a);
}

function isAlwaysBridge(def: ComponentDefinition): boolean {
  const id = def.id || "";
  return id.startsWith("reihenklemme") || id === "abzweigdose";
}

function isProtectiveOrContactor(def: ComponentDefinition): boolean {
  const id = def.id || "";
  return (
    id.startsWith("ls-") ||
    id.startsWith("fi-") ||
    id.startsWith("fils-") ||
    id.startsWith("schuetz") ||
    id.startsWith("stromstoss")
  );
}

function isMomentary(def: ComponentDefinition): boolean {
  const id = def.id || "";
  return id === "taster" || id === "taster-leucht" || id.startsWith("serie-taster");
}

/**
 * Kontakt geschlossen? Für Messung: Schalter/Taster folgen isPressed,
 * Schutzorgane/Schütze folgen isEnergized (Default = ein).
 */
export function isContactClosedForMeasure(
  component: PlacedComponent,
  contact: ContactSpec,
  def: ComponentDefinition,
): boolean {
  if (isAlwaysBridge(def)) return true;

  // Spulenkontakte leiten nicht als harte Brücke (hohe Impedanz)
  if (contact.from.startsWith("A") || contact.to.startsWith("A")) {
    if (contact.from === "A1" || contact.to === "A1" || contact.from === "A2" || contact.to === "A2") {
      // Spulenanschlüsse selbst sind keine Kontaktbrücke in contacts[] — falls doch: offen
      if (def.terminals.some((t) => t.id === contact.from && t.role === "coil")) return false;
      if (def.terminals.some((t) => t.id === contact.to && t.role === "coil")) return false;
    }
  }

  const energized = component.isEnergized !== false;
  const pressed = Boolean(component.isPressed);

  if (isProtectiveOrContactor(def)) {
    // NO-Hauptkontakte nur wenn Gerät „ein“
    if (contact.type === "NO") return energized;
    return !energized; // NC Hilfsöffnung wenn abgefallen
  }

  if (isMomentary(def)) {
    return contact.type === "NO" ? pressed : !pressed;
  }

  // Wechselschalter / Serie: NO bei Stellung „gedrückt“, NC sonst
  if (contact.type === "NO") return pressed;
  return !pressed;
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
  if (!a || !b) return false;
  if (a === b) return true;
  return bfsReachable(adj, a).has(b);
}

/** Einspeisung an Reihenklemmen + 3P-Line-Klemmen ohne eingehende Last verdrahten. */
export function injectSupplyRails(
  adj: Adj,
  components: PlacedComponent[],
): Map<string, SupplyRail> {
  const railOfKey = new Map<string, SupplyRail>();
  const lClamps: string[] = [];

  for (const comp of components) {
    const def = getComponentDefinition(comp.definitionId);
    if (!def) continue;

    if (def.id === "reihenklemme-l") {
      for (const term of def.terminals) {
        lClamps.push(terminalKey(comp.instanceId, term.id));
      }
    }
    if (def.id === "reihenklemme-n") {
      for (const term of def.terminals) {
        const key = terminalKey(comp.instanceId, term.id);
        addEdge(adj, key, SUPPLY_NODE.N);
        railOfKey.set(key, "N");
      }
    }
    if (def.id === "reihenklemme-pe") {
      for (const term of def.terminals) {
        const key = terminalKey(comp.instanceId, term.id);
        addEdge(adj, key, SUPPLY_NODE.PE);
        railOfKey.set(key, "PE");
      }
    }
  }

  // L-Klemmen zyklisch auf L1/L2/L3 (Doppelstock = gleiche Phase je Instanz)
  const byInstance = new Map<string, string[]>();
  for (const key of lClamps) {
    const parsed = parseTerminalKey(key);
    if (!parsed) continue;
    if (!byInstance.has(parsed.instanceId)) byInstance.set(parsed.instanceId, []);
    byInstance.get(parsed.instanceId)!.push(key);
  }
  const phases: SupplyRail[] = ["L1", "L2", "L3"];
  let phaseIdx = 0;
  for (const keys of byInstance.values()) {
    const rail = phases[phaseIdx % 3];
    phaseIdx += 1;
    for (const key of keys) {
      addEdge(adj, key, SUPPLY_NODE[rail]);
      railOfKey.set(key, rail);
    }
  }

  // Fallback ohne Reihenklemmen: erste 3P-Line-Klemmen als Einspeisung
  if (byInstance.size === 0) {
    for (const comp of components) {
      const def = getComponentDefinition(comp.definitionId);
      if (!def) continue;
      if (def.id === "ls-3p" || def.id === "fi-4p" || def.id === "cee-16a" || def.id === "schuetz-3p") {
        const lineTerms = def.terminals.filter((t) => t.role === "line");
        lineTerms.slice(0, 3).forEach((term, i) => {
          const key = terminalKey(comp.instanceId, term.id);
          const rail = phases[i];
          addEdge(adj, key, SUPPLY_NODE[rail]);
          railOfKey.set(key, rail);
        });
        const nTerm = def.terminals.find((t) => t.role === "neutral");
        if (nTerm) {
          const key = terminalKey(comp.instanceId, nTerm.id);
          addEdge(adj, key, SUPPLY_NODE.N);
          railOfKey.set(key, "N");
        }
        const peTerm = def.terminals.find((t) => t.role === "pe");
        if (peTerm) {
          const key = terminalKey(comp.instanceId, peTerm.id);
          addEdge(adj, key, SUPPLY_NODE.PE);
          railOfKey.set(key, "PE");
        }
        break;
      }
      if (def.id === "ls-1p" || def.id === "fils-1p") {
        const line = def.terminals.find((t) => t.role === "line");
        if (line) {
          const key = terminalKey(comp.instanceId, line.id);
          addEdge(adj, key, SUPPLY_NODE.L1);
          railOfKey.set(key, "L1");
        }
        const nTerm = def.terminals.find((t) => t.role === "neutral");
        if (nTerm) {
          const key = terminalKey(comp.instanceId, nTerm.id);
          addEdge(adj, key, SUPPLY_NODE.N);
          railOfKey.set(key, "N");
        }
        break;
      }
    }
  }

  return railOfKey;
}

export function buildMeasureGraph(
  components: PlacedComponent[],
  wires: Array<Pick<WireSegment, "fromKey" | "toKey">>,
  options: {
    /** Zusätzliche offene Kanten (versteckter Fehler): Keys die nicht verbinden dürfen. */
    openKeys?: string[];
    /** Erzwungene Brücken (Reparatur / Bypass). */
    forceEdges?: Array<[string, string]>;
  } = {},
): { adj: Adj; roleByKey: Map<string, TerminalRole> } {
  const adj: Adj = new Map();
  const roleByKey = new Map<string, TerminalRole>();
  const open = new Set(options.openKeys || []);

  for (const rail of Object.keys(SUPPLY_NODE) as SupplyRail[]) {
    adj.set(SUPPLY_NODE[rail], new Set());
  }

  for (const comp of components) {
    const def = getComponentDefinition(comp.definitionId);
    if (!def) continue;
    for (const term of def.terminals) {
      const key = terminalKey(comp.instanceId, term.id);
      roleByKey.set(key, term.role);
      if (!adj.has(key)) adj.set(key, new Set());
    }
    for (const c of def.contacts || []) {
      if (!isContactClosedForMeasure(comp, c, def)) continue;
      const a = terminalKey(comp.instanceId, c.from);
      const b = terminalKey(comp.instanceId, c.to);
      if (open.has(a) || open.has(b)) continue;
      addEdge(adj, a, b);
    }
  }

  for (const wire of wires) {
    if (!wire.fromKey || !wire.toKey) continue;
    if (open.has(wire.fromKey) || open.has(wire.toKey)) continue;
    addEdge(adj, wire.fromKey, wire.toKey);
  }

  for (const [a, b] of options.forceEdges || []) {
    addEdge(adj, a, b);
  }

  injectSupplyRails(adj, components);
  return { adj, roleByKey };
}

function railAtKey(adj: Adj, key: string): SupplyRail | null {
  if (!key || !adj.has(key)) return null;
  const reach = bfsReachable(adj, key);
  const found: SupplyRail[] = [];
  for (const rail of Object.keys(SUPPLY_NODE) as SupplyRail[]) {
    if (reach.has(SUPPLY_NODE[rail])) found.push(rail);
  }
  // Kurzschluss mehrerer Phasen → erste Phase melden (Messung trotzdem Spannung)
  if (found.includes("L1")) return "L1";
  if (found.includes("L2")) return "L2";
  if (found.includes("L3")) return "L3";
  if (found.includes("N")) return "N";
  if (found.includes("PE")) return "PE";
  return null;
}

function voltageBetween(a: SupplyRail | null, b: SupplyRail | null): number | null {
  if (!a || !b) return null;
  if (a === b) return 0;
  const sig = [a, b].sort().join("|");
  if (sig in PHASE_PAIR_V) return PHASE_PAIR_V[sig];
  return null;
}

export function measureBetweenTips(
  components: PlacedComponent[],
  wires: Array<Pick<WireSegment, "fromKey" | "toKey">>,
  tip1Key: string | null,
  tip2Key: string | null,
  options: {
    openKeys?: string[];
    forceEdges?: Array<[string, string]>;
  } = {},
): MeasureResult {
  if (!tip1Key || !tip2Key) {
    return {
      kind: "open",
      volts: null,
      continuity: false,
      label: "—",
      detail: !tip1Key && !tip2Key
        ? "Beide Messspitzen an Klemmen ansetzen"
        : !tip1Key
          ? "Spitze 1 ansetzen"
          : "Spitze 2 ansetzen",
      tip1Rail: null,
      tip2Rail: null,
      tip1Key,
      tip2Key,
    };
  }

  if (tip1Key === tip2Key) {
    return {
      kind: "voltage",
      volts: 0,
      continuity: true,
      label: "0 V",
      detail: "Beide Spitzen an derselben Klemme",
      tip1Rail: null,
      tip2Rail: null,
      tip1Key,
      tip2Key,
    };
  }

  const { adj } = buildMeasureGraph(components, wires, options);
  const rail1 = railAtKey(adj, tip1Key);
  const rail2 = railAtKey(adj, tip2Key);
  const connected = areConnected(adj, tip1Key, tip2Key);
  const volts = voltageBetween(rail1, rail2);

  if (volts != null && volts > 0) {
    return {
      kind: "voltage",
      volts,
      continuity: false,
      label: `${volts} V`,
      detail: `${rail1} ↔ ${rail2} · AC`,
      tip1Rail: rail1,
      tip2Rail: rail2,
      tip1Key,
      tip2Key,
    };
  }

  if (volts === 0 || (connected && (volts === 0 || (rail1 == null && rail2 == null)))) {
    if (connected) {
      return {
        kind: "continuity",
        volts: 0,
        continuity: true,
        label: "0 V · Durchgang",
        detail:
          rail1 && rail2
            ? `${rail1} = ${rail2} · ohmsch verbunden`
            : "Durchgang · spannungslos",
        tip1Rail: rail1,
        tip2Rail: rail2,
        tip1Key,
        tip2Key,
      };
    }
  }

  if (volts === 0 && !connected) {
    return {
      kind: "open",
      volts: null,
      continuity: false,
      label: "OL",
      detail: "Kein Durchgang (gleiche Potentialklasse, aber offen)",
      tip1Rail: rail1,
      tip2Rail: rail2,
      tip1Key,
      tip2Key,
    };
  }

  return {
    kind: "open",
    volts: null,
    continuity: false,
    label: "OL",
    detail:
      rail1 || rail2
        ? `Kein Potentialbezug (${rail1 || "?"} / ${rail2 || "?"})`
        : "Offen · keine Einspeisung / keine Verbindung",
    tip1Rail: rail1,
    tip2Rail: rail2,
    tip1Key,
    tip2Key,
  };
}

export { SUPPLY_NODE, areConnected, bfsReachable };
