import * as THREE from "three";
import { setState, state } from "../state.js";
import {
  findTerminalHandleRoot,
  parseTerminalKey,
  resetTerminalFeedback,
  syncTerminalHandlesOnPlaced,
  terminalKey,
} from "./terminalUtils.ts";

/**
 * Eindeutige Klemmen-Auswahl über instanceId:terminalId
 * mit sichtbarem Hover- und Klick-Feedback.
 *
 * Aktiv in Modus "verdrahtung" (primär) und zusätzlich in
 * "betriebsmittel"/"ansicht", wenn ein Handle getroffen wird —
 * bestehende Geräte-Auswahl bleibt unangetastet, solange kein Handle hit.
 */
export function createTerminalSelection({
  canvas,
  camera,
  placedRoot,
  getUvView,
}: {
  canvas: HTMLCanvasElement;
  camera: THREE.Camera;
  placedRoot: THREE.Object3D;
  getUvView?: (() => { isActive?: () => boolean; getDisplayRoot?: () => THREE.Object3D; remapHit?: (hit: THREE.Intersection) => THREE.Intersection } | null) | null;
}) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hoveredKey: string | null = null;
  let selectedKey: string | null = null;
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
    resetTerminalFeedback(placedRoot, selectedKey, hoveredKey);
    const view = uvView();
    const displayRoot = view?.isActive?.() ? view.getDisplayRoot?.() : null;
    if (displayRoot) resetTerminalFeedback(displayRoot, selectedKey, hoveredKey);
  }

  function publishState(extra: Record<string, unknown> = {}) {
    const selected = parseTerminalKey(selectedKey);
    const hovered = parseTerminalKey(hoveredKey);
    setState({
      selectedTerminalKey: selectedKey,
      hoveredTerminalKey: hoveredKey,
      selectedTerminalLabel: selected
        ? selectedKey
        : null,
      hoveredTerminalLabel: hovered ? hoveredKey : null,
      ...extra,
    });
  }

  function selectKey(key: string | null) {
    selectedKey = key;
    applyFeedback();
    publishState({
      wiringFeedback: key
        ? `Klemme ${key} ausgewählt`
        : state.wiringFeedback,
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
      if (state.mode === "verdrahtung" && selectedKey) {
        selectKey(null);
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
    selectTerminal(instanceId: string, terminalId: string) {
      selectKey(terminalKey(instanceId, terminalId));
    },
    clearSelection() {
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
