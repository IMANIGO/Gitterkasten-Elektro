import * as THREE from "three";
import { setState, state } from "../state.js";
import { getComponentDefinition } from "../data/components.ts";
import {
  findObjectByInstanceId,
} from "./circuitScene.ts";
import {
  findTerminalHandleRoot,
  getTerminalWorldPosition,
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
    }) => unknown;
  } | null;
}) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hoveredKey: string | null = null;
  let selectedKey: string | null = null;
  /** Erste Klemme einer Klemmen-Verdrahtung */
  let draftFromKey: string | null = null;
  let downPos: { x: number; y: number } | null = null;

  function uvView() {
    return typeof getUvView === "function" ? getUvView() : getUvView;
  }

  function setPointer(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function pickHandle(event: PointerEvent): THREE.Object3D | null {
    syncTerminalHandlesOnPlaced(placedRoot);
    setPointer(event);
    raycaster.setFromCamera(pointer, camera);
    const view = uvView();
    const targets: THREE.Object3D[] = [placedRoot];
    const displayRoot =
      view?.isActive?.() ? view.getDisplayRoot?.() || null : null;
    if (displayRoot) targets.push(displayRoot);

    const hits = raycaster.intersectObjects(targets, true).map((hit) => {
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
    const fromPos = worldPosForKey(fromKey);
    const toPos = worldPosForKey(toKey);
    if (!fromPos || !toPos) {
      setState({
        wiringFeedback: "Klemmen-Position nicht gefunden",
      });
      return false;
    }
    const run = wiring.addTerminalWire({ fromKey, toKey, fromPos, toPos });
    return Boolean(run);
  }

  function selectKey(key: string | null) {
    // Verdrahtung: Zwei-Klick Start → Ziel
    if (state.mode === "verdrahtung" && key) {
      if (!draftFromKey) {
        draftFromKey = key;
        selectedKey = key;
        applyFeedback();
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
    publishState({
      wiringFeedback: key ? `Klemme ${key} ausgewählt` : state.wiringFeedback,
    });
  }

  function onMove(event: PointerEvent) {
    if (
      state.mode !== "verdrahtung" &&
      state.mode !== "betriebsmittel" &&
      state.mode !== "ansicht"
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
        : {},
    );
  }

  function onDown(event: PointerEvent) {
    if (event.button !== 0) return;
    downPos = { x: event.clientX, y: event.clientY };
  }

  function onUp(event: PointerEvent) {
    if (event.button !== 0) return;
    if (
      state.mode !== "verdrahtung" &&
      state.mode !== "betriebsmittel" &&
      state.mode !== "ansicht"
    ) {
      return;
    }
    if (state.selectionAction === "move" || state.selectedCatalogId) return;

    if (downPos) {
      const dragged =
        Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y) > 8;
      downPos = null;
      if (dragged) return;
    }

    const handle = pickHandle(event);
    if (!handle) {
      if (state.mode === "verdrahtung" && (selectedKey || draftFromKey)) {
        draftFromKey = null;
        selectKey(null);
        setState({ wiringFeedback: "Klemmen-Auswahl verworfen · Flächen-Pfad möglich" });
      }
      return;
    }

    const key = handle.userData.terminalKey as string;
    event.stopPropagation();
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
  canvas.addEventListener("pointerdown", onDown, true);
  canvas.addEventListener("pointerup", onUp, true);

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
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown, true);
      canvas.removeEventListener("pointerup", onUp, true);
    },
  };
}
