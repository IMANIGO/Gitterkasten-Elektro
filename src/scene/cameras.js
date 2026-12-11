import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EBOX, EBOX_CENTER_Y, EBOX_FLOOR_Y } from "../layout.js";
import { setState, state } from "../state.js";
import { UV_STAGE_CAMERA } from "./uvIsolate.js";

const cx = 0;
const cy = EBOX_CENTER_Y;
const cz = EBOX.depth / 2;

const PRESETS = {
  gesamt: {
    position: new THREE.Vector3(1.15, 1.55, 1.55),
    target: new THREE.Vector3(cx, cy - 0.05, cz),
  },
  uv: {
    position: UV_STAGE_CAMERA.position.clone(),
    target: UV_STAGE_CAMERA.target.clone(),
  },
  draufsicht: {
    position: new THREE.Vector3(0.0, EBOX_FLOOR_Y + 1.35, cz + 0.05),
    target: new THREE.Vector3(0.0, EBOX_FLOOR_Y + 0.02, cz),
  },
};

export const cameraPresets = PRESETS;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Trackpad-/Maus-Bedienung:
 * - Zwei-Finger-Scroll / Wheel → Orbit drehen
 * - Pinch (ctrl+wheel auf macOS / Touch-Pinch) → Zoom
 * - Primär ziehen = Pan, Rechts = Drehen
 * Klemmen-Klicks bleiben über controls.enabled ungestört.
 */
function bindTrackpadOrbit(canvas, camera, controls) {
  // OrbitControls-Wheel (Zoom) aus — Wheel mappen wir selbst
  controls.enableZoom = false;

  const spherical = new THREE.Spherical();
  const offset = new THREE.Vector3();

  function dollyBy(deltaY) {
    if (!controls.enabled) return;
    const factor = Math.exp(deltaY * 0.002 * (controls.zoomSpeed || 1));
    offset.copy(camera.position).sub(controls.target);
    const next = THREE.MathUtils.clamp(
      offset.length() * factor,
      controls.minDistance,
      controls.maxDistance,
    );
    offset.setLength(next);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }

  function rotateBy(dx, dy) {
    if (!controls.enabled || !controls.enableRotate) return;
    offset.copy(camera.position).sub(controls.target);
    spherical.setFromVector3(offset);
    const h = Math.max(1, controls.domElement.clientHeight);
    const rotSpeed = controls.rotateSpeed || 1;
    spherical.theta -= ((2 * Math.PI * dx) / h) * rotSpeed;
    spherical.phi -= ((2 * Math.PI * dy) / h) * rotSpeed;
    spherical.phi = Math.max(
      controls.minPolarAngle,
      Math.min(controls.maxPolarAngle, spherical.phi),
    );
    spherical.makeSafe();
    offset.setFromSpherical(spherical);
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
    controls.update();
  }

  function onWheel(event) {
    if (!controls.enabled) return;
    event.preventDefault();
    // Pinch-Zoom (Trackpad) = wheel + ctrlKey
    if (event.ctrlKey || event.metaKey) {
      dollyBy(event.deltaY);
      return;
    }
    // Zwei-Finger-Scroll / Mausrad → Orbit
    rotateBy(event.deltaX, event.deltaY);
  }

  canvas.addEventListener("wheel", onWheel, { passive: false });
  controls._trackpad = { dollyBy, rotateBy, dispose: () => canvas.removeEventListener("wheel", onWheel) };
  controls.trackpadWheelRotates = true;
  controls.trackpadPinchZooms = true;
}

export function createCamera(canvas) {
  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.02, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.2;
  controls.maxDistance = 5;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.9;
  controls.zoomSpeed = 1.1;
  // Trackpad/Maus: Primär ziehen = Verschieben, Rechts/Sekundär = Drehen
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.PAN,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.ROTATE,
  };
  // Touch: ein Finger = Pan, Pinch (zwei Finger) = Zoom/Pan — ohne Orbit-Konflikt
  controls.touches = {
    ONE: THREE.TOUCH.PAN,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };
  controls.target.copy(PRESETS.gesamt.target);
  camera.position.copy(PRESETS.gesamt.position);
  controls.update();

  bindTrackpadOrbit(canvas, camera, controls);

  const anim = {
    active: false,
    t: 0,
    duration: 0.85,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
  };

  function applyPreset(id, { animate = true } = {}) {
    const preset = PRESETS[id];
    if (!preset) return;
    setState({ cameraPreset: id });
    if (!animate) {
      camera.position.copy(preset.position);
      controls.target.copy(preset.target);
      controls.update();
      return;
    }
    anim.fromPos.copy(camera.position);
    anim.toPos.copy(preset.position);
    anim.fromTarget.copy(controls.target);
    anim.toTarget.copy(preset.target);
    anim.t = 0;
    anim.active = true;
  }

  function update(dt) {
    if (anim.active) {
      anim.t += dt / anim.duration;
      const k = easeInOutCubic(Math.min(1, anim.t));
      camera.position.lerpVectors(anim.fromPos, anim.toPos, k);
      controls.target.lerpVectors(anim.fromTarget, anim.toTarget, k);
      if (anim.t >= 1) anim.active = false;
    }
    controls.update();
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }

  window.addEventListener("resize", resize);

  return { camera, controls, applyPreset, update, resize, getPreset: () => state.cameraPreset };
}
