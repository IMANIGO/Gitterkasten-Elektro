import type {
  ComponentDefinition,
  ContactSpec,
  TerminalSpec,
} from "../types/electrical.ts";

/** 1 mm in Three.js-Metern (wie src/units.js). */
const MM = 0.001;

function t(
  id: string,
  label: string,
  xMm: number,
  yMm: number,
  zMm: number,
  role: TerminalSpec["role"],
): TerminalSpec {
  return {
    id,
    label,
    localPos: [xMm * MM, yMm * MM, zMm * MM],
    role,
  };
}

function contact(
  id: string,
  type: ContactSpec["type"],
  from: string,
  to: string,
): ContactSpec {
  return { id, type, from, to };
}

/**
 * DIN-Schutzorgane: Klemmen nach centerBodyOnRail (Hutschiene y=0).
 * Top ≈ +43,8 mm, Bottom ≈ −43 mm; z an den Öffnungen der Frontkappen.
 */
function dinPolePair(
  poles: number,
  te: number,
  topLabels: string[],
  bottomLabels: string[],
  topRoles: TerminalSpec["role"][],
  bottomRoles: TerminalSpec["role"][],
): TerminalSpec[] {
  const widthMm = te * 18;
  const heightMm = 90;
  const depthMm = 70;
  const bodyD = depthMm * 0.78;
  const bodyZ = depthMm / 2 - 26;
  const frontZ = bodyZ + bodyD / 2;
  const topY = heightMm / 2 - 1.2;
  const botY = 2 - heightMm / 2;
  const out: TerminalSpec[] = [];
  for (let i = 0; i < poles; i++) {
    const x = -widthMm / 2 + (widthMm / poles) * (i + 0.5);
    out.push(
      t(topLabels[i], topLabels[i], x, topY, frontZ - 8, topRoles[i] || "line"),
    );
    out.push(
      t(
        bottomLabels[i],
        bottomLabels[i],
        x,
        botY,
        frontZ - 10,
        bottomRoles[i] || "load",
      ),
    );
  }
  return out;
}

/** FI/LS: zwei Öffnungen je Seite (L und N). */
function rcboTerminals(): TerminalSpec[] {
  const heightMm = 90;
  const depthMm = 70;
  const bodyD = depthMm * 0.78;
  const bodyZ = depthMm / 2 - 26;
  const frontZ = bodyZ + bodyD / 2;
  const topY = heightMm / 2 - 1.4;
  const botY = 2.4 - heightMm / 2;
  return [
    t("1", "1", -7.4, topY, frontZ - 9, "line"),
    t("N-in", "N", 7.4, topY, frontZ - 9, "neutral"),
    t("2", "2", -7.4, botY, frontZ - 11, "load"),
    t("N-out", "N", 7.4, botY, frontZ - 11, "neutral"),
  ];
}

/** Schütz 3P + Hilfsschließer + Spule (Positionen wie createContactor). */
function contactorTerminals(): TerminalSpec[] {
  const heightMm = 90;
  const depthMm = 70;
  const bodyD = 44;
  const bodyZ = depthMm / 2 - 26;
  const frontZ = bodyZ + bodyD / 2;
  const capH = 16;
  const topY = heightMm - capH / 2 - 0.4 + capH / 2 - heightMm / 2;
  const botY = capH / 2 + 0.4 - capH / 2 - heightMm / 2;
  const z = frontZ + 4.5;
  const xs = [-16, -2, 12, 22];
  const topIds = ["1", "3", "5", "13"];
  const botIds = ["2", "4", "6", "14"];
  const topRoles: TerminalSpec["role"][] = ["line", "line", "line", "aux"];
  const botRoles: TerminalSpec["role"][] = ["load", "load", "load", "aux"];
  const out: TerminalSpec[] = [];
  for (let i = 0; i < 4; i++) {
    out.push(t(topIds[i], topIds[i], xs[i], topY, z, topRoles[i]));
    out.push(t(botIds[i], botIds[i], xs[i], botY, z, botRoles[i]));
  }
  // Spulenklemmen A1/A2 an der Front
  out.push(t("A1", "A1", -5, heightMm * 0.73 - heightMm / 2, frontZ + 1.1, "coil"));
  out.push(t("A2", "A2", 5, heightMm * 0.73 - heightMm / 2, frontZ + 1.1, "coil"));
  return out;
}

/** Stromstoßschalter 1 TE: drei Klemmen oben/unten. */
function impulseRelayTerminals(): TerminalSpec[] {
  const heightMm = 90;
  const depthMm = 70;
  const bodyD = 44;
  const bodyZ = depthMm / 2 - 26;
  const frontZ = bodyZ + bodyD / 2;
  const capH = 15;
  const topY = heightMm - capH / 2 - 0.5 + capH / 2 - heightMm / 2;
  const botY = capH / 2 + 0.5 - capH / 2 - heightMm / 2;
  const z = frontZ + 4;
  const xs = [-4.3, 0, 4.3];
  const topIds = ["11", "A1", "21"];
  const botIds = ["14", "A2", "24"];
  const out: TerminalSpec[] = [];
  for (let i = 0; i < 3; i++) {
    out.push(
      t(
        topIds[i],
        topIds[i],
        xs[i],
        topY,
        z,
        i === 1 ? "coil" : "common",
      ),
    );
    out.push(
      t(botIds[i], botIds[i], xs[i], botY, z, i === 1 ? "coil" : "no"),
    );
  }
  return out;
}

/** Doppelstock-Reihenklemme: zwei Ebenen (nach centerBodyOnRail, height 66). */
function deckTerminal(kind: "L" | "N" | "PE"): TerminalSpec[] {
  const heightMm = 66;
  const role: TerminalSpec["role"] =
    kind === "N" ? "neutral" : kind === "PE" ? "pe" : "line";
  const lowerY = 12.4 - heightMm / 2;
  const upperY = 42.6 - heightMm / 2;
  return [
    t("deck-low", `${kind} unten`, 0, lowerY, 19.5, role),
    t("deck-high", `${kind} oben`, 0, upperY, 15, role),
  ];
}

/** AP-Gerät 80×80: Klemmen an der Gehäuserückseite. */
function apSwitchTerminals(
  ids: Array<{ id: string; label: string; role: TerminalSpec["role"] }>,
): TerminalSpec[] {
  const n = ids.length;
  return ids.map((entry, i) => {
    const x = n === 1 ? 0 : -12 + (24 / Math.max(1, n - 1)) * i;
    const y = 10 - i * 8;
    return t(entry.id, entry.label, x, y, 2, entry.role);
  });
}

/**
 * Vorhandene Bauteile mit konkreten Klemmen-Positionen.
 * IDs entsprechen dem Katalog (src/catalog/items.js).
 */
export const COMPONENT_DEFINITIONS: ComponentDefinition[] = [
  {
    id: "ls-1p",
    name: "Leitungsschutzschalter 1P",
    widthTE: 1,
    terminals: dinPolePair(1, 1, ["1"], ["2"], ["line"], ["load"]),
    contacts: [contact("c1", "NO", "1", "2")],
  },
  {
    id: "ls-3p",
    name: "Leitungsschutzschalter 3P",
    widthTE: 3,
    terminals: dinPolePair(
      3,
      3,
      ["1", "3", "5"],
      ["2", "4", "6"],
      ["line", "line", "line"],
      ["load", "load", "load"],
    ),
    contacts: [
      contact("c1", "NO", "1", "2"),
      contact("c2", "NO", "3", "4"),
      contact("c3", "NO", "5", "6"),
    ],
  },
  {
    id: "fi-4p",
    name: "FI-Schutzschalter 4P",
    widthTE: 4,
    terminals: dinPolePair(
      4,
      4,
      ["1", "3", "5", "N"],
      ["2", "4", "6", "N-out"],
      ["line", "line", "line", "neutral"],
      ["load", "load", "load", "neutral"],
    ),
    contacts: [
      contact("c1", "NO", "1", "2"),
      contact("c2", "NO", "3", "4"),
      contact("c3", "NO", "5", "6"),
      contact("cN", "NO", "N", "N-out"),
    ],
  },
  {
    id: "fils-1p",
    name: "FI/LS-Schalter 1P+N",
    widthTE: 2,
    terminals: rcboTerminals(),
    contacts: [
      contact("cL", "NO", "1", "2"),
      contact("cN", "NO", "N-in", "N-out"),
    ],
  },
  {
    id: "schuetz-3p",
    name: "Leistungsschütz 3-polig",
    widthTE: 3,
    terminals: contactorTerminals(),
    contacts: [
      contact("c1", "NO", "1", "2"),
      contact("c2", "NO", "3", "4"),
      contact("c3", "NO", "5", "6"),
      contact("cAux", "NO", "13", "14"),
    ],
  },
  {
    id: "stromstoss-1te",
    name: "Stromstoßschalter 2 Schließer",
    widthTE: 1,
    terminals: impulseRelayTerminals(),
    contacts: [
      contact("c1", "NO", "11", "14"),
      contact("c2", "NO", "21", "24"),
    ],
  },
  {
    id: "reihenklemme-l",
    name: "Doppelstockklemme L",
    widthTE: null,
    terminals: deckTerminal("L"),
    contacts: [contact("bridge", "NO", "deck-low", "deck-high")],
  },
  {
    id: "reihenklemme-n",
    name: "Doppelstockklemme N",
    widthTE: null,
    terminals: deckTerminal("N"),
    contacts: [contact("bridge", "NO", "deck-low", "deck-high")],
  },
  {
    id: "reihenklemme-pe",
    name: "Doppelstockklemme PE",
    widthTE: null,
    terminals: deckTerminal("PE"),
    contacts: [contact("bridge", "NO", "deck-low", "deck-high")],
  },
  {
    id: "taster",
    name: "AP-Taster",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "1", label: "1", role: "common" },
      { id: "2", label: "2", role: "no" },
    ]),
    contacts: [contact("c1", "NO", "1", "2")],
  },
  {
    id: "taster-leucht",
    name: "AP-Taster mit Leuchte",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "1", label: "1", role: "common" },
      { id: "2", label: "2", role: "no" },
      { id: "X1", label: "X1", role: "input" },
      { id: "X2", label: "X2", role: "output" },
    ]),
    contacts: [contact("c1", "NO", "1", "2")],
  },
  {
    id: "schalter-aus",
    name: "AP-Ausschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L", label: "L", role: "line" },
      { id: "1", label: "1", role: "load" },
    ]),
    contacts: [contact("c1", "NO", "L", "1")],
  },
  {
    id: "schalter",
    name: "AP-Wechselschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L", label: "L", role: "common" },
      { id: "1", label: "1", role: "output" },
      { id: "2", label: "2", role: "output" },
    ]),
    contacts: [
      contact("c1", "NO", "L", "1"),
      contact("c2", "NC", "L", "2"),
    ],
  },
  {
    id: "schalter-kreuz",
    name: "AP-Kreuzschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "1", label: "1", role: "input" },
      { id: "2", label: "2", role: "input" },
      { id: "3", label: "3", role: "output" },
      { id: "4", label: "4", role: "output" },
    ]),
    contacts: [
      contact("c1", "NO", "1", "3"),
      contact("c2", "NO", "2", "4"),
    ],
  },
  {
    id: "schalter-aus-2p",
    name: "AP-Ausschalter 2-polig",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L1", label: "L1", role: "line" },
      { id: "L2", label: "L2", role: "line" },
      { id: "1", label: "1", role: "load" },
      { id: "2", label: "2", role: "load" },
    ]),
    contacts: [
      contact("c1", "NO", "L1", "1"),
      contact("c2", "NO", "L2", "2"),
    ],
  },
  {
    id: "steckdose",
    name: "AP-Schutzkontakt-Steckdose",
    widthTE: null,
    // Schuko: L/N seitlich, PE oben an der Rückseite
    terminals: [
      t("L", "L", -12, 4, 2, "line"),
      t("N", "N", 12, 4, 2, "neutral"),
      t("PE", "PE", 0, 16, 2, "pe"),
    ],
    contacts: [],
  },
  {
    id: "leuchte",
    name: "Leuchte",
    widthTE: null,
    terminals: [
      t("L", "L", -14, 0, 2, "line"),
      t("N", "N", 14, 0, 2, "neutral"),
      t("PE", "PE", 0, 18, 2, "pe"),
    ],
    contacts: [],
  },
  {
    id: "cee-16a",
    name: "CEE-Steckdose 16 A",
    widthTE: null,
    terminals: [
      t("L1", "L1", -16, 10, 4, "line"),
      t("L2", "L2", 0, 18, 4, "line"),
      t("L3", "L3", 16, 10, 4, "line"),
      t("N", "N", -10, -14, 4, "neutral"),
      t("PE", "PE", 10, -14, 4, "pe"),
    ],
    contacts: [],
  },
  {
    id: "abzweigdose",
    name: "Abzweigdose",
    widthTE: null,
    // Durchgangs-/Abzweigklemmen — Leitungen hängen an instanceId:terminalId
    terminals: [
      t("L1", "L1", -18, 12, 8, "line"),
      t("L2", "L2", 18, 12, 8, "line"),
      t("N1", "N1", -18, -4, 8, "neutral"),
      t("N2", "N2", 18, -4, 8, "neutral"),
      t("PE1", "PE1", -18, -18, 8, "pe"),
      t("PE2", "PE2", 18, -18, 8, "pe"),
    ],
    contacts: [
      contact("bridgeL", "NO", "L1", "L2"),
      contact("bridgeN", "NO", "N1", "N2"),
      contact("bridgePE", "NO", "PE1", "PE2"),
    ],
  },
  {
    id: "schalter-serie",
    name: "AP-Serienschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L", label: "L", role: "line" },
      { id: "1", label: "1", role: "load" },
      { id: "2", label: "2", role: "load" },
    ]),
    contacts: [
      contact("c1", "NO", "L", "1"),
      contact("c2", "NO", "L", "2"),
    ],
  },
  {
    id: "dimmer",
    name: "AP-Dimmer",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L", label: "L", role: "line" },
      { id: "1", label: "1", role: "load" },
      { id: "N", label: "N", role: "neutral" },
    ]),
    contacts: [contact("c1", "NO", "L", "1")],
  },
  {
    id: "stromstoss",
    name: "AP-Stromstoßschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "1", label: "1", role: "common" },
      { id: "2", label: "2", role: "no" },
    ]),
    contacts: [contact("c1", "NO", "1", "2")],
  },
  {
    id: "daemmerung",
    name: "AP-Dämmerungsschalter",
    widthTE: null,
    terminals: apSwitchTerminals([
      { id: "L", label: "L", role: "line" },
      { id: "1", label: "1", role: "load" },
      { id: "N", label: "N", role: "neutral" },
    ]),
    contacts: [contact("c1", "NO", "L", "1")],
  },
  {
    id: "serie-aus-aus",
    name: "AP-Serie Aus + Aus",
    widthTE: null,
    terminals: [
      t("L-a", "L A", -28, 8, 2, "line"),
      t("1-a", "1 A", -28, -8, 2, "load"),
      t("L-b", "L B", 28, 8, 2, "line"),
      t("1-b", "1 B", 28, -8, 2, "load"),
    ],
    contacts: [
      contact("cA", "NO", "L-a", "1-a"),
      contact("cB", "NO", "L-b", "1-b"),
    ],
  },
  {
    id: "serie-wechsel-wechsel",
    name: "AP-Serie Wechsel + Wechsel",
    widthTE: null,
    terminals: [
      t("L-a", "L A", -28, 10, 2, "common"),
      t("1-a", "1 A", -28, 0, 2, "output"),
      t("2-a", "2 A", -28, -10, 2, "output"),
      t("L-b", "L B", 28, 10, 2, "common"),
      t("1-b", "1 B", 28, 0, 2, "output"),
      t("2-b", "2 B", 28, -10, 2, "output"),
    ],
    contacts: [
      contact("cA1", "NO", "L-a", "1-a"),
      contact("cA2", "NC", "L-a", "2-a"),
      contact("cB1", "NO", "L-b", "1-b"),
      contact("cB2", "NC", "L-b", "2-b"),
    ],
  },
  {
    id: "serie-taster-taster",
    name: "AP-Serie Taster + Taster",
    widthTE: null,
    terminals: [
      t("1-a", "1 A", -28, 8, 2, "common"),
      t("2-a", "2 A", -28, -8, 2, "no"),
      t("1-b", "1 B", 28, 8, 2, "common"),
      t("2-b", "2 B", 28, -8, 2, "no"),
    ],
    contacts: [
      contact("cA", "NO", "1-a", "2-a"),
      contact("cB", "NO", "1-b", "2-b"),
    ],
  },
  {
    id: "serie-wechsel-taster",
    name: "AP-Serie Wechsel + Taster",
    widthTE: null,
    terminals: [
      t("L", "L", -28, 10, 2, "common"),
      t("1", "1", -28, 0, 2, "output"),
      t("2", "2", -28, -10, 2, "output"),
      t("1-b", "1 B", 28, 8, 2, "common"),
      t("2-b", "2 B", 28, -8, 2, "no"),
    ],
    contacts: [
      contact("cW1", "NO", "L", "1"),
      contact("cW2", "NC", "L", "2"),
      contact("cT", "NO", "1-b", "2-b"),
    ],
  },
  {
    id: "serie-aus-taster",
    name: "AP-Serie Aus + Taster",
    widthTE: null,
    terminals: [
      t("L", "L", -28, 8, 2, "line"),
      t("1", "1", -28, -8, 2, "load"),
      t("1-b", "1 B", 28, 8, 2, "common"),
      t("2-b", "2 B", 28, -8, 2, "no"),
    ],
    contacts: [
      contact("cA", "NO", "L", "1"),
      contact("cT", "NO", "1-b", "2-b"),
    ],
  },
  {
    id: "serie-kreuz-wechsel",
    name: "AP-Serie Kreuz + Wechsel",
    widthTE: null,
    terminals: [
      t("1", "1", -32, 12, 2, "input"),
      t("2", "2", -32, 4, 2, "input"),
      t("3", "3", -32, -4, 2, "output"),
      t("4", "4", -32, -12, 2, "output"),
      t("L", "L", 28, 10, 2, "common"),
      t("1b", "1", 28, 0, 2, "output"),
      t("2b", "2", 28, -10, 2, "output"),
    ],
    contacts: [
      contact("cK1", "NO", "1", "3"),
      contact("cK2", "NO", "2", "4"),
      contact("cW1", "NO", "L", "1b"),
      contact("cW2", "NC", "L", "2b"),
    ],
  },
  {
    id: "serie-kreuz-taster",
    name: "AP-Serie Kreuz + Taster",
    widthTE: null,
    terminals: [
      t("1", "1", -32, 12, 2, "input"),
      t("2", "2", -32, 4, 2, "input"),
      t("3", "3", -32, -4, 2, "output"),
      t("4", "4", -32, -12, 2, "output"),
      t("1-b", "1 B", 28, 8, 2, "common"),
      t("2-b", "2 B", 28, -8, 2, "no"),
    ],
    contacts: [
      contact("cK1", "NO", "1", "3"),
      contact("cK2", "NO", "2", "4"),
      contact("cT", "NO", "1-b", "2-b"),
    ],
  },
];

const byId = new Map(
  COMPONENT_DEFINITIONS.map((def) => [def.id, def] as const),
);

export function getComponentDefinition(
  id: string | null | undefined,
): ComponentDefinition | null {
  if (!id) return null;
  return byId.get(id) || null;
}

export function listComponentDefinitions(): ComponentDefinition[] {
  return COMPONENT_DEFINITIONS.slice();
}
