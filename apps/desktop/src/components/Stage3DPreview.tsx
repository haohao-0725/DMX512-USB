import { useEffect, useMemo, useRef } from 'react';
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

interface RigNode {
  patch: PatchedFixture;
  category: 'wash' | 'par' | 'moving-head' | 'other';
  coneMat: THREE.MeshBasicMaterial;
  spotMesh: THREE.Mesh;
  spotMat: THREE.MeshBasicMaterial;
  lensMats: THREE.MeshBasicMaterial[];
  panPivot?: THREE.Group;
  tiltPivot?: THREE.Group;
  basePos: THREE.Vector3;
  baseYaw: number;
  basePitch: number;
}

function slotAt(channels: number[], address: number, offset: number): number {
  return channels[address - 1 + (offset - 1)] ?? 0;
}

const DEG2RAD = Math.PI / 180;

export function Stage3DPreview({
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

  channelsRef.current = channels;
  stageRef.current = stage;
  patchRef.current = patch;
  libraryRef.current = library;

  // Rebuild WebGL scene ONLY when the physical layout or fixture list changes —
  // NOT on every WebSocket DMX frame during timeline playback (fixes camera lock!).
  const layoutKey = useMemo(() => {
    return JSON.stringify({
      w: stage.stageWidth,
      d: stage.stageDepth,
      s: stage.supports.map((s) => [s.id, s.kind, s.x, s.y, s.z, s.rotationYDeg, s.width, s.height]),
      p: stage.placements.map((pl) => [pl.fixtureId, pl.x, pl.y, pl.z, pl.yawDeg, pl.pitchDeg]),
      f: patch.map((p) => [p.id, p.fixtureId, p.address]),
    });
  }, [stage, patch]);

  const setCameraPreset = (preset: 'audience' | 'top' | 'side' | 'reset') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === 'audience' || preset === 'reset') {
      cam.position.set(0, 4.2, 10.6);
      ctrl.target.set(0, 1.8, -0.2);
    } else if (preset === 'top') {
      cam.position.set(0, 12.2, 1.2);
      ctrl.target.set(0, 0, 0);
    } else if (preset === 'side') {
      cam.position.set(10.8, 3.4, 0.5);
      ctrl.target.set(0, 1.8, -0.2);
    }
    ctrl.update();
  };

  // Mount WebGLRenderer & OrbitControls ONCE (never destroyed on layout or DMX updates!).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f0f10);
    scene.fog = new THREE.Fog(0x0f0f10, 18, 34);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 60);
    camera.position.set(0, 4.2, 10.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.8, -0.2);
    controls.minDistance = 3;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xd4d4d8, 0.6));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.35);
    keyLight.position.set(4, 10, 8);
    scene.add(keyLight);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const rigNodesRef: { current: RigNode[] } = { current: [] };

    // Store rebuild hook on container element dataset via closure ref.
    (container as HTMLDivElement & { __rebuild?: () => void }).__rebuild = () => {
      // Clear previous dynamic geometries/materials cleanly.
      while (dynamicGroup.children.length > 0) {
        const obj = dynamicGroup.children.pop()!;
        dynamicGroup.remove(obj);
      }
      rigNodesRef.current = [];

      const st = stageRef.current;
      const pf = patchRef.current;
      const lib = libraryRef.current;
      const defMap = new Map(lib.map((d) => [d.id, d]));

      // Stage floor & subtle grid
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(st.stageWidth, st.stageDepth),
        new THREE.MeshStandardMaterial({ color: 0x19191b, roughness: 0.9, metalness: 0.05 }),
      );
      floor.rotation.x = -Math.PI / 2;
      dynamicGroup.add(floor);

      const grid = new THREE.GridHelper(
        Math.max(st.stageWidth, st.stageDepth),
        Math.round(Math.max(st.stageWidth, st.stageDepth)),
        0x2e2e32,
        0x222225,
      );
      grid.position.y = 0.01;
      dynamicGroup.add(grid);

      // Rear backdrop curtain
      const backdrop = new THREE.Mesh(
        new THREE.PlaneGeometry(st.stageWidth, 5.2),
        new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 1 }),
      );
      backdrop.position.set(0, 2.6, -st.stageDepth / 2);
      dynamicGroup.add(backdrop);

      const metalMat = new THREE.MeshStandardMaterial({
        color: 0x56565f,
        roughness: 0.45,
        metalness: 0.65,
      });
      const darkMetalMat = new THREE.MeshStandardMaterial({
        color: 0x2c2c31,
        roughness: 0.55,
        metalness: 0.45,
      });

      // Render custom stage supports (tripod T-bars, trusses, floor bases)
      for (const sup of st.supports) {
        const g = new THREE.Group();
        g.position.set(sup.x, 0, sup.z);
        g.rotation.y = sup.rotationYDeg * DEG2RAD;

        if (sup.kind === 'tripod') {
          // Center pole
          const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.032, 0.038, sup.height, 10),
            darkMetalMat,
          );
          pole.position.y = sup.height / 2;
          g.add(pole);

          // Three angled tripod legs
          for (let i = 0; i < 3; i++) {
            const angle = (i * Math.PI * 2) / 3;
            const leg = new THREE.Mesh(
              new THREE.CylinderGeometry(0.022, 0.022, 1.05, 8),
              darkMetalMat,
            );
            leg.position.set(Math.sin(angle) * 0.36, 0.36, Math.cos(angle) * 0.36);
            leg.rotation.z = -Math.sin(angle) * 0.72;
            leg.rotation.x = Math.cos(angle) * 0.72;
            g.add(leg);
          }

          // Top T-bar holding fixtures
          const bar = new THREE.Mesh(new THREE.BoxGeometry(sup.width, 0.06, 0.06), metalMat);
          bar.position.y = sup.height;
          g.add(bar);
        } else if (sup.kind === 'truss') {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(sup.width, 0.16, 0.16), metalMat);
          beam.position.y = sup.height;
          g.add(beam);
          const half = sup.width / 2;
          for (const side of [-half, half]) {
            const tower = new THREE.Mesh(
              new THREE.BoxGeometry(0.14, sup.height, 0.14),
              metalMat,
            );
            tower.position.set(side, sup.height / 2, 0);
            g.add(tower);
          }
        } else {
          const base = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.5, sup.width), 0.1, 0.5),
            darkMetalMat,
          );
          base.position.y = 0.05;
          g.add(base);
        }
        dynamicGroup.add(g);
      }

      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x26262a,
        roughness: 0.6,
        metalness: 0.35,
      });

      const placementMap = new Map(st.placements.map((pl) => [pl.fixtureId, pl]));
      const washConeGeo = new THREE.ConeGeometry(1.3, 5.2, 18, 1, true);
      washConeGeo.translate(0, -2.6, 0);
      const parConeGeo = new THREE.ConeGeometry(1.0, 4.8, 16, 1, true);
      parConeGeo.translate(0, -2.4, 0);
      const beamConeGeo = new THREE.ConeGeometry(0.4, 6.2, 18, 1, true);
      beamConeGeo.translate(0, -3.1, 0);
      const boxGeo = new THREE.BoxGeometry(0.32, 0.24, 0.28);
      const lensDotGeo = new THREE.CircleGeometry(0.036, 12);
      const floorSpotGeo = new THREE.CircleGeometry(1.05, 18).rotateX(-Math.PI / 2);

      pf.forEach((p, idx) => {
        const def = defMap.get(p.fixtureId);
        const cat =
          def?.category === 'wash'
            ? 'wash'
            : def?.category === 'par'
              ? 'par'
              : def?.category === 'moving-head'
                ? 'moving-head'
                : 'other';

        const pl = placementMap.get(p.id) ?? {
          fixtureId: p.id,
          x: ((idx % 4) - 1.5) * 1.6,
          y: 2.8,
          z: 0,
          yawDeg: 0,
          pitchDeg: 0,
        };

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
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          tiltPivot.add(new THREE.Mesh(beamConeGeo, coneMat));

          const lensMat = new THREE.MeshBasicMaterial({ color: 0x3f3f46 });
          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 14), lensMat);
          lens.rotation.x = Math.PI / 2;
          lens.position.y = -0.3;
          tiltPivot.add(lens);

          panPivot.add(tiltPivot);
          root.add(panPivot);
          dynamicGroup.add(root);

          const spotMat = new THREE.MeshBasicMaterial({
            color: 0xf5f5f0,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const spotMesh = new THREE.Mesh(
            new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2),
            spotMat,
          );
          spotMesh.position.set(pl.x, 0.025, pl.z);
          dynamicGroup.add(spotMesh);

          rigNodesRef.current.push({
            patch: p,
            category: 'moving-head',
            coneMat,
            spotMesh,
            spotMat,
            lensMats: [lensMat],
            panPivot,
            tiltPivot,
            basePos: new THREE.Vector3(pl.x, pl.y, pl.z),
            baseYaw: pl.yawDeg * DEG2RAD,
            basePitch: pl.pitchDeg * DEG2RAD,
          });
        } else {
          root.add(new THREE.Mesh(boxGeo, bodyMat));
          const coneGeo = cat === 'wash' ? washConeGeo : parConeGeo;
          const coneMat = new THREE.MeshBasicMaterial({
            color: cat === 'wash' ? 0xeed298 : 0xffffff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          root.add(new THREE.Mesh(coneGeo, coneMat));

          const lensMats: THREE.MeshBasicMaterial[] = [];
          if (cat === 'par') {
            for (const ox of [-0.09, -0.03, 0.03, 0.09]) {
              const lm = new THREE.MeshBasicMaterial({ color: 0x26262a });
              const dot = new THREE.Mesh(lensDotGeo, lm);
              dot.rotation.x = Math.PI / 2;
              dot.position.set(ox, -0.125, 0);
              root.add(dot);
              lensMats.push(lm);
            }
          } else {
            const lm = new THREE.MeshBasicMaterial({ color: 0x3f3f46 });
            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 14), lm);
            lens.rotation.x = Math.PI / 2;
            lens.position.y = -0.13;
            root.add(lens);
            lensMats.push(lm);
          }
          dynamicGroup.add(root);

          const spotMat = new THREE.MeshBasicMaterial({
            color: cat === 'wash' ? 0xeed298 : 0xffffff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const spotMesh = new THREE.Mesh(floorSpotGeo, spotMat);
          // Project aim point onto y=0 floor plane
          const dir = new THREE.Vector3(0, -1, 0).applyEuler(root.rotation);
          const t = dir.y < -0.05 ? pl.y / -dir.y : 2.0;
          spotMesh.position.set(
            Math.max(-st.stageWidth / 2, Math.min(st.stageWidth / 2, pl.x + dir.x * t)),
            0.02,
            Math.max(-st.stageDepth / 2, Math.min(st.stageDepth / 2, pl.z + dir.z * t)),
          );
          dynamicGroup.add(spotMesh);

          rigNodesRef.current.push({
            patch: p,
            category: cat,
            coneMat,
            spotMesh,
            spotMat,
            lensMats,
            basePos: new THREE.Vector3(pl.x, pl.y, pl.z),
            baseYaw: pl.yawDeg * DEG2RAD,
            basePitch: pl.pitchDeg * DEG2RAD,
          });
        }
      });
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
        }
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const render = (now: number) => {
      const ch = channelsRef.current;
      for (const node of rigNodesRef.current) {
        if (node.category === 'wash' || node.category === 'other') {
          const dim = slotAt(ch, node.patch.address, 1) / 255;
          const strobe = slotAt(ch, node.patch.address, 2);
          const gate =
            strobe >= 8 ? (Math.sin(now * (0.015 + (strobe / 255) * 0.08)) > 0 ? 1 : 0.08) : 1;
          const level = dim * gate;
          node.coneMat.opacity = level * 0.25;
          node.spotMat.opacity = level * 0.36;
          node.lensMats[0]?.color.setRGB(
            0.2 + level * 0.75,
            0.2 + level * 0.65,
            0.2 + level * 0.42,
          );
        } else if (node.category === 'par') {
          const dim = slotAt(ch, node.patch.address, 1) / 255;
          const r = slotAt(ch, node.patch.address, 2) / 255;
          const g = slotAt(ch, node.patch.address, 3) / 255;
          const b = slotAt(ch, node.patch.address, 4) / 255;
          const w = slotAt(ch, node.patch.address, 5) / 255;
          const strobe = slotAt(ch, node.patch.address, 6);
          const gate =
            strobe >= 8 ? (Math.sin(now * (0.015 + (strobe / 255) * 0.08)) > 0 ? 1 : 0.08) : 1;
          const level = dim * gate;
          const mr = Math.min(1, r + w * 0.92);
          const mg = Math.min(1, g + w * 0.92);
          const mb = Math.min(1, b + w * 0.88);
          const lum = Math.max(mr, mg, mb);
          node.coneMat.color.setRGB(mr, mg, mb);
          node.coneMat.opacity = level * lum * 0.28;
          node.spotMat.color.setRGB(mr, mg, mb);
          node.spotMat.opacity = level * lum * 0.42;

          if (node.lensMats.length === 4) {
            node.lensMats[0].color.setRGB(0.12 + r * level * 0.88, 0.08, 0.08);
            node.lensMats[1].color.setRGB(0.08, 0.12 + g * level * 0.88, 0.08);
            node.lensMats[2].color.setRGB(0.08, 0.1, 0.12 + b * level * 0.88);
            node.lensMats[3].color.setRGB(
              0.12 + w * level * 0.88,
              0.12 + w * level * 0.88,
              0.12 + w * level * 0.84,
            );
          }
        } else if (node.category === 'moving-head' && node.panPivot && node.tiltPivot) {
          const panNorm = slotAt(ch, node.patch.address, 1) / 255 - 0.5;
          const tiltNorm = slotAt(ch, node.patch.address, 3) / 255 - 0.5;
          const dim = slotAt(ch, node.patch.address, 6) / 255;
          const strobe = slotAt(ch, node.patch.address, 7);
          const colorRaw = slotAt(ch, node.patch.address, 8);
          const wheelHex = COLOR_WHEEL_HEX.find((c) => colorRaw <= c.max)?.hex ?? 0xf5f5f0;

          const shutterClosed = strobe < 4;
          const strobeActive = (strobe >= 4 && strobe <= 103) || (strobe >= 108 && strobe <= 250);
          const gate = shutterClosed
            ? 0
            : strobeActive
              ? Math.sin(now * 0.04) > 0
                ? 1
                : 0.05
              : 1;
          const level = dim * gate;

          node.panPivot.rotation.y = panNorm * Math.PI * 1.4;
          node.tiltPivot.rotation.x = tiltNorm * Math.PI * 0.75;
          node.coneMat.color.setHex(wheelHex);
          node.coneMat.opacity = level * 0.36;
          node.lensMats[0]?.color.setHex(level > 0.02 ? wheelHex : 0x26262a);

          const totalYaw = node.baseYaw + node.panPivot.rotation.y;
          const totalTilt = node.basePitch + node.tiltPivot.rotation.x;
          const tx = node.basePos.x + Math.sin(totalYaw) * Math.sin(totalTilt) * 4.5;
          const tz = node.basePos.z + Math.cos(totalYaw) * Math.sin(totalTilt) * 4.5;
          node.spotMesh.position.set(tx, 0.025, tz);
          node.spotMat.color.setHex(wheelHex);
          node.spotMat.opacity = level * 0.5;
        }
      }

      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Trigger lightweight scene-graph rebuild strictly when `layoutKey` changes.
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
            {stage.name} · {patch.length} 顆燈具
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
}
