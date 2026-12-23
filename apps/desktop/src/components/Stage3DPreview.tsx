import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FixtureDefinition, PatchedFixture } from '../types';

interface Stage3DPreviewProps {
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
  discrete: boolean;
  coneMat: THREE.MeshBasicMaterial;
  spotMesh: THREE.Mesh;
  spotMat: THREE.MeshBasicMaterial;
  lensMats: THREE.MeshBasicMaterial[];
  panPivot?: THREE.Group;
  tiltPivot?: THREE.Group;
}

function slotAt(channels: number[], address: number, offset: number): number {
  return channels[address - 1 + (offset - 1)] ?? 0;
}

export function Stage3DPreview({
  patch,
  library,
  channels,
  heightClass = 'h-[360px]',
}: Stage3DPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const channelsRef = useRef<number[]>(channels);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  channelsRef.current = channels;

  const setCameraPreset = (preset: 'audience' | 'top' | 'side' | 'reset') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === 'audience' || preset === 'reset') {
      cam.position.set(0, 4.4, 11.2);
      ctrl.target.set(0, 2.0, -0.4);
    } else if (preset === 'top') {
      cam.position.set(0, 12.5, 1.5);
      ctrl.target.set(0, 0, 0);
    } else if (preset === 'side') {
      cam.position.set(11.5, 3.6, 0.5);
      ctrl.target.set(0, 2.0, -0.5);
    }
    ctrl.update();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f0f10);
    scene.fog = new THREE.Fog(0x0f0f10, 16, 30);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 60);
    camera.position.set(0, 4.4, 11.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 2.0, -0.4);
    controls.minDistance = 4;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    controlsRef.current = controls;

    // Quiet ambient stage lighting so hardware rigs stay faintly legible in blackout.
    scene.add(new THREE.AmbientLight(0xd4d4d8, 0.55));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.35);
    keyLight.position.set(4, 10, 8);
    scene.add(keyLight);

    // Stage floor & subtle grid
    const floorGeo = new THREE.PlaneGeometry(14, 9);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x19191b,
      roughness: 0.9,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(14, 14, 0x2e2e32, 0x222225);
    grid.position.y = 0.01;
    scene.add(grid);

    // Rear backdrop wall
    const backGeo = new THREE.PlaneGeometry(14, 5.6);
    const backMat = new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 1 });
    const backdrop = new THREE.Mesh(backGeo, backMat);
    backdrop.position.set(0, 2.8, -4.4);
    scene.add(backdrop);

    // Overhead aluminum trusses (front & rear)
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x52525b,
      roughness: 0.45,
      metalness: 0.65,
    });
    const trussGeo = new THREE.BoxGeometry(11.6, 0.16, 0.16);
    const frontTruss = new THREE.Mesh(trussGeo, trussMat);
    frontTruss.position.set(0, 4.9, 2.6);
    scene.add(frontTruss);
    const rearTruss = new THREE.Mesh(trussGeo, trussMat);
    rearTruss.position.set(0, 4.9, -2.5);
    scene.add(rearTruss);

    const postGeo = new THREE.BoxGeometry(0.14, 4.9, 0.14);
    for (const [x, z] of [
      [-5.6, -2.5],
      [5.6, -2.5],
      [-5.6, 2.6],
      [5.6, 2.6],
    ]) {
      const post = new THREE.Mesh(postGeo, trussMat);
      post.position.set(x, 2.45, z);
      scene.add(post);
    }

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x26262a,
      roughness: 0.6,
      metalness: 0.35,
    });

    const defMap = new Map(library.map((d) => [d.id, d]));
    const washes = patch.filter((p) => defMap.get(p.fixtureId)?.category === 'wash');
    const pars = patch.filter((p) => defMap.get(p.fixtureId)?.category === 'par');
    const beams = patch.filter((p) => {
      const cat = defMap.get(p.fixtureId)?.category;
      return cat === 'moving-head' || (cat !== 'wash' && cat !== 'par');
    });

    const rigNodes: RigNode[] = [];
    const spreadX = (count: number, idx: number, span: number) =>
      count <= 1 ? 0 : -span / 2 + (idx / (count - 1)) * span;

    // Shared cone geometry (origin shifted to apex so rotating pivots from the lens!)
    const washConeGeo = new THREE.ConeGeometry(1.35, 5.2, 20, 1, true);
    washConeGeo.translate(0, -2.6, 0);
    const parConeGeo = new THREE.ConeGeometry(1.05, 4.9, 18, 1, true);
    parConeGeo.translate(0, -2.45, 0);
    const beamConeGeo = new THREE.ConeGeometry(0.42, 6.2, 20, 1, true);
    beamConeGeo.translate(0, -3.1, 0);
    const boxGeo = new THREE.BoxGeometry(0.32, 0.24, 0.28);
    const lensDotGeo = new THREE.CircleGeometry(0.036, 12);
    const floorSpotGeo = new THREE.CircleGeometry(1.1, 20);
    floorSpotGeo.rotateX(-Math.PI / 2);

    // Mount Wash fixtures along front truss
    washes.forEach((p, idx) => {
      const x = spreadX(washes.length, idx, 8.8);
      const group = new THREE.Group();
      group.position.set(x, 4.72, 2.6);
      group.rotation.x = 0.42; // Aim slightly toward stage rear
      const housing = new THREE.Mesh(boxGeo, bodyMat);
      group.add(housing);

      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xeed298,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(washConeGeo, coneMat));

      const lensMat = new THREE.MeshBasicMaterial({ color: 0x3f3f46 });
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 14), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.y = -0.13;
      group.add(lens);
      scene.add(group);

      const spotMat = new THREE.MeshBasicMaterial({
        color: 0xeed298,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spotMesh = new THREE.Mesh(floorSpotGeo, spotMat);
      spotMesh.position.set(x, 0.02, 0.45);
      scene.add(spotMesh);

      rigNodes.push({
        patch: p,
        category: 'wash',
        discrete: false,
        coneMat,
        spotMesh,
        spotMat,
        lensMats: [lensMat],
      });
    });

    // Mount RGBW Par fixtures along rear truss (with 4 discrete emitter dots!)
    pars.forEach((p, idx) => {
      const def = defMap.get(p.fixtureId);
      const discrete = def?.emitterType === 'discrete-rgbw';
      const x = spreadX(pars.length, idx, 8.4);
      const group = new THREE.Group();
      group.position.set(x, 4.72, -2.5);
      group.rotation.x = -0.28; // Aim gently forward onto stage
      group.add(new THREE.Mesh(boxGeo, bodyMat));

      const coneMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(parConeGeo, coneMat));

      const lensMats: THREE.MeshBasicMaterial[] = [];
      const offsets = [-0.09, -0.03, 0.03, 0.09];
      for (const ox of offsets) {
        const lm = new THREE.MeshBasicMaterial({ color: 0x26262a });
        const dot = new THREE.Mesh(lensDotGeo, lm);
        dot.rotation.x = Math.PI / 2;
        dot.position.set(ox, -0.125, 0);
        group.add(dot);
        lensMats.push(lm);
      }
      scene.add(group);

      const spotMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spotMesh = new THREE.Mesh(floorSpotGeo, spotMat);
      spotMesh.position.set(x, 0.02, -1.1);
      scene.add(spotMesh);

      rigNodes.push({
        patch: p,
        category: 'par',
        discrete,
        coneMat,
        spotMesh,
        spotMat,
        lensMats,
      });
    });

    // Mount Beam 230W 7R moving heads flanking stage
    beams.forEach((p, idx) => {
      const x = beams.length === 1 ? 0 : spreadX(beams.length, idx, 5.2);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.46), bodyMat);
      base.position.set(x, 4.74, -1.4);
      scene.add(base);

      const panPivot = new THREE.Group();
      panPivot.position.set(x, 4.64, -1.4);
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.14), bodyMat);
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
      scene.add(panPivot);

      const spotMat = new THREE.MeshBasicMaterial({
        color: 0xf5f5f0,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spotMesh = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2), spotMat);
      spotMesh.position.set(x, 0.025, -1.4);
      scene.add(spotMesh);

      rigNodes.push({
        patch: p,
        category: 'moving-head',
        discrete: false,
        coneMat,
        spotMesh,
        spotMat,
        lensMats: [lensMat],
        panPivot,
        tiltPivot,
      });
    });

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

      for (const node of rigNodes) {
        if (node.category === 'wash') {
          const dim = slotAt(ch, node.patch.address, 1) / 255;
          const strobe = slotAt(ch, node.patch.address, 2);
          const gate =
            strobe >= 8 ? (Math.sin(now * (0.015 + (strobe / 255) * 0.08)) > 0 ? 1 : 0.08) : 1;
          const level = dim * gate;
          node.coneMat.opacity = level * 0.24;
          node.spotMat.opacity = level * 0.36;
          node.lensMats[0]?.color.setRGB(0.2 + level * 0.75, 0.2 + level * 0.65, 0.2 + level * 0.42);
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

          // Project approximate floor target dot from pan/tilt angles.
          const tx = node.panPivot.position.x + Math.sin(node.panPivot.rotation.y) * Math.sin(node.tiltPivot.rotation.x) * 4.5;
          const tz = node.panPivot.position.z + Math.cos(node.panPivot.rotation.y) * Math.sin(node.tiltPivot.rotation.x) * 4.5;
          node.spotMesh.position.set(Math.max(-6.5, Math.min(6.5, tx)), 0.025, Math.max(-4, Math.min(4, tz)));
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
      floorGeo.dispose();
      floorMat.dispose();
      backGeo.dispose();
      backMat.dispose();
      trussGeo.dispose();
      trussMat.dispose();
      postGeo.dispose();
      bodyMat.dispose();
      washConeGeo.dispose();
      parConeGeo.dispose();
      beamConeGeo.dispose();
      boxGeo.dispose();
      lensDotGeo.dispose();
      floorSpotGeo.dispose();
      for (const n of rigNodes) {
        n.coneMat.dispose();
        n.spotMat.dispose();
        for (const lm of n.lensMats) lm.dispose();
      }
    };
  }, [patch, library]);

  return (
    <div className="surface-card overflow-hidden flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[rgba(237,237,237,0.08)]">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#ededed]">3D 舞台即時預覽</h2>
          <span className="font-mono-num text-xs text-[#85858b]">{patch.length} 顆燈具</span>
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
