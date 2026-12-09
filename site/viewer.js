import * as THREE from "./assets/vendor/package/build/three.module.min.js";
import { GLTFLoader } from "./assets/vendor/package/examples/jsm/loaders/GLTFLoader.js";

import { stageRevision } from "./data.js";

const stageURL = new URL("./assets/stage/", import.meta.url);
let stagePromise;

function loadStage() {
  stagePromise ??= Promise.all([
    fetch(new URL("layout.json", stageURL)).then(response => {
      if (!response.ok) throw new Error("Схема камер недоступна");
      return response.json();
    }),
    new GLTFLoader().loadAsync(new URL(`hall.glb?v=${stageRevision}`, stageURL).href),
  ]).catch(error => {
    stagePromise = undefined;
    throw error;
  });
  return stagePromise;
}

export async function openSeatView({ container, map, seat, moment, signal, reducedMotion, onReady, onArrive }) {
  signal?.throwIfAborted();
  const [layout, asset] = await loadStage();
  signal?.throwIfAborted();

  const viewpoint = layout.seats.find(item => item.id === seat.id);
  if (!viewpoint) throw new Error("Для кресла нет камеры");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#110b0c");
  const hall = asset.scene.clone();
  hall.traverse(object => {
    if (object.isLight) object.intensity *= 0.0058;
    if (object.isSpotLight && object.children[0]) object.target = object.children[0];
  });
  scene.add(hall);
  scene.add(new THREE.HemisphereLight("#ffd6bf", "#26171a", 0.36));

  const camera = new THREE.PerspectiveCamera(layout.fov, 16 / 9, 0.045, 65);
  const target = new THREE.Vector3(...viewpoint.target);
  const endpoint = new THREE.Vector3(...viewpoint.position);
  const canopy = hall.getObjectByName("Overhead_acoustic_canopy") ?? hall.getObjectByName("Overhead acoustic canopy");
  const access = viewpoint.path.map(point => new THREE.Vector3(...point));
  const overhead = new THREE.Vector3(0, 20, 2.4);
  const approach = [overhead, new THREE.Vector3(access[0].x, 13, access[0].z), ...access, endpoint];
  const route = new THREE.CurvePath();
  let previous = approach[0];
  for (let index = 1; index < approach.length - 1; index++) {
    const corner = approach[index];
    const next = approach[index + 1];
    // Give the open-air part of the route longer turns and keep the surveyed
    // clearance close to the rows.
    const inset = Math.min(corner.y > 3.8 ? 0.65 : 0.15,
      previous.distanceTo(corner) / 4, corner.distanceTo(next) / 4);
    const enter = corner.clone().lerp(previous, inset / corner.distanceTo(previous));
    const leave = corner.clone().lerp(next, inset / corner.distanceTo(next));
    route.add(new THREE.LineCurve3(previous, enter));
    route.add(new THREE.CubicBezierCurve3(enter, enter.clone().lerp(corner, 0.58),
      leave.clone().lerp(corner, 0.58), leave));
    previous = leave;
  }
  route.add(new THREE.LineCurve3(previous, endpoint));

  const cameraPose = camera.clone();
  cameraPose.position.copy(overhead);
  cameraPose.rotation.set(-Math.PI / 2, 0, 0);
  const overheadRotation = cameraPose.quaternion.clone();
  cameraPose.position.copy(endpoint);
  cameraPose.lookAt(target);
  const seatedRotation = cameraPose.quaternion.clone();
  const fill = new THREE.AmbientLight("#ffb49a", 1.25);
  scene.add(fill);
  const selectedMaterials = [];
  hall.traverse(object => {
    if (!object.isMesh || !object.name.startsWith(`${seat.id}_`) || !object.material?.emissive) return;
    object.material = object.material.clone();
    object.material.emissive.set("#f19a51");
    selectedMaterials.push(object.material);
  });
  // The GLB repeats eight chair parts across the hall. Draw shared parts as
  // instances and retain the selected chair's individual highlighted materials.
  hall.updateMatrixWorld(true);
  const chairGroups = new Map();
  hall.traverse(object => {
    if (!object.isMesh || !/^r[1-6]s[1-8]_/.test(object.name)
      || object.name.startsWith(`${seat.id}_`) || !object.material?.isMaterial
      || object.material.transparent || object.matrixWorld.determinant() <= 0) return;
    const key = `${object.geometry.id}:${object.material.id}`;
    if (!chairGroups.has(key)) chairGroups.set(key, []);
    chairGroups.get(key).push(object);
  });
  const chairBatches = [];
  for (const chairs of chairGroups.values()) {
    if (chairs.length < 2) continue;
    const batch = new THREE.InstancedMesh(chairs[0].geometry, chairs[0].material, chairs.length);
    chairs.forEach((chair, index) => {
      batch.setMatrixAt(index, chair.matrixWorld);
      chair.visible = false;
    });
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    hall.add(batch);
    chairBatches.push(batch);
  }
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.27, 0.35, 36),
    new THREE.MeshBasicMaterial({ color: "#ffd39b", transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.position.copy(endpoint);
  marker.position.y += 0.06;
  scene.add(marker);
  const actor = scene.getObjectByName("Actor_Moving");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;

  const canvas = renderer.domElement;
  canvas.className = "live-canvas";
  canvas.setAttribute("aria-hidden", "true");
  let disposed = false;
  let frame;
  let progress = reducedMotion ? 1 : 0;
  let flight;
  let visibility = reducedMotion ? 1 : 0;
  canvas.style.opacity = visibility;
  let seatedFov = layout.fov;
  const overheadFocusDepth = overhead.y - 0.95;
  const orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, camera.near, camera.far);
  const perspective = new THREE.Matrix4();

  const surface = container.parentElement;
  const observer = new ResizeObserver(resize);

  function render() {
    if (!disposed) renderer.render(scene, camera);
  }

  function seatCenter(id, bounds) {
    const button = map.querySelector(`.seat[data-seat="${id}"]`);
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return { x: rect.left + rect.width / 2 - bounds.left, y: rect.top + rect.height / 2 - bounds.top };
  }

  function resize() {
    const bounds = surface.getBoundingClientRect();
    if (disposed || !bounds.width || !bounds.height) return;
    const width = Math.min(860, Math.round(bounds.width * Math.min(1.2, window.devicePixelRatio || 1)));
    camera.aspect = bounds.width / bounds.height;
    // Keep at least the horizontal field of the landscape reference on phones.
    const field = Math.tan(THREE.MathUtils.degToRad(layout.fov / 2));
    seatedFov = THREE.MathUtils.radToDeg(2 * Math.atan(field * Math.max(1, (16 / 9) / camera.aspect)));
    const anchor = seatCenter(seat.id, bounds);
    const first = seatCenter("r1s1", bounds);
    const second = seatCenter("r1s2", bounds);
    const nextRow = seatCenter("r2s1", bounds);
    if (anchor && first && second && nextRow) {
      // The starting orthographic projection uses the same horizontal and vertical
      // row pitches as the visible diagram, anchored at the selected chair.
      const byId = id => layout.seats.find(item => item.id === id).position;
      const scaleX = (second.x - first.x) / (byId("r1s2")[0] - byId("r1s1")[0]);
      const scaleZ = (nextRow.y - first.y) / (byId("r2s1")[2] - byId("r1s1")[2]);
      orthographic.left = endpoint.x - overhead.x - anchor.x / scaleX;
      orthographic.right = orthographic.left + bounds.width / scaleX;
      orthographic.top = overhead.z - endpoint.z + anchor.y / scaleZ;
      orthographic.bottom = orthographic.top - bounds.height / scaleZ;
    } else {
      const halfHeight = Math.max(7.7, 5.4 / camera.aspect);
      orthographic.left = -halfHeight * camera.aspect;
      orthographic.right = -orthographic.left;
      orthographic.top = halfHeight;
      orthographic.bottom = -halfHeight;
    }
    orthographic.updateProjectionMatrix();
    renderer.setSize(width, Math.round(width / camera.aspect), false);
    pose(progress);
    render();
  }

  function applyMoment(next) {
    const phase = layout.moments.find(item => item.id === (typeof next === "string" ? next : next?.id));
    if (phase && actor) {
      actor.position.fromArray(phase.actor);
      if (typeof phase.rotation === "number") actor.rotation.y = phase.rotation;
    }
  }

  function setMoment(next) {
    applyMoment(next);
    render();
  }

  function pose(value) {
    progress = value;
    const turn = THREE.MathUtils.smootherstep(value, 0.05, 0.92);
    const highlight = 1 - THREE.MathUtils.smoothstep(value, 0.55, 0.92);
    camera.position.copy(route.getPointAt(value));
    if (canopy) canopy.visible = camera.position.y < 5.85;
    camera.quaternion.slerpQuaternions(overheadRotation, seatedRotation, turn);

    // Match the perspective lens to the plan at chair height before changing
    // its framing. Switching straight to the seated lens shrinks the entire hall.
    const lens = THREE.MathUtils.smootherstep(value, 0.13, 0.88);
    const blend = THREE.MathUtils.smootherstep(value, 0.0, 0.38);
    camera.fov = THREE.MathUtils.lerp(layout.fov, seatedFov, THREE.MathUtils.smoothstep(value, 0.42, 0.98));
    camera.updateProjectionMatrix();
    perspective.copy(camera.projectionMatrix);
    const projection = camera.projectionMatrix.elements;
    const plan = orthographic.projectionMatrix.elements;
    const destination = perspective.elements;
    destination[0] = THREE.MathUtils.lerp(plan[0] * overheadFocusDepth, destination[0], lens);
    destination[5] = THREE.MathUtils.lerp(plan[5] * overheadFocusDepth, destination[5], lens);
    destination[8] = THREE.MathUtils.lerp(-plan[12], destination[8], lens);
    destination[9] = THREE.MathUtils.lerp(-plan[13], destination[9], lens);
    for (let index = 0; index < projection.length; index++) {
      projection[index] = THREE.MathUtils.lerp(plan[index], destination[index] / overheadFocusDepth, blend);
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    fill.intensity = 1.25 * highlight;
    marker.visible = highlight > 0;
    marker.material.opacity = highlight;
    for (const material of selectedMaterials) material.emissiveIntensity = 0.58 * highlight;
  }

  function animate(now) {
    if (disposed) return;
    const firstFrame = flight.lastFrame === undefined;
    const step = Math.min(now - (flight.lastFrame ?? now), 145);
    flight.lastFrame = now;
    flight.elapsed += step;
    const elapsed = flight.elapsed;
    const cue = flight.to === 1 ? 180 : 0;
    const time = THREE.MathUtils.clamp((elapsed - cue) / (flight.duration - cue), 0, 1);
    const eased = THREE.MathUtils.smootherstep(time, 0, 1);
    visibility = flight.to === 1
      ? THREE.MathUtils.smoothstep(elapsed, 0, 280)
      : flight.opacity * (1 - THREE.MathUtils.smoothstep(elapsed, flight.duration - 220, flight.duration));
    canvas.style.opacity = visibility;
    const next = THREE.MathUtils.lerp(flight.from, flight.to, eased);
    if (firstFrame || progress !== next) {
      pose(next);
      render();
    }
    if (time < 1) frame = requestAnimationFrame(animate);
    else flight.done?.();
  }

  function travel(to, duration, done) {
    cancelAnimationFrame(frame);
    flight = { from: progress, to, duration, done, opacity: visibility, elapsed: 0 };
    frame = requestAnimationFrame(animate);
  }

  function returnToOverview(done) {
    travel(0, Math.max(340, 2050 * progress), done);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener("abort", dispose);
    canvas.removeEventListener("webglcontextlost", contextLost);
    cancelAnimationFrame(frame);
    observer.disconnect();
    for (const batch of chairBatches) batch.dispose();
    marker.geometry.dispose();
    marker.material.dispose();
    for (const material of selectedMaterials) material.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  function contextLost(event) {
    event.preventDefault();
    dispose();
    container.dispatchEvent(new CustomEvent("seat-view-lost"));
  }

  try {
    canvas.classList.add("is-ready");
    container.append(canvas);
    applyMoment(moment);
    resize();
    observer.observe(surface);
    canvas.addEventListener("webglcontextlost", contextLost);
    signal?.addEventListener("abort", dispose, { once: true });
    onReady?.();
    if (reducedMotion) onArrive?.();
    else travel(1, 2870, onArrive);
  } catch (error) {
    dispose();
    throw error;
  }

  return { setMoment, returnToOverview, dispose };
}
