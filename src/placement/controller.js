import * as THREE from "three";
import { getCatalogItem, itemDepthM, itemWidthM } from "../catalog/index.js";
import { createFromFactory, createGhostFromFactory } from "../models/factories.js";
import { mcbSpecKey } from "../models/mcbSpec.js";
import { rcdSpecKey } from "../models/rcdSpec.js";
import { rcboSpecKey } from "../models/rcboSpec.js";
import { attachTerminalHandles } from "../lib/terminalUtils.ts";
import { ensureCableEntries } from "../wiring/cableEntries.js";
import { setState, state } from "../state.js";
import { poseOnDinRail, poseOnLochblech } from "./snap.js";
import { MM, TE } from "../units.js";

function findMountRoot(object) {
  let current = object;
  while (current) {
    if (current.userData?.mount) return current;
    current = current.parent;
  }
  return null;
}

function findDinRail(object) {
  let current = object;
  while (current) {
    if (current.userData?.mount === "din") return current;
    current = current.parent;
  }
  return null;
}

/**
 * Betriebsmittel placement: select from catalog → ghost on raycast → click to commit.
 * After place: catalog selection is cleared. Move/replace via selection controller.
 */
export function createPlacementController({
  canvas,
  camera,
  scene,
  placedRoot,
  controls,
  getSelection,
  getUvView,
}) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let ghost = null;
  let lastPose = null;

  function uvView() {
    return typeof getUvView === "function" ? getUvView() : getUvView;
  }

  function remapHits(hits) {
    const view = uvView();
    if (!view?.isActive?.() || !view.remapHit) return hits;
    return hits.map((hit) => view.remapHit(hit));
  }

  function clearGhost() {
    if (ghost) {
      ghost.removeFromParent();
      ghost = null;
    }
    lastPose = null;
  }

  function factoryOpts(item) {
    if (item?.factory === "controlStation") return { slots: state.stationSlots };
    if (item?.factory === "rcbo1p") return { spec: state.rcboSpec };
    if (item?.factory === "mcb1p" || item?.factory === "mcb3p") return { spec: state.mcbSpec };
    if (item?.factory === "rcd4p") return { spec: state.rcdSpec };
    return {};
  }

  function configKey(item) {
    if (item?.factory === "controlStation") return (state.stationSlots || []).join(",");
    if (item?.factory === "rcbo1p") return rcboSpecKey(state.rcboSpec);
    if (item?.factory === "mcb1p" || item?.factory === "mcb3p") return mcbSpecKey(state.mcbSpec);
    if (item?.factory === "rcd4p") return rcdSpecKey(state.rcdSpec);
    return "";
  }

  function ensureGhost(item) {
    const slotKey = configKey(item);
    if (ghost && ghost.userData._catalogId === item.id && ghost.userData._slotKey === slotKey) return ghost;
    clearGhost();
    if (!item?.factory || !item.placeable) return null;
    ghost = createGhostFromFactory(item.factory, factoryOpts(item));
    if (!ghost) return null;
    ghost.userData._catalogId = item.id;
    ghost.userData._slotKey = slotKey;
    ghost.userData.ghost = true;
    ghost.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = false;
        c.receiveShadow = false;
      }
    });
    scene.add(ghost);
    return ghost;
  }

  function setPointer(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function railSpans(rail, ignore) {
    const spans = [];
    if (!rail) return spans;
    for (const child of rail.children) {
      if (child === ignore || child.userData?.ghost) continue;
      let skip = false;
      let node = child;
      while (node) {
        if (node === ignore) skip = true;
        node = node.parent;
      }
      if (skip || !child.userData?.catalogId || !child.userData?.placed) continue;
      const placed = getCatalogItem(child.userData.catalogId);
      const width =
        child.userData.placement?.widthM ||
        (placed?.abutting && placed.widthMm ? placed.widthMm * MM : (placed?.te || 1) * TE);
      spans.push({
        left: child.position.x - width / 2,
        right: child.position.x + width / 2,
      });
    }
    return spans;
  }

  function resolvePose(item, hits, { exact = false, ignore = null } = {}) {
    if (!hits.length) return null;
    const mountWanted = item.mount;

    if (mountWanted === "din" || mountWanted === "both") {
      for (const hit of hits) {
        const rail = findDinRail(hit.object);
        if (rail) {
          const local = rail.worldToLocal(hit.point.clone());
          if (item.abutting) {
            return poseOnDinRail(rail, local, {
              abutting: true,
              widthM: itemWidthM(item),
              widthMm: item.widthMm,
              exact,
              railLength: rail.userData?.railLength,
              spans: railSpans(rail, ignore),
            });
          }
          return poseOnDinRail(rail, local, {
            teWidth: item.te || 1,
            exact,
            railLength: rail.userData?.railLength,
            spans: railSpans(rail, ignore),
          });
        }
      }
      if (mountWanted === "din") return null;
    }

    for (const hit of hits) {
      const mount = findMountRoot(hit.object);
      if (!mount || mount.userData.mount !== "lochblech") continue;
      const face = mount.userData.face;
      if (!face) continue;
      return poseOnLochblech(face, hit.point, itemDepthM(item), {
        exact,
        catalogId: item.id,
        factory: item.factory,
        kind: item.kind,
      });
    }
    return null;
  }

  function applyPoseToObject(object, pose) {
    if (pose.parent) {
      pose.parent.add(object);
    } else {
      placedRoot.add(object);
    }
    object.position.set(pose.position.x, pose.position.y, pose.position.z);
    object.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
    object.userData.baseRotation = {
      x: pose.rotation.x,
      y: pose.rotation.y,
      z: pose.rotation.z,
    };
  }

  function onMove(event) {
    if (state.mode !== "betriebsmittel" || !state.selectedCatalogId) {
      clearGhost();
      return;
    }
    const item = getCatalogItem(state.selectedCatalogId);
    if (!item?.placeable) {
      clearGhost();
      return;
    }

    setPointer(event);
    raycaster.setFromCamera(pointer, camera);
    const hits = remapHits(
      raycaster.intersectObjects(scene.children, true).filter((h) => {
        let o = h.object;
        while (o) {
          if (o.userData?.ghost || o === ghost) return false;
          o = o.parent;
        }
        return true;
      }),
    );

    const pose = resolvePose(item, hits);
    lastPose = pose;
    const g = ensureGhost(item);
    if (!g) return;

    if (!pose) {
      g.visible = false;
      const onRail = hits.some((hit) => findDinRail(hit.object));
      setState({
        placementFeedback: onRail ? "Diese Schiene ist voll" : "Keine passende Montagefläche",
      });
      return;
    }

    g.visible = true;
    if (pose.parent) {
      const view = uvView();
      const displayParent =
        view?.isActive?.() && pose.rowIndex != null ? view.displayRailFor?.(pose.rowIndex) : null;
      const visualParent = displayParent || pose.parent;
      const worldPos = new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z);
      visualParent.localToWorld(worldPos);
      g.position.copy(worldPos);
      g.quaternion.copy(visualParent.getWorldQuaternion(new THREE.Quaternion()));
    } else {
      if (g.parent !== scene) scene.add(g);
      g.position.set(pose.position.x, pose.position.y, pose.position.z);
      g.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
    }
    setState({ placementFeedback: pose.feedback });
  }

  let downPos = null;

  function onDown(event) {
    if (event.button !== 0) return;
    downPos = { x: event.clientX, y: event.clientY };
  }

  function hitsFromEvent(event, ignoreRoot) {
    setPointer(event);
    raycaster.setFromCamera(pointer, camera);
    const raw = raycaster.intersectObjects(scene.children, true).filter((h) => {
      let o = h.object;
      while (o) {
        if (o.userData?.ghost || o === ghost || o === ignoreRoot) return false;
        o = o.parent;
      }
      return true;
    });
    return remapHits(raw);
  }

  function onClick(event) {
    if (state.mode !== "betriebsmittel" || event.button !== 0) return;
    const selection = getSelection?.();
    const moving = state.selectionAction === "move" && selection?.getSelected();
    if (!moving && !state.selectedCatalogId) return;
    if (downPos) {
      const dragged = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y) > 8;
      downPos = null;
      if (dragged) return;
    }

    if (moving) {
      if (selection.dragMoved?.() || selection.suppressClickMove?.()) {
        clearGhost();
        return;
      }
      const selected = selection.getSelected();
      const item = getCatalogItem(selected.userData?.catalogId);
      if (!item?.placeable) return;
      const pose = resolvePose(item, hitsFromEvent(event, selected), { exact: true });
      if (!pose) return;
      selection.moveToPose(pose);
      selection.keepSelectionAfterClick?.();
      clearGhost();
      return;
    }

    const item = getCatalogItem(state.selectedCatalogId);
    if (!item?.placeable) return;

    const hits = hitsFromEvent(event);
    // Let selection take clicks on existing Betriebsmittel (edit / Charakteristik).
    for (const hit of hits) {
      let node = hit.object;
      while (node) {
        const data = node.userData || {};
        if (data.mount === "din") break;
        if (
          (data.placed || data.selectable) &&
          !data.container &&
          (data.kind === "dinDevice" ||
            data.kind === "terminal" ||
            data.kind === "surfaceDevice" ||
            data.kind === "junctionBox" ||
            data.kind === "cableClamp" ||
            data.kind === "clamp" ||
            data.catalogId)
        ) {
          clearGhost();
          return;
        }
        node = node.parent;
      }
    }

    const pose = resolvePose(item, hits) || lastPose;
    if (!pose) return;

    // Move existing selection
    if (state.selectionAction === "move" && selection?.getSelected()) {
      if (selection.dragMoved?.() || selection.suppressClickMove?.()) {
        clearGhost();
        return;
      }
      selection.moveToPose(pose);
      selection.keepSelectionAfterClick?.();
      clearGhost();
      return;
    }

    // Replace: catalog chosen while replace action active
    if (state.selectionAction === "replace" && selection?.getSelected()) {
      const object = createFromFactory(item.factory, factoryOpts(item));
      if (!object) return;
      attachTerminalHandles(object);
      selection.applyMoveOrReplace(pose, object, item);
      clearGhost();
      return;
    }

    const object = createFromFactory(item.factory, factoryOpts(item));
    if (!object) return;
    applyPoseToObject(object, pose);
    object.userData.placed = true;
    object.userData.catalogId = item.id;
    object.userData.placement = {
      mount: pose.mount,
      face: pose.face,
      teIndex: pose.teIndex,
      abutting: pose.abutting,
      feedback: pose.feedback,
      railLetter: pose.railLetter,
      rowIndex: pose.rowIndex,
    };
    attachTerminalHandles(object);
    ensureCableEntries(object);
    if (pose.rotation) {
      object.userData.baseRotation = {
        x: pose.rotation.x,
        y: pose.rotation.y,
        z: pose.rotation.z,
      };
    }

    // Reset catalog selection after place
    clearGhost();
    setState({
      selectedCatalogId: null,
      placementFeedback: `Platziert: ${item.label} · ${pose.feedback}`,
      placedCount: (state.placedCount || 0) + 1,
    });
  }

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onClick);

  return {
    clearGhost,
    resolvePose,
    poseAtEvent(event, item, { exact = false, ignore = null } = {}) {
      return resolvePose(item, hitsFromEvent(event, ignore), { exact, ignore });
    },
    listDinRails() {
      const rails = [];
      scene.traverse((object) => {
        if (object.userData?.mount === "din" && object.userData.railLength) rails.push(object);
      });
      return rails;
    },
    dispose() {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onClick);
      clearGhost();
    },
  };
}
