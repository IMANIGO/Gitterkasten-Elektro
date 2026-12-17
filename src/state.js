import { DEFAULT_STATION_SLOTS } from "./models/controlStation.js";
import { DEFAULT_MCB_SPEC } from "./models/mcbSpec.js";
import { DEFAULT_RCD_SPEC } from "./models/rcdSpec.js";
import { DEFAULT_RCBO_SPEC } from "./models/rcboSpec.js";
import { defaultCableSpec } from "./wiring/cableTypes.js";

const listeners = new Set();

export const state = {
  cameraPreset: "gesamt",
  hovered: null,
  mode: "ansicht",
  selectedCatalogId: null,
  placementFeedback: null,
  wiringFeedback: null,
  placedCount: 0,
  wireCount: 0,
  lastWireLengthMm: 0,
  /** @type {{ typeId: string, mm2: number, cores: number }} */
  cableSpec: defaultCableSpec(),
  /** Bestückung des Tasterblocks vor dem Platzieren */
  stationSlots: [...DEFAULT_STATION_SLOTS],
  selectedStationSlots: null,
  /** Charakteristik des FI/LS vor dem Platzieren */
  rcboSpec: { ...DEFAULT_RCBO_SPEC },
  selectedRcboSpec: null,
  /** Charakteristik der reinen LS vor dem Platzieren */
  mcbSpec: { ...DEFAULT_MCB_SPEC },
  selectedMcbSpec: null,
  /** Bemessung des FI vor dem Platzieren */
  rcdSpec: { ...DEFAULT_RCD_SPEC },
  selectedRcdSpec: null,
  selectedObjectId: null,
  selectedLabel: null,
  selectedPositionText: null,
  /** @type {null | 'move' | 'replace'} */
  selectionAction: null,
  /**
   * Eindeutige Klemmen-Keys: `${instanceId}:${terminalId}`
   * @type {string | null}
   */
  selectedTerminalKey: null,
  /** @type {string | null} */
  hoveredTerminalKey: null,
  /** @type {string | null} */
  selectedTerminalLabel: null,
  /** @type {string | null} */
  hoveredTerminalLabel: null,
  /** Startklemme einer laufenden Klemmen-Verdrahtung */
  /** @type {string | null} */
  wireDraftFromKey: null,
  /** Letztes Ergebnis vom Schaltungs-Check (Pass/Fail + Verschnitt) */
  /** @type {string | null} */
  circuitCheckSummary: null,
  /** @type {object | null} */
  circuitCheckResult: null,
  /** @type {string | null} aktives Pilot-Szenario */
  activeScenarioId: null,
  /** @type {object | null} */
  scenarioEvalResult: null,
  /** @type {string | null} */
  scenarioEvalSummary: null,
  /** Duspol-Messspitzen: `${instanceId}:${terminalId}` */
  /** @type {string | null} */
  duspolTip1Key: null,
  /** @type {string | null} */
  duspolTip2Key: null,
  /** Welche Spitze als Nächstes gesetzt wird */
  /** @type {1 | 2} */
  duspolActiveTip: 1,
  /** @type {object | null} */
  duspolReading: null,
  activePlanId: null,
  /** @type {'aufbau' | 'stromlauf' | 'klemmen'} */
  planDocView: "aufbau",
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}
