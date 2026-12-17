import * as THREE from "three";
import { setState, state } from "../state.js";
import { getComponentDefinition } from "../data/components.ts";
import {
  findObjectByInstanceId,
} from "./circuitScene.ts";
import {
  findTerminalHandleRoot,
  getTerminalWorldPosition,
  listTerminalHandles,
  parseTerminalKey,
  resetTerminalFeedback,
  syncTerminalHandlesOnPlaced,
  terminalKey,
} from "./terminalUtils.ts";

/**
 * Eindeutige Klemmen-Auswahl über instanceId:terminalId
 * mit sichtbarem Hover- und Klick-Feedback.
 *
 * Im Modus "verdrahtung": 1. Klemme = Start, 2. Klemme = Ziel → Leitung mit fromKey/toKey.
 * Flächen-Klick-Verdrahtung bleibt als Rückfall im Wiring-Layer aktiv.
 */
export function createTerminalSelection({
  canvas,
  camera,
  placedRoot,
  getUvView,
  wiring,
  controls,
}: {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  placedRoot: THREE.Object3D;
  getUvView?: (() => {
    isActive?: () => boolean;
    getDisplayRoot?: () => THREE.Object3D;
    remapHit?: (hit: THREE.Intersection) => THREE.Intersection;
  } | null) | null;
  wiring?: {
    addTerminalWire?: (opts: {
      fromKey: string;
      toKey: string;
      fromPos: THREE.Vector3;
      toPos: THREE.Vector3;
      fromObject?: THREE.Object3D | null;
      toObject?: THREE.Object3D | null;
    }) => unknown;
  } | null;
  controls?: { enabled: boolean } | null;
}) {
  const raycaster = new THREE.Raycaster();
  // Kleine Handles besser treffen
  raycaster.params.Points = { threshold: 0.01 };
  const pointer = new THREE.Vector2();
  let hoveredKey: string | null = null;
  let selectedKey: string | null = null;
  /** Erste Klemme einer Klemmen-Verdrahtung */
  let draftFromKey: string | null = null;
  let downPos: { x: number; y: number } | null = null;
  let downOnHandle = false;
  let controlsWasEnabled: boolean | null = null;

  function uvView() {
    return typeof getUvView === "function" ? getUvView() : getUvView;
  }

  function collectHandleTargets(): THREE.Object3D[] {
    // sync ist idempotent (bestehende Handles werden nicht neu gebaut)
    syncTerminalHandlesOnPlaced(placedRoot);
    const view = uvView();
    const roots: THREE.Object3D[] = [placedRoot];
    const displayRoot =
      view?.isActive?.() ? view.getDisplayRoot?.() || null : null;
    if (displayRoot) {
      syncTerminalHandlesOnPlaced(displayRoot);
      roots.push(displayRoot);
    }
    const handles: THREE.Object3D[] = [];
    for (const root of roots) {
      handles.push(...listTerminalHandles(root));
    }
    return handles;
  }

  function setPointer(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function pickHandle(event: PointerEvent): THREE.Object3D | null {
    setPointer(event);
    raycaster.setFromCamera(pointer, camera);
    const view = uvView();
    const handles = collectHandleTargets();
    if (!handles.length) return null;

    // Nur Handles raycasten — Bauteil-Gehäuse verdeckt die Klemme nicht mehr.
    const hits = raycaster.intersectObjects(handles, true).map((hit) => {
      if (!view?.isActive?.() || !view.remapHit) return hit;
      return view.remapHit(hit);
    });

    for (const hit of hits) {
      const handle = findTerminalHandleRoot(hit.object);
      if (handle?.userData?.terminalKey) return handle;
    }
    return null;
  }

  function applyFeedback() {
    const highlight = draftFromKey || selectedKey;
    resetTerminalFeedback(placedRoot, highlight, hoveredKey);
    const view = uvView();
    const displayRoot = view?.isActive?.() ? view.getDisplayRoot?.() : null;
    if (displayRoot) resetTerminalFeedback(displayRoot, highlight, hoveredKey);
  }

  function publishState(extra: Record<string, unknown> = {}) {
    const selected = parseTerminalKey(selectedKey);
    const hovered = parseTerminalKey(hoveredKey);
    setState({
      selectedTerminalKey: selectedKey,
      hoveredTerminalKey: hoveredKey,
      selectedTerminalLabel: selected ? selectedKey : null,
      hoveredTerminalLabel: hovered ? hoveredKey : null,
      wireDraftFromKey: draftFromKey,
      ...extra,
    });
  }

  function debugLog(msg: string, detail?: unknown) {
    if (typeof console !== "undefined") {
      console.debug(`[klemmen] ${msg}`, detail ?? "");
    }
  }

  function worldPosForKey(key: string): THREE.Vector3 | null {
    const parsed = parseTerminalKey(key);
    if (!parsed) return null;
    const object = findObjectByInstanceId(placedRoot, parsed.instanceId);
    if (!object) return null;
    const def = getComponentDefinition(
      object.userData?.catalogId ||
        object.userData?.definitionId ||
        object.userData?.id,
    );
    const term = def?.terminals.find((t) => t.id === parsed.terminalId);
    if (!term) return null;
    return getTerminalWorldPosition(object, term);
  }

  function tryConnect(fromKey: string, toKey: string): boolean {
    if (!wiring?.addTerminalWire) return false;
    const fromParsed = parseTerminalKey(fromKey);
    const toParsed = parseTerminalKey(toKey);
    const fromObject = fromParsed
      ? findObjectByInstanceId(placedRoot, fromParsed.instanceId)
      : null;
    const toObject = toParsed
      ? findObjectByInstanceId(placedRoot, toParsed.instanceId)
      : null;
    const fromPos = worldPosForKey(fromKey);
    const toPos = worldPosForKey(toKey);
    if (!fromPos || !toPos) {
      setState({
        wiringFeedback: "Klemmen-Position nicht gefunden",
      });
      return false;
    }
    const run = wiring.addTerminalWire({
      fromKey,
      toKey,
      fromPos,
      toPos,
      fromObject,
      toObject,
    });
    return Boolean(run);
  }

  function selectKey(key: string | null) {
    // Prüfung / Duspol: Spitze 1 / Spitze 2 an Klemmen ansetzen
    if (state.mode === "pruefung" && key) {
      selectedKey = key;
      const tip = state.duspolActiveTip === 2 ? 2 : 1;
      const patch =
        tip === 1
          ? {
              duspolTip1Key: key,
              duspolActiveTip: 2 as const,
              selectedTerminalKey: key,
              wiringFeedback: `Spitze 1 → ${key} · jetzt Spitze 2`,
            }
          : {
              duspolTip2Key: key,
              duspolActiveTip: 1 as const,
              selectedTerminalKey: key,
              wiringFeedback: `Spitze 2 → ${key}`,
            };
      applyFeedback();
      debugLog("duspol", patch);
      publishState(patch);
      return;
    }

    // Verdrahtung: Zwei-Klick Start → Ziel
    if (state.mode === "verdrahtung" && key) {
      if (!draftFromKey) {
        draftFromKey = key;
        selectedKey = key;
        applyFeedback();
        debugLog("start", key);
        publishState({
          wiringFeedback: `Startklemme ${key} — jetzt Zielklemme wählen`,
        });
        return;
      }
      if (key === draftFromKey) {
        selectedKey = key;
        applyFeedback();
        publishState({
          wiringFeedback: `Startklemme ${key} — andere Zielklemme wählen`,
        });
        return;
      }
      const fromKey = draftFromKey;
      const connected = tryConnect(fromKey, key);
      draftFromKey = null;
      selectedKey = connected ? null : key;
      applyFeedback();
      debugLog(connected ? "wire" : "wire-fail", `${fromKey} → ${key}`);
      if (!connected) {
        publishState({
          wiringFeedback: `Leitung ${fromKey} → ${key} fehlgeschlagen`,
        });
      } else {
        publishState();
      }
      return;
    }

    selectedKey = key;
    if (!key) draftFromKey = null;
    applyFeedback();
    debugLog("select", key);
    publishState({
      wiringFeedback: key ? `Klemme ${key} ausgewählt` : state.wiringFeedback,
    });
  }

  function restoreControls() {
    if (controls && controlsWasEnabled !== null) {
      controls.enabled = controlsWasEnabled;
      controlsWasEnabled = null;
    }
  }

  function onMove(event: PointerEvent) {
    if (
      state.mode !== "verdrahtung" &&
      state.mode !== "betriebsmittel" &&
      state.mode !== "ansicht" &&
      state.mode !== "pruefung"
    ) {
      if (hoveredKey) {
        hoveredKey = null;
        applyFeedback();
        publishState();
      }
      return;
    }
    // Beim Verschieben/Platzieren keine Klemmen-Hover-Konkurrenz
    if (state.selectionAction === "move" || state.selectedCatalogId) return;

    const handle = pickHandle(event);
    const next = (handle?.userData?.terminalKey as string) || null;
    if (next === hoveredKey) return;
    hoveredKey = next;
    applyFeedback();
    publishState(
      next
        ? {
            hovered: {
              id: next,
              name: `Klemme ${handle?.userData?.terminalLabel || next}`,
              meta: `${handle?.userData?.role || ""} · ${next}`,
            },
          }
        : { hovered: null },
    );
  }

  function onDown(event: PointerEvent) {
    if (event.button !== 0) return;
    downPos = { x: event.clientX, y: event.clientY };
    downOnHandle = false;

    if (
      state.mode !== "verdrahtung" &&
      state.mode !== "betriebsmittel" &&
      state.mode !== "ansicht" &&
      state.mode !== "pruefung"
    ) {
      return;
    }
    if (state.selectionAction === "move" || state.selectedCatalogId) return;

    const handle = pickHandle(event);
    if (!handle) return;

    // OrbitControls darf den Klick nicht „verschlucken“
    downOnHandle = true;
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    if (controls) {
      controlsWasEnabled = controls.enabled;
      controls.enabled = false;
    }
  }

  function onUp(event: PointerEvent) {
    if (event.button !== 0) return;
    const wasHandleDown = downOnHandle;
    const start = downPos;
    downOnHandle = false;
    downPos = null;
    restoreControls();

    if (
      state.mode !== "verdrahtung" &&
      state.mode !== "betriebsmittel" &&
      state.mode !== "ansicht" &&
      state.mode !== "pruefung"
    ) {
      return;
    }
    if (state.selectionAction === "move" || state.selectedCatalogId) return;

    // Auf Handle begonnen: Orbit war aus — etwas mehr Trackpad-Toleranz.
    // Sonst: kurzes Ziehen = Kamera-Geste, kein Klemmen-Klick.
    const dragLimit = wasHandleDown ? 22 : 8;
    if (start) {
      const dragged =
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > dragLimit;
      if (dragged) return;
    }

    const handle = pickHandle(event);
    if (!handle) {
      if (
        state.mode === "verdrahtung" &&
        (selectedKey || draftFromKey) &&
        !wasHandleDown
      ) {
        draftFromKey = null;
        selectKey(null);
        setState({
          wiringFeedback: "Klemmen-Auswahl verworfen · Flächen-Pfad möglich",
        });
      }
      return;
    }

    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }

    const key = handle.userData.terminalKey as string;
    selectKey(key);
  }

  function onLeave() {
    if (!hoveredKey) return;
    hoveredKey = null;
    applyFeedback();
    publishState({ hovered: null });
  }

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  // Capture: vor OrbitControls und Selection, damit Handle-Klicks gewinnen
  canvas.addEventListener("pointerdown", onDown, true);
  canvas.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointerup", restoreControls);

  // Initial sync
  syncTerminalHandlesOnPlaced(placedRoot);

  return {
    getSelectedKey: () => selectedKey,
    getHoveredKey: () => hoveredKey,
    getDraftFromKey: () => draftFromKey,
    selectTerminal(instanceId: string, terminalId: string) {
      selectKey(terminalKey(instanceId, terminalId));
    },
    /** Programmatic connect (tests) */
    connectKeys(fromKey: string, toKey: string) {
      draftFromKey = fromKey;
      selectKey(toKey);
    },
    clearSelection() {
      draftFromKey = null;
      selectKey(null);
    },
    refreshHandles() {
      syncTerminalHandlesOnPlaced(placedRoot);
      applyFeedback();
    },
    dispose() {
      restoreControls();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown, true);
      canvas.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointerup", restoreControls);
    },
  };
}
