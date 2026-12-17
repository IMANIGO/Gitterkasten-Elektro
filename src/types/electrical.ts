/**
 * Elektrische Basistypen für Bauteile, Klemmen und Drahtsegmente.
 * Keys für Drahtenden: `${instanceId}:${terminalId}`
 */

/** Rolle einer Anschlussklemme am Bauteil. */
export type TerminalRole =
  | "line"
  | "load"
  | "neutral"
  | "pe"
  | "coil"
  | "aux"
  | "common"
  | "no"
  | "nc"
  | "input"
  | "output";

/** Eine Klemme in lokaler Bauteil-Koordinaten (Meter, Three.js). */
export interface TerminalSpec {
  id: string;
  label: string;
  /** Lokale Position relativ zum Bauteil-Root [x, y, z] in Metern. */
  localPos: [number, number, number];
  role: TerminalRole;
}

/** Interner Kontakt zwischen Klemmen (Schließer/Öffner). */
export interface ContactSpec {
  id: string;
  type: "NO" | "NC";
  /** Terminal-id (from) */
  from: string;
  /** Terminal-id (to) */
  to: string;
}

/** Katalog-Definition eines Bauteils inkl. Klemmen. */
export interface ComponentDefinition {
  id: string;
  name: string;
  /** Breite in TE (DIN); null bei AP-/Nicht-DIN-Geräten. */
  widthTE: number | null;
  terminals: TerminalSpec[];
  contacts: ContactSpec[];
}

/** Platziertes Bauteil in der Szene. */
export interface PlacedComponent {
  instanceId: string;
  definitionId: string;
  position: [number, number, number];
  isEnergized: boolean;
  isPressed: boolean;
  /**
   * Explizite Gehäuse-Zuordnung (UV / AP-Gehäuse / E-Box).
   * Fehlt sie, löst `resolveHousingInfo` deterministisch einen Fallback auf.
   */
  housingId?: string | null;
  /** Bauteillänge entlang der Leitung (mm), optional — sonst aus TE/widthMm. */
  lengthMm?: number | null;
}

/**
 * Ein Drahtstück zwischen zwei Klemmen.
 * fromKey / toKey = `${instanceId}:${terminalId}`
 */
export interface WireSegment {
  id: string;
  fromKey: string;
  toKey: string;
  color: string;
  lengthMm: number;
}

/** Hilfstyp für Auswahl / Hover. */
export interface TerminalRef {
  instanceId: string;
  terminalId: string;
  key: string;
}
