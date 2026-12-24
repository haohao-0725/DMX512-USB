import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FixtureDefinition, PatchedFixture, StageLayout } from '../types';

interface Stage3DPreviewProps {
  stage: StageLayout;
  patch: PatchedFixture[];
  library: FixtureDefinition[];
  channels: number[];
  heightClass?: string;
}

const COLOR_WHEEL_HEX: { max: number; hex: number }[] = [
  { max: 9, hex: 0xf5f5f0 },
  { max: 19, hex: 0xe04848 },
  { max: 29, hex: 0x3b7ddd },
  { max: 39, hex: 0x38a860 },
  { max: 49, hex: 0xe6c645 },
  { max: 59, hex: 0xe08030 },
];

const WASH_BASE_CONE_LEN = 5.0;
const PAR_BASE_CONE_LEN = 5.0;
const BEAM_BASE_CONE_LEN = 6.2;

/** Builds a vertical alpha-falloff texture so volumetric light cones fade softly toward the floor. */
function createBeamFalloffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a soft radial gradient texture so floor pools blend naturally without sharp cutout rims. */
function createFloorSpotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.42, 'rgba(255,255,255,0.48)');
  grad.addColorStop(0.78, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface RigNode {
  patch: PatchedFixture;
  category: 'wash' | 'par' | 'moving-head' | 'other';
  baseConeLen: number;
  coneMesh: THREE.Mesh;
  coneMat: THREE.MeshBasicMaterial;
  spotMesh: THREE.Mesh;
  spotMat: THREE.MeshBasicMaterial;
  lensMats: THREE.MeshBasicMaterial[];
  aimObject: THREE.Object3D;
  panPivot?: THREE.Group;
  tiltPivot?: THREE.Group;
  staticOnFloor: boolean;
  lastVisualKey: string;
  lastAngleKey: string;
}

function slotAt(channels: number[], address: number, offset: number): number {
  return channels[address - 1 + (offset - 1)] ?? 0;
}

const DEG2RAD = Math.PI / 180;
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const LOCAL_BEAM_DIR = new THREE.Vector3(0, -1, 0);

/** Creates a cylinder strut stretching accurately between two 3D points `a` and `b`. */
function createStrut(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
  return mesh;
}

export const Stage3DPreview = memo(function Stage3DPreview({
  stage,
  patch,
  library,
  channels,
  heightClass = 'h-[360px]',
}: Stage3DPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const channelsRef = useRef<number[]>(channels);
  const stageRef = useRef<StageLayout>(stage);
  const patchRef = useRef<PatchedFixture[]>(patch);
  const libraryRef = useRef<FixtureDefinition[]>(library);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const markDirtyRef = useRef<(() => void) | null>(null);

  channelsRef.current = channels;
  stageRef.current = stage;
  patchRef.current = patch;
  libraryRef.current = library;

  const visibleCount = useMemo(() => {
    const map = new Map(stage.placements.map((pl) => [pl.fixtureId, pl.visible !== false]));
    return patch.filter((p) => map.get(p.id) ?? true).length;
  }, [stage.placements, patch]);

  // Rebuild WebGL scene strictly when layout, coordinates, or visibility flags change.
  const layoutKey = useMemo(() => {
    return JSON.stringify({
      w: stage.stageWidth,
      d: stage.stageDepth,
      s: stage.supports.map((s) => [s.id, s.kind, s.x, s.y, s.z, s.rotationYDeg, s.width, s.height]),
      p: stage.placements.map((pl) => [
        pl.fixtureId,
        pl.x,
        pl.y,
        pl.z,
        pl.yawDeg,
        pl.pitchDeg,
        pl.visible !== false,
      ]),
      f: patch.map((p) => [p.id, p.fixtureId, p.address]),
    });
  }, [stage, patch]);

  const setCameraPreset = (preset: 'audience' | 'top' | 'side' | 'reset') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === 'audience' || preset === 'reset') {
      cam.position.set(0, 4.0, 10.6);
      ctrl.target.set(0, 1.6, -0.2);
    } else if (preset === 'top') {
      cam.position.set(0, 12.2, 1.2);
      ctrl.target.set(0, 0, 0);
    } else if (preset === 'side') {
      cam.position.set(10.8, 3.2, 0.5);
      ctrl.target.set(0, 1.6, -0.2);
    }
    ctrl.update();
    markDirtyRef.current?.();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f0f10);
    scene.fog = new THREE.Fog(0x0f0f10, 20, 38);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 60);
    camera.position.set(0, 4.0, 10.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.6, -0.2);
    controls.minDistance = 3;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();
    controlsRef.current = controls;

    // Demand-render tracking: keeps GPU usage near 0% when scene and DMX channels are idle.
    let needsRender = true;
    let isInteracting = false;
    let dampingUntil = performance.now() + 200;
    let lastChannelsRef: number[] | null = null;
    let anyStrobing = false;
    const markDirty = () => {
      needsRender = true;
      dampingUntil = performance.now() + 900;
    };
    const onControlStart = () => {
      isInteracting = true;
      markDirty();
    };
    const onControlEnd = () => {
      isInteracting = false;
      dampingUntil = performance.now() + 900;
    };
    controls.addEventListener('change', markDirty);
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);
    markDirtyRef.current = markDirty;

    // Brighter neutral stage work lights so silver aluminum stands stay clearly readable.
    scene.add(new THREE.AmbientLight(0xe4e4e7, 0.95));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.65);
    keyLight.position.set(5, 11, 8);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xc8ccd6, 0.3);
    fillLight.position.set(-6, 5, -5);
    scene.add(fillLight);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const beamFadeTex = createBeamFalloffTexture();
    const spotFadeTex = createFloorSpotTexture();

    const rigNodesRef: { current: RigNode[] } = { current: [] };

    const disposeGroup = (group: THREE.Group) => {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
          disposedGeos.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (!disposedMats.has(mat)) {
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
      });
      group.clear();
    };

    const tmpOrigin = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpDir = new THREE.Vector3();

    /** Projects exact world-space ray of a fixture lens onto the stage floor (y = 0) and fits cone length & elliptical spot footprint. */
    const alignFloorSpot = (node: RigNode, showSpot: boolean, scaleCone: boolean) => {
      node.aimObject.updateWorldMatrix(true, false);
      node.aimObject.getWorldPosition(tmpOrigin);
      node.aimObject.getWorldQuaternion(tmpQuat);
      tmpDir.copy(LOCAL_BEAM_DIR).applyQuaternion(tmpQuat).normalize();

      if (tmpDir.y < -0.08 && tmpOrigin.y > 0.05) {
        const t = -tmpOrigin.y / tmpDir.y;
        const clampedT = Math.min(t, 16);
        const hitX = tmpOrigin.x + tmpDir.x * t;
        const hitZ = tmpOrigin.z + tmpDir.z * t;
        const st = stageRef.current;
        const onFloor =
          t > 0 &&
          t < 24 &&
          Math.abs(hitX) <= st.stageWidth / 2 + 1.8 &&
          Math.abs(hitZ) <= st.stageDepth / 2 + 1.8;

        if (scaleCone) {
          const lenScale = Math.max(0.2, Math.min(3.0, clampedT / node.baseConeLen));
          if (node.category === 'moving-head') {
            node.coneMesh.scale.set(1, lenScale, 1);
          } else {
            // Keep opening angle realistic while terminating flush on the floor plane.
            const radScale = Math.max(0.55, Math.min(1.45, Math.sqrt(lenScale)));
            node.coneMesh.scale.set(radScale, lenScale, radScale);
          }
        }
        node.spotMesh.visible = onFloor && showSpot;
        if (onFloor) {
          node.spotMesh.position.set(hitX, 0.025, hitZ);
          const horizLen = Math.hypot(tmpDir.x, tmpDir.z);
          if (horizLen > 0.04) {
            node.spotMesh.rotation.set(0, Math.atan2(tmpDir.x, tmpDir.z), 0);
          } else {
            node.spotMesh.rotation.set(0, 0, 0);
          }
          const stretchZ = Math.max(1, Math.min(2.2, 1 / Math.abs(tmpDir.y)));
          const poolScale = node.category === 'moving-head' ? 1 : Math.max(0.7, Math.min(1.4, Math.sqrt(t / node.baseConeLen)));
          node.spotMesh.scale.set(poolScale, 1, poolScale * stretchZ);
        }
        return onFloor;
      }
      if (scaleCone) {
        node.coneMesh.scale.set(1, 1, 1);
      }
      node.spotMesh.visible = false;
      return false;
    };

    (container as HTMLDivElement & { __rebuild?: () => void }).__rebuild = () => {
      disposeGroup(dynamicGroup);
      rigNodesRef.current = [];

      const st = stageRef.current;
      const pf = patchRef.current;
      const lib = libraryRef.current;
      const defMap = new Map(lib.map((d) => [d.id, d]));

      // Stage floor & subtle grid
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(st.stageWidth, st.stageDepth),
        new THREE.MeshStandardMaterial({ color: 0x1e1e21, roughness: 0.9, metalness: 0.05 }),
      );
      floor.rotation.x = -Math.PI / 2;
      dynamicGroup.add(floor);

      const grid = new THREE.GridHelper(
        Math.max(st.stageWidth, st.stageDepth),
        Math.round(Math.max(st.stageWidth, st.stageDepth)),
        0x3e4047,
        0x2a2b30,
      );
      grid.position.y = 0.01;
      dynamicGroup.add(grid);

      // Rear backdrop curtain
      const backdrop = new THREE.Mesh(
        new THREE.PlaneGeometry(st.stageWidth, 5.2),
        new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 1 }),
      );
      backdrop.position.set(0, 2.6, -st.stageDepth / 2);
      dynamicGroup.add(backdrop);

      // Brighter brushed-aluminum stands & clamps so tripod/truss silhouettes read cleanly.
      const trussMat = new THREE.MeshStandardMaterial({
        color: 0xaab0bc,
        roughness: 0.35,
        metalness: 0.55,
      });
      const standMat = new THREE.MeshStandardMaterial({
        color: 0x858b96,
        roughness: 0.4,
        metalness: 0.45,
      });
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x454952,
        roughness: 0.5,
        metalness: 0.35,
      });

      for (const sup of st.supports) {
        const g = new THREE.Group();
        g.position.set(sup.x, 0, sup.z);
        g.rotation.y = sup.rotationYDeg * DEG2RAD;

        if (sup.kind === 'tripod') {
          // Center vertical mast
          const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.036, 0.042, sup.height, 12),
            standMat,
          );
          pole.position.y = sup.height / 2;
          g.add(pole);

          // Collars where legs attach and spread
          const hubY = Math.min(0.95, sup.height * 0.34);
          const spreaderY = hubY * 0.36;
          const legRadius = 0.68;
          const hubPt = new THREE.Vector3(0, hubY, 0);
          const spreaderPt = new THREE.Vector3(0, spreaderY, 0);

          const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.1, 12), trussMat);
          collar.position.copy(hubPt);
          g.add(collar);

          // Three properly downward-splayed tripod legs reaching y=0 floor + spreader struts.
          for (let i = 0; i < 3; i++) {
            const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
            const footPt = new THREE.Vector3(
              Math.sin(angle) * legRadius,
              0,
              Math.cos(angle) * legRadius,
            );
            g.add(createStrut(hubPt, footPt, 0.026, standMat));
            const midLegPt = hubPt.clone().lerp(footPt, 0.52);
            g.add(createStrut(spreaderPt, midLegPt, 0.015, trussMat));
          }

          // Top T-bar crossbeam
          const bar = new THREE.Mesh(new THREE.BoxGeometry(sup.width, 0.065, 0.065), trussMat);
          bar.position.y = sup.height;
          g.add(bar);
        } else if (sup.kind === 'truss') {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(sup.width, 0.18, 0.18), trussMat);
          beam.position.y = sup.height;
          g.add(beam);
          const half = sup.width / 2;
          for (const side of [-half, half]) {
            const tower = new THREE.Mesh(
              new THREE.BoxGeometry(0.16, sup.height, 0.16),
              trussMat,
            );
            tower.position.set(side, sup.height / 2, 0);
            g.add(tower);
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.55), standMat);
            plate.position.set(side, 0.03, 0);
            g.add(plate);
          }
        } else {
          const base = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.5, sup.width), 0.1, 0.5),
            standMat,
          );
          base.position.y = 0.05;
          g.add(base);
        }
        dynamicGroup.add(g);
      }

      const placementMap = new Map(st.placements.map((pl) => [pl.fixtureId, pl]));
      const washConeGeo = new THREE.ConeGeometry(0.95, WASH_BASE_CONE_LEN, 16, 1, true);
      washConeGeo.translate(0, -WASH_BASE_CONE_LEN / 2, 0);
      const parConeGeo = new THREE.ConeGeometry(0.82, PAR_BASE_CONE_LEN, 16, 1, true);
      parConeGeo.translate(0, -PAR_BASE_CONE_LEN / 2, 0);
      const beamConeGeo = new THREE.ConeGeometry(0.36, BEAM_BASE_CONE_LEN, 16, 1, true);
      beamConeGeo.translate(0, -BEAM_BASE_CONE_LEN / 2, 0);
      const boxGeo = new THREE.BoxGeometry(0.32, 0.24, 0.28);
      const lensDotGeo = new THREE.CircleGeometry(0.036, 12);
      const floorSpotGeo = new THREE.CircleGeometry(0.95, 24).rotateX(-Math.PI / 2);

      pf.forEach((p, idx) => {
        const pl = placementMap.get(p.id) ?? {
          fixtureId: p.id,
          x: ((idx % 4) - 1.5) * 1.6,
          y: 2.8,
          z: 0,
          yawDeg: 0,
          pitchDeg: 0,
          visible: true,
        };
        if (pl.visible === false) {
          return;
        }

        const def = defMap.get(p.fixtureId);
        const cat =
          def?.category === 'wash'
            ? 'wash'
            : def?.category === 'par'
              ? 'par'
              : def?.category === 'moving-head'
                ? 'moving-head'
                : 'other';

        const root = new THREE.Group();
        root.position.set(pl.x, pl.y, pl.z);
        root.rotation.order = 'YXZ';
        root.rotation.y = pl.yawDeg * DEG2RAD;
        root.rotation.x = pl.pitchDeg * DEG2RAD;

        if (cat === 'moving-head') {
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), bodyMat);
          base.position.y = 0.08;
          root.add(base);

          const panPivot = new THREE.Group();
          const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.26, 0.14), bodyMat);
          yoke.position.y = -0.14;
          panPivot.add(yoke);

          const tiltPivot = new THREE.Group();
          tiltPivot.position.y = -0.26;
          const head = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.34, 14), bodyMat);
          head.position.y = -0.12;
          tiltPivot.add(head);

          const coneMat = new THREE.MeshBasicMaterial({
            color: 0xf5f5f0,
            map: beamFadeTex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.FrontSide,
          });
          const coneMesh = new THREE.Mesh(beamConeGeo, coneMat);
          tiltPivot.add(coneMesh);

          const lensMat = new THREE.MeshBasicMaterial({ color: 0x52525b });
          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 14), lensMat);
          lens.rotation.x = Math.PI / 2;
          lens.position.y = -0.3;
          tiltPivot.add(lens);

          panPivot.add(tiltPivot);
          root.add(panPivot);
          dynamicGroup.add(root);

          const spotMat = new THREE.MeshBasicMaterial({
            color: 0xf5f5f0,
            map: spotFadeTex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const spotMesh = new THREE.Mesh(
            new THREE.CircleGeometry(0.54, 20).rotateX(-Math.PI / 2),
            spotMat,
          );
          spotMesh.visible = false;
          dynamicGroup.add(spotMesh);

          rigNodesRef.current.push({
            patch: p,
            category: 'moving-head',
            baseConeLen: BEAM_BASE_CONE_LEN,
            coneMesh,
            coneMat,
            spotMesh,
            spotMat,
            lensMats: [lensMat],
            aimObject: tiltPivot,
            panPivot,
            tiltPivot,
            staticOnFloor: false,
            lastVisualKey: '',
            lastAngleKey: '',
          });
        } else {
          root.add(new THREE.Mesh(boxGeo, bodyMat));
          const coneGeo = cat === 'wash' ? washConeGeo : parConeGeo;
          const baseConeLen = cat === 'wash' ? WASH_BASE_CONE_LEN : PAR_BASE_CONE_LEN;
          const coneMat = new THREE.MeshBasicMaterial({
            color: cat === 'wash' ? 0xeed298 : 0xffffff,
            map: beamFadeTex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.FrontSide,
          });
          const coneMesh = new THREE.Mesh(coneGeo, coneMat);
          root.add(coneMesh);

          const lensMats: THREE.MeshBasicMaterial[] = [];
          if (cat === 'par') {
            for (const ox of [-0.09, -0.03, 0.03, 0.09]) {
              const lm = new THREE.MeshBasicMaterial({ color: 0x35373e });
              const dot = new THREE.Mesh(lensDotGeo, lm);
              dot.rotation.x = Math.PI / 2;
              dot.position.set(ox, -0.125, 0);
              root.add(dot);
              lensMats.push(lm);
            }
          } else {
            const lm = new THREE.MeshBasicMaterial({ color: 0x52525b });
            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 14), lm);
            lens.rotation.x = Math.PI / 2;
            lens.position.y = -0.13;
            root.add(lens);
            lensMats.push(lm);
          }
          dynamicGroup.add(root);

          const spotMat = new THREE.MeshBasicMaterial({
            color: cat === 'wash' ? 0xeed298 : 0xffffff,
            map: spotFadeTex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const spotMesh = new THREE.Mesh(floorSpotGeo, spotMat);
          spotMesh.visible = false;
          dynamicGroup.add(spotMesh);

          const staticNode: RigNode = {
            patch: p,
            category: cat,
            baseConeLen,
            coneMesh,
            coneMat,
            spotMesh,
            spotMat,
            lensMats,
            aimObject: root,
            staticOnFloor: false,
            lastVisualKey: '',
            lastAngleKey: '',
          };
          // Precompute exact floor-fitted cone length & elliptical spot projection once per rebuild.
          root.updateMatrixWorld(true);
          staticNode.staticOnFloor = alignFloorSpot(staticNode, false, true);
          rigNodesRef.current.push(staticNode);
        }
      });
      lastChannelsRef = null;
      needsRender = true;
    };

    (container as HTMLDivElement & { __rebuild?: () => void }).__rebuild?.();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          needsRender = true;
        }
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const render = (now: number) => {
      const ch = channelsRef.current;
      const shouldInspectFixtures = ch !== lastChannelsRef || anyStrobing;
      if (shouldInspectFixtures) {
        lastChannelsRef = ch;
        let nextStrobing = false;
        for (const node of rigNodesRef.current) {
          if (node.category === 'wash' || node.category === 'other') {
            const dimRaw = slotAt(ch, node.patch.address, 1);
            const strobe = slotAt(ch, node.patch.address, 2);
            if (strobe >= 8 && dimRaw > 0) nextStrobing = true;
            const gate =
              strobe >= 8
                ? (() => {
                    const periodMs = 1000 / (1 + ((strobe - 8) / 247) * 15);
                    return now % periodMs < periodMs * 0.45 ? 1 : 0.03;
                  })()
                : 1;
            const visualKey = `${dimRaw}:${gate}`;
            if (visualKey === node.lastVisualKey) continue;
            node.lastVisualKey = visualKey;
            needsRender = true;
            const level = (dimRaw / 255) * gate;
            node.coneMesh.visible = level > 0.01;
            node.coneMat.opacity = level * 0.24;
            node.spotMat.opacity = level * 0.34;
            node.spotMesh.visible = node.staticOnFloor && level > 0.01;
            node.lensMats[0]?.color.setRGB(
              0.25 + level * 0.72,
              0.25 + level * 0.62,
              0.25 + level * 0.4,
            );
          } else if (node.category === 'par') {
            const dimRaw = slotAt(ch, node.patch.address, 1);
            const rRaw = slotAt(ch, node.patch.address, 2);
            const gRaw = slotAt(ch, node.patch.address, 3);
            const bRaw = slotAt(ch, node.patch.address, 4);
            const wRaw = slotAt(ch, node.patch.address, 5);
            const strobe = slotAt(ch, node.patch.address, 6);
            if (strobe >= 8 && dimRaw > 0) nextStrobing = true;
            const gate =
              strobe >= 8
                ? (() => {
                    const periodMs = 1000 / (1 + ((strobe - 8) / 247) * 15);
                    return now % periodMs < periodMs * 0.45 ? 1 : 0.03;
                  })()
                : 1;
            const visualKey = `${dimRaw}:${rRaw}:${gRaw}:${bRaw}:${wRaw}:${gate}`;
            if (visualKey === node.lastVisualKey) continue;
            node.lastVisualKey = visualKey;
            needsRender = true;
            const r = rRaw / 255;
            const g = gRaw / 255;
            const b = bRaw / 255;
            const w = wRaw / 255;
            const level = (dimRaw / 255) * gate;
            const mr = Math.min(1, r + w * 0.92);
            const mg = Math.min(1, g + w * 0.92);
            const mb = Math.min(1, b + w * 0.88);
            const lum = Math.max(mr, mg, mb);
            const eff = level * lum;
            node.coneMesh.visible = eff > 0.01;
            node.coneMat.color.setRGB(mr, mg, mb);
            node.coneMat.opacity = eff * 0.26;
            node.spotMat.color.setRGB(mr, mg, mb);
            node.spotMat.opacity = eff * 0.38;
            node.spotMesh.visible = node.staticOnFloor && eff > 0.01;

            if (node.lensMats.length === 4) {
              node.lensMats[0].color.setRGB(0.16 + r * level * 0.84, 0.1, 0.1);
              node.lensMats[1].color.setRGB(0.1, 0.16 + g * level * 0.84, 0.1);
              node.lensMats[2].color.setRGB(0.1, 0.12, 0.16 + b * level * 0.84);
              node.lensMats[3].color.setRGB(
                0.16 + w * level * 0.84,
                0.16 + w * level * 0.84,
                0.16 + w * level * 0.8,
              );
            }
          } else if (node.category === 'moving-head' && node.panPivot && node.tiltPivot) {
            const panRaw = slotAt(ch, node.patch.address, 1);
            const tiltRaw = slotAt(ch, node.patch.address, 3);
            const dimRaw = slotAt(ch, node.patch.address, 6);
            const strobe = slotAt(ch, node.patch.address, 7);
            const colorRaw = slotAt(ch, node.patch.address, 8);
            const wheelHex = COLOR_WHEEL_HEX.find((c) => colorRaw <= c.max)?.hex ?? 0xf5f5f0;

            const shutterClosed = strobe < 4;
            const strobeActive = (strobe >= 4 && strobe <= 103) || (strobe >= 108 && strobe <= 250);
            if (strobeActive && dimRaw > 0) nextStrobing = true;
            const gate = shutterClosed
              ? 0
              : strobeActive
                ? (() => {
                    const hz =
                      strobe <= 103
                        ? 1 + ((strobe - 4) / 99) * 14
                        : 6 + ((strobe - 108) / 142) * 10;
                    const periodMs = 1000 / hz;
                    return now % periodMs < periodMs * 0.45 ? 1 : 0.03;
                  })()
                : 1;
            const level = (dimRaw / 255) * gate;
            const angleKey = `${panRaw}:${tiltRaw}`;
            const visualKey = `${angleKey}:${dimRaw}:${gate}:${wheelHex}`;
            if (visualKey === node.lastVisualKey) continue;
            node.lastVisualKey = visualKey;
            needsRender = true;

            node.coneMesh.visible = level > 0.01;
            node.coneMat.color.setHex(wheelHex);
            node.coneMat.opacity = level * 0.48;
            node.spotMat.color.setHex(wheelHex);
            node.spotMat.opacity = level * 0.56;
            node.lensMats[0]?.color.setHex(level > 0.02 ? wheelHex : 0x35373e);

            if (angleKey !== node.lastAngleKey) {
              node.lastAngleKey = angleKey;
              node.panPivot.rotation.y = (panRaw / 255 - 0.5) * Math.PI * 1.4;
              node.tiltPivot.rotation.x = (tiltRaw / 255 - 0.5) * Math.PI * 0.75;
              node.staticOnFloor = alignFloorSpot(node, level > 0.01, true);
            } else {
              node.spotMesh.visible = node.staticOnFloor && level > 0.01;
            }
          }
        }
        anyStrobing = nextStrobing;
      }

      if (isInteracting || now < dampingUntil) {
        controls.update();
      }
      if (needsRender) {
        needsRender = false;
        renderer.render(scene, camera);
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', markDirty);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      markDirtyRef.current = null;
      disposeGroup(dynamicGroup);
      beamFadeTex.dispose();
      spotFadeTex.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current as (HTMLDivElement & { __rebuild?: () => void }) | null;
    el?.__rebuild?.();
  }, [layoutKey]);

  return (
    <div className="surface-card overflow-hidden flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[rgba(237,237,237,0.08)]">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-[#ededed]">3D 舞台即時預覽</h2>
          <span className="font-mono-num text-xs text-[#85858b] truncate">
            {stage.name} · 顯示 {visibleCount} / {patch.length} 顆
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'audience', label: '觀眾席' },
              { id: 'top', label: '俯視' },
              { id: 'side', label: '側視' },
              { id: 'reset', label: '重設' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setCameraPreset(btn.id)}
              className="h-7 px-2.5 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer transition-colors"
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className={`w-full ${heightClass} bg-[#0f0f10]`} />
    </div>
  );
});
