import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rpgAudio } from './audio';
import {
  buildEnemyModel,
  buildHeroModel,
  buildPortalObelisk,
  type EnemyArchetype,
} from './models';
import {
  clampDt,
  computeComboDamage,
  evaluateIncomingHit,
  pickAnimationClipName,
  type HeroAnimState,
  type HeroClass,
} from './rules';
import {
  createGrassTerrainTexture,
  createRadialShadowTexture,
  createStoneFlagstoneTextures,
} from './textures';
import { loadCustomGlb } from '../lib/modelStorage';
import { triggerTelegramHaptic, triggerTelegramNotification } from '../lib/telegram';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  shards: number;
  targetShards: number;
  enemiesDefeated: number;
  elapsedSec: number;
  nearPortal: boolean;
  dashReady: boolean;
  isBlocking: boolean;
  combo: number;
  actionBadge: 'none' | 'parry' | 'block' | 'nova' | 'heal';
  outcome: 'none' | 'victory' | 'defeat';
}

export interface InputBridge {
  moveX: number;
  moveY: number;
  isBlocking: boolean;
  triggerAttack: boolean;
  triggerDash: boolean;
  triggerSkill: boolean;
  triggerPortal: boolean;
  dashDirX: number;
  dashDirY: number;
}

interface RpgWorldCanvasProps {
  phase: GamePhase;
  heroClass: HeroClass;
  runNonce: number;
  customModelsVersion?: number;
  inputBridgeRef: React.MutableRefObject<InputBridge>;
  onHudSync: (snapshot: HudSnapshot) => void;
  onRunEnd: (result: {
    outcome: 'victory' | 'defeat';
    shards: number;
    enemiesDefeated: number;
    durationSec: number;
  }) => void;
  onOpenPortal: () => void;
  onTogglePause: () => void;
}

const TARGET_SHARDS = 12;
const ARENA_RADIUS = 38;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scaleVec = new THREE.Vector3();
const _color = new THREE.Color();

function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist < 26) return 0;
  const ridge = Math.max(0, (dist - 26) * 0.09);
  const wave = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.45;
  return ridge + Math.max(0, wave);
}

interface EnemyEntity {
  id: number;
  archetype: EnemyArchetype;
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  telegraphRing: THREE.Mesh;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  state: 'patrol' | 'chase' | 'windup' | 'attack' | 'recover' | 'stunned' | 'ko';
  stateTimer: number;
  flashTimer: number;
  koTimer: number;
  hitThisSwing: boolean;
  homeX: number;
  homeZ: number;
  chargeDirX: number;
  chargeDirZ: number;
}

interface ShardPickup {
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  x: number;
  z: number;
  collected: boolean;
  phaseOffset: number;
}

interface HealthOrb {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  active: boolean;
  phaseOffset: number;
}

interface Projectile {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  reflected: boolean;
  active: boolean;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
}

export function RpgWorldCanvas({
  phase,
  heroClass,
  runNonce,
  customModelsVersion = 0,
  inputBridgeRef,
  onHudSync,
  onRunEnd,
  onOpenPortal,
  onTogglePause,
}: RpgWorldCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const heroClassRef = useRef<HeroClass>(heroClass);
  const onHudSyncRef = useRef(onHudSync);
  const onRunEndRef = useRef(onRunEnd);
  const onOpenPortalRef = useRef(onOpenPortal);
  const onTogglePauseRef = useRef(onTogglePause);
  const resetSignalRef = useRef(runNonce);
  const rebuildHeroRef = useRef<((cls: HeroClass) => void) | null>(null);
  const reloadCustomModelsRef = useRef<(() => void) | null>(null);

  phaseRef.current = phase;
  heroClassRef.current = heroClass;
  onHudSyncRef.current = onHudSync;
  onRunEndRef.current = onRunEnd;
  onOpenPortalRef.current = onOpenPortal;
  onTogglePauseRef.current = onTogglePause;

  useEffect(() => {
    if (rebuildHeroRef.current) {
      rebuildHeroRef.current(heroClass);
    }
  }, [heroClass]);

  useEffect(() => {
    if (reloadCustomModelsRef.current) {
      reloadCustomModelsRef.current();
    }
  }, [customModelsVersion]);

  useEffect(() => {
    resetSignalRef.current = runNonce;
  }, [runNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const isCompactViewport = (container.clientWidth || window.innerWidth) < 768;
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && !isCompactViewport,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isCompactViewport ? 1.5 : 2),
    );
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x131b2b);
    scene.background = skyColor;
    scene.fog = new THREE.FogExp2(0x131b2b, 0.013);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      220,
    );
    camera.position.set(0, 12, 24);

    // Three-point warm/cool studio & outdoor lighting
    const hemiLight = new THREE.HemisphereLight(0x7ca2e0, 0x2a2118, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffdfba, 2.2);
    keyLight.position.set(22, 34, 18);
    keyLight.castShadow = !isSoftwareGl;
    const shadowSize = isCompactViewport ? 512 : 1024;
    keyLight.shadow.mapSize.width = shadowSize;
    keyLight.shadow.mapSize.height = shadowSize;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 95;
    keyLight.shadow.camera.left = -34;
    keyLight.shadow.camera.right = 34;
    keyLight.shadow.camera.top = 34;
    keyLight.shadow.camera.bottom = -34;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-18, 16, -26);
    scene.add(rimLight);

    const portalPointLight = new THREE.PointLight(0x38bdf8, 4.5, 22, 1.5);
    portalPointLight.position.set(0, 4.2, -16);
    scene.add(portalPointLight);

    // Procedural PBR Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const stoneTex = createStoneFlagstoneTextures(maxAniso);
    const grassTex = createGrassTerrainTexture(maxAniso);
    const shadowTex = createRadialShadowTexture();

    // Extended outer terrain (never boxed in floating walls)
    const terrainGeo = new THREE.PlaneGeometry(280, 280, 48, 48);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      posAttr.setY(i, groundHeightAt(vx, vz));
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grassTex,
      roughness: 0.9,
      metalness: 0.05,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // Central Citadel Stone Courtyard (+0.03 Y offset + polygonOffset)
    const courtyardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.72,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const courtyardMesh = new THREE.Mesh(new THREE.CircleGeometry(24, 48), courtyardMat);
    courtyardMesh.rotation.x = -Math.PI / 2;
    courtyardMesh.position.y = 0.03;
    courtyardMesh.receiveShadow = true;
    scene.add(courtyardMesh);

    // Stone walkway leading south -> north toward Portal Obelisk with proportioned UVs
    const walkwayMap = stoneTex.map.clone();
    walkwayMap.repeat.set(2.5, 16);
    walkwayMap.needsUpdate = true;
    const walkwayBump = stoneTex.bumpMap.clone();
    walkwayBump.repeat.set(2.5, 16);
    walkwayBump.needsUpdate = true;
    const walkwayMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      map: walkwayMap,
      bumpMap: walkwayBump,
      bumpScale: 0.08,
      roughness: 0.68,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const walkway = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 36), walkwayMat);
    walkway.rotation.x = -Math.PI / 2;
    walkway.position.set(0, 0.045, 2);
    walkway.receiveShadow = true;
    scene.add(walkway);

    // Architectural stone curb rim around courtyard and walkway borders
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x526075,
      roughness: 0.78,
      metalness: 0.14,
    });
    const courtyardRim = new THREE.Mesh(new THREE.RingGeometry(23.5, 24.45, 48), curbMat);
    courtyardRim.rotation.x = -Math.PI / 2;
    courtyardRim.position.y = 0.05;
    scene.add(courtyardRim);
    [-2.85, 2.85].forEach((cx) => {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 34), curbMat);
      curb.position.set(cx, 0.07, 2);
      scene.add(curb);
    });

    // Portal Obelisk Landmark at (0, 0, -16)
    const portal = buildPortalObelisk();
    portal.group.position.set(0, 0, -16);
    scene.add(portal.group);

    // Portal interaction ring indicator
    const portalCueRing = new THREE.Mesh(
      new THREE.RingGeometry(5.1, 5.55, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    portalCueRing.rotation.x = -Math.PI / 2;
    portalCueRing.position.set(0, 0.06, -16);
    scene.add(portalCueRing);

    // Perimeter Ruin Pillars & Lantern Braziers (grounded at y = 0)
    const pillarStoneMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.82,
      metalness: 0.1,
    });
    const brazierFlameMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf97316,
      emissiveIntensity: 2.0,
      roughness: 0.3,
    });

    const pillarCoords = [
      [-10, -8],
      [10, -8],
      [-14, 4],
      [14, 4],
      [-9, 15],
      [9, 15],
    ];
    const obstacleCircles: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: -16, r: 4.5 },
    ];
    const plinthGeo = new THREE.BoxGeometry(1.7, 0.5, 1.7);
    const shaftGeo = new THREE.CylinderGeometry(0.55, 0.65, 3.8, 8);
    const capGeo = new THREE.BoxGeometry(1.5, 0.35, 1.5);
    const bowlGeo = new THREE.CylinderGeometry(0.45, 0.25, 0.35, 8);
    const flameGeo = new THREE.OctahedronGeometry(0.26, 0);

    pillarCoords.forEach(([px, pz], idx) => {
      const colGroup = new THREE.Group();
      const plinth = new THREE.Mesh(plinthGeo, pillarStoneMat);
      plinth.position.y = 0.25;
      const shaft = new THREE.Mesh(shaftGeo, pillarStoneMat);
      shaft.position.y = 2.4;
      shaft.castShadow = true;
      const cap = new THREE.Mesh(capGeo, pillarStoneMat);
      cap.position.y = 4.45;
      colGroup.add(plinth, shaft, cap);

      if (idx < 4) {
        const bowl = new THREE.Mesh(bowlGeo, pillarStoneMat);
        bowl.position.y = 4.8;
        const flame = new THREE.Mesh(flameGeo, brazierFlameMat);
        flame.position.y = 5.15;
        colGroup.add(bowl, flame);
      }

      colGroup.position.set(px, groundHeightAt(px, pz), pz);
      scene.add(colGroup);
      obstacleCircles.push({ x: px, z: pz, r: 1.05 });
    });

    // Instanced Perimeter Cypress Trees (48) & Boulders (28)
    const treeCount = 48;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 2.6, 7);
    trunkGeo.translate(0, 1.3, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.88, metalness: 0.05 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    const crownGeo = new THREE.ConeGeometry(1.65, 4.4, 7);
    crownGeo.translate(0, 4.1, 0);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05 });
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);

    for (let i = 0; i < treeCount; i++) {
      const angle = (i / treeCount) * Math.PI * 2 + (i % 3) * 0.05;
      const dist = 36 + (i % 5) * 4.5;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;
      const ty = groundHeightAt(tx, tz);
      const scale = 0.85 + ((i * 17) % 30) / 100;

      _v1.set(tx, ty, tz);
      _quat.setFromEuler(new THREE.Euler(0, angle, 0));
      _scaleVec.set(scale, scale, scale);
      _mat4.compose(_v1, _quat, _scaleVec);
      trunkInst.setMatrixAt(i, _mat4);
      crownInst.setMatrixAt(i, _mat4);

      _color.setHSL(0.36 + (i % 4) * 0.02, 0.36, 0.22 + (i % 3) * 0.04);
      crownInst.setColorAt(i, _color);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    scene.add(trunkInst, crownInst);

    const rockCount = 28;
    const rockGeo = new THREE.DodecahedronGeometry(0.95, 0);
    rockGeo.translate(0, 0.45, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.08 });
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const angle = (i / rockCount) * Math.PI * 2 + 0.2;
      const dist = 29 + (i % 4) * 3.8;
      const rx = Math.cos(angle) * dist;
      const rz = Math.sin(angle) * dist;
      const ry = groundHeightAt(rx, rz);
      const s = 0.85 + (i % 5) * 0.15;
      _v1.set(rx, ry, rz);
      _quat.setFromEuler(new THREE.Euler(0.1 * i, angle, 0.08 * i));
      _scaleVec.set(s * 1.2, s * 0.78, s);
      _mat4.compose(_v1, _quat, _scaleVec);
      rockInst.setMatrixAt(i, _mat4);
      _color.setHSL(0.6, 0.12, 0.28 + (i % 3) * 0.05);
      rockInst.setColorAt(i, _color);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    scene.add(rockInst);

    // Pooled InstancedMesh Particle Ring Buffer (96 particles)
    const PARTICLE_CAP = 96;
    const particleGeo = new THREE.OctahedronGeometry(0.14, 0);
    const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const particleInst = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_CAP);
    particleInst.frustumCulled = false;
    const particles: Particle[] = Array.from({ length: PARTICLE_CAP }, () => ({
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.4,
      size: 1,
    }));
    let particleCursor = 0;
    const spawnBurst = (
      x: number,
      y: number,
      z: number,
      count: number,
      colorHex: number,
      speed = 5.5,
      size = 1,
    ) => {
      _color.setHex(colorHex);
      for (let i = 0; i < count; i++) {
        const p = particles[particleCursor];
        particleCursor = (particleCursor + 1) % PARTICLE_CAP;
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.45 + Math.random() * 0.8);
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = Math.cos(a) * sp;
        p.vy = 2.0 + Math.random() * 4.5;
        p.vz = Math.sin(a) * sp;
        p.maxLife = 0.35 + Math.random() * 0.35;
        p.life = p.maxLife;
        p.size = size;
        particleInst.setColorAt(particleCursor, _color);
      }
      if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
    };
    scene.add(particleInst);

    // Hero character setup + custom GLB & AnimationMixer bridge
    let heroModel = buildHeroModel(heroClassRef.current, shadowTex);
    heroModel.group.position.set(0, 0, 10);
    scene.add(heroModel.group);

    const gltfLoader = new GLTFLoader();
    let heroMixer: THREE.AnimationMixer | null = null;
    let heroActions: Partial<Record<HeroAnimState, THREE.AnimationAction>> = {};
    let activeHeroAnim: HeroAnimState | null = null;
    let modelLoadSeq = 0;

    const clearGroupChildren = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children[0];
        grp.remove(child);
      }
    };

    const switchHeroAnim = (next: HeroAnimState) => {
      if (!heroMixer || activeHeroAnim === next) return;
      const nextAction = heroActions[next] ?? heroActions.idle;
      if (!nextAction) return;
      const prevAction = activeHeroAnim ? (heroActions[activeHeroAnim] ?? heroActions.idle) : null;
      if (prevAction && prevAction !== nextAction) {
        prevAction.fadeOut(0.14);
      }
      nextAction.reset().fadeIn(0.14).play();
      activeHeroAnim = next;
    };

    const applyCustomModels = () => {
      const seq = ++modelLoadSeq;
      heroMixer?.stopAllAction();
      heroMixer = null;
      heroActions = {};
      activeHeroAnim = null;

      clearGroupChildren(heroModel.customBodySlot);
      clearGroupChildren(heroModel.customWeaponSlot);
      heroModel.proceduralBody.visible = true;
      heroModel.defaultWeaponGroup.visible = true;

      void loadCustomGlb('hero').then((rec) => {
        if (disposed || seq !== modelLoadSeq || !rec) return;
        gltfLoader.parse(
          rec.buffer.slice(0),
          '',
          (gltf) => {
            if (disposed || seq !== modelLoadSeq) return;
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const size = box.getSize(new THREE.Vector3());
            const height = Math.max(0.01, size.y);
            const scale = 1.95 / height;
            root.scale.setScalar(scale);
            const scaledBox = new THREE.Box3().setFromObject(root);
            const center = scaledBox.getCenter(new THREE.Vector3());
            root.position.set(-center.x, -scaledBox.min.y, -center.z);
            root.rotation.y = Math.PI;
            root.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
              }
            });
            clearGroupChildren(heroModel.customBodySlot);
            heroModel.customBodySlot.add(root);
            heroModel.proceduralBody.visible = false;

            if (gltf.animations && gltf.animations.length > 0) {
              const mixer = new THREE.AnimationMixer(root);
              const clipNames = gltf.animations.map((c) => c.name);
              const actions: Partial<Record<HeroAnimState, THREE.AnimationAction>> = {};
              (['idle', 'run', 'attack', 'block'] as HeroAnimState[]).forEach((st) => {
                const matchName = pickAnimationClipName(clipNames, st);
                const clip = matchName ? gltf.animations.find((c) => c.name === matchName) : undefined;
                if (clip) {
                  const action = mixer.clipAction(clip);
                  if (st === 'attack') {
                    action.setLoop(THREE.LoopOnce, 1);
                    action.clampWhenFinished = true;
                  }
                  actions[st] = action;
                }
              });
              heroMixer = mixer;
              heroActions = actions;
              activeHeroAnim = null;
              switchHeroAnim('idle');
            }
          },
          () => {
            // Keep procedural fallback if custom GLB fails to parse
          },
        );
      });

      void loadCustomGlb('weapon').then((rec) => {
        if (disposed || seq !== modelLoadSeq || !rec) return;
        gltfLoader.parse(
          rec.buffer.slice(0),
          '',
          (gltf) => {
            if (disposed || seq !== modelLoadSeq) return;
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(0.01, size.x, size.y, size.z);
            const scale = 1.25 / maxDim;
            root.scale.setScalar(scale);
            const scaledBox = new THREE.Box3().setFromObject(root);
            const center = scaledBox.getCenter(new THREE.Vector3());
            root.position.set(-center.x, -center.y, -scaledBox.min.z - 0.15);
            root.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                obj.castShadow = true;
              }
            });
            clearGroupChildren(heroModel.customWeaponSlot);
            heroModel.customWeaponSlot.add(root);
            heroModel.defaultWeaponGroup.visible = false;
          },
          () => {
            // Keep procedural weapon fallback
          },
        );
      });
    };

    reloadCustomModelsRef.current = applyCustomModels;
    applyCustomModels();

    rebuildHeroRef.current = (nextClass: HeroClass) => {
      const prevPos = heroModel.group.position.clone();
      const prevRot = heroModel.group.rotation.y;
      scene.remove(heroModel.group);
      heroModel = buildHeroModel(nextClass, shadowTex);
      heroModel.group.position.copy(prevPos);
      heroModel.group.rotation.y = prevRot;
      scene.add(heroModel.group);
      applyCustomModels();
    };

    // Collectible Aether Shards (8 world shards + enemies drop remaining shards)
    const shardGeo = new THREE.OctahedronGeometry(0.45, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
      roughness: 0.15,
      metalness: 0.35,
    });
    const shardRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shardRingGeo = new THREE.RingGeometry(0.55, 0.72, 20);
    const worldShardCoords: Array<[number, number]> = [
      [0, -4],
      [-7, 2],
      [7, 2],
      [-15, -10],
      [15, -10],
      [-18, 10],
      [18, 10],
      [0, 19],
    ];
    const shardsList: ShardPickup[] = worldShardCoords.map(([sx, sz], idx) => {
      const mesh = new THREE.Mesh(shardGeo, shardMat);
      mesh.position.set(sx, groundHeightAt(sx, sz) + 1.0, sz);
      const ring = new THREE.Mesh(shardRingGeo, shardRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(sx, groundHeightAt(sx, sz) + 0.04, sz);
      scene.add(mesh, ring);
      return { mesh, ring, x: sx, z: sz, collected: false, phaseOffset: idx * 0.7 };
    });

    // Enemy Projectiles pool (12)
    const projGeo = new THREE.SphereGeometry(0.28, 10, 10);
    const projMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf97316,
      emissiveIntensity: 2.0,
    });
    const projectiles: Projectile[] = Array.from({ length: 12 }, () => {
      const mesh = new THREE.Mesh(projGeo, projMat);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, x: 0, y: 1.2, z: 0, vx: 0, vz: 0, life: 0, reflected: false, active: false };
    });

    // Pooled Dropped Shards (8) & Healing Vitality Orbs (4) — zero runtime mesh allocations!
    const droppedShardPool: ShardPickup[] = Array.from({ length: 8 }, (_, idx) => {
      const mesh = new THREE.Mesh(shardGeo, shardMat);
      mesh.visible = false;
      const ring = new THREE.Mesh(shardRingGeo, shardRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      scene.add(mesh, ring);
      return { mesh, ring, x: 0, z: 0, collected: true, phaseOffset: idx * 0.9 };
    });

    const healGeo = new THREE.OctahedronGeometry(0.32, 0);
    const healMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    const healthOrbPool: HealthOrb[] = Array.from({ length: 4 }, (_, idx) => {
      const mesh = new THREE.Mesh(healGeo, healMat);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, x: 0, z: 0, active: false, phaseOffset: idx * 1.1 };
    });

    // Pooled Aether Nova Shockwave Ring
    const novaMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const novaRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.3, 32), novaMat);
    novaRing.rotation.x = -Math.PI / 2;
    novaRing.visible = false;
    scene.add(novaRing);

    // Enemies (6 across 3 distinct archetypes)
    const enemySpecs: Array<{ archetype: EnemyArchetype; x: number; z: number; hp: number }> = [
      { archetype: 'construct', x: -12, z: -4, hp: 50 },
      { archetype: 'construct', x: 12, z: -4, hp: 50 },
      { archetype: 'wisp', x: -16, z: -18, hp: 40 },
      { archetype: 'wisp', x: 16, z: -18, hp: 40 },
      { archetype: 'bastion', x: -8, z: -24, hp: 85 },
      { archetype: 'bastion', x: 9, z: -24, hp: 85 },
    ];

    const enemies: EnemyEntity[] = enemySpecs.map((spec, idx) => {
      const built = buildEnemyModel(spec.archetype, shadowTex);
      built.group.position.set(spec.x, groundHeightAt(spec.x, spec.z), spec.z);
      scene.add(built.group);
      return {
        id: idx,
        archetype: spec.archetype,
        group: built.group,
        bodyMat: built.bodyMat,
        coreMat: built.coreMat,
        telegraphRing: built.telegraphRing,
        hp: spec.hp,
        maxHp: spec.hp,
        x: spec.x,
        z: spec.z,
        vx: 0,
        vz: 0,
        facing: 0,
        state: 'patrol',
        stateTimer: 0,
        flashTimer: 0,
        koTimer: 0,
        hitThisSwing: false,
        homeX: spec.x,
        homeZ: spec.z,
        chargeDirX: 0,
        chargeDirZ: 1,
      };
    });

    // Simulation state
    const sim = {
      px: 0,
      pz: 10,
      pvx: 0,
      pvz: 0,
      facing: 0, // 0 faces -Z (toward Portal Obelisk!)
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      shards: 0,
      enemiesDefeated: 0,
      elapsedSec: 0,
      combo: 0,
      comboTimer: 0,
      attackTimer: 0,
      attackCooldown: 0,
      dashTimer: 0,
      dashCooldown: 0,
      skillCooldown: 0,
      novaAnimTimer: 0,
      isBlocking: false,
      blockHeldSec: 0,
      invulnTimer: 0,
      hitstopTimer: 0,
      trauma: 0,
      gaitPhase: 0,
      scaleY: 1,
      scaleXZ: 1,
      actionBadge: 'none' as 'none' | 'parry' | 'block' | 'nova' | 'heal',
      actionBadgeTimer: 0,
      outcome: 'none' as 'none' | 'victory' | 'defeat',
      finishBeatTimer: 0,
      lastRunNonce: resetSignalRef.current,
      lastHudPush: 0,
    };

    const resetWorldState = () => {
      sim.px = 0;
      sim.pz = 10;
      sim.pvx = 0;
      sim.pvz = 0;
      sim.facing = 0;
      sim.hp = 100;
      sim.maxHp = 100;
      sim.stamina = 100;
      sim.maxStamina = 100;
      sim.shards = 0;
      sim.enemiesDefeated = 0;
      sim.elapsedSec = 0;
      sim.combo = 0;
      sim.comboTimer = 0;
      sim.attackTimer = 0;
      sim.attackCooldown = 0;
      sim.dashTimer = 0;
      sim.dashCooldown = 0;
      sim.skillCooldown = 0;
      sim.novaAnimTimer = 0;
      sim.isBlocking = false;
      sim.blockHeldSec = 0;
      sim.invulnTimer = 0.5;
      sim.hitstopTimer = 0;
      sim.trauma = 0;
      sim.scaleY = 1;
      sim.scaleXZ = 1;
      sim.actionBadge = 'none';
      sim.actionBadgeTimer = 0;
      sim.outcome = 'none';
      sim.finishBeatTimer = 0;

      heroModel.group.position.set(0, 0, 10);
      heroModel.group.rotation.set(0, 0, 0);
      heroModel.group.scale.set(1, 1, 1);
      heroModel.shieldMesh.visible = false;
      novaRing.visible = false;

      shardsList.forEach((s, idx) => {
        const [sx, sz] = worldShardCoords[idx];
        s.collected = false;
        s.x = sx;
        s.z = sz;
        s.mesh.visible = true;
        s.ring.visible = true;
      });
      droppedShardPool.forEach((d) => {
        d.collected = true;
        d.mesh.visible = false;
        d.ring.visible = false;
      });
      healthOrbPool.forEach((h) => {
        h.active = false;
        h.mesh.visible = false;
      });

      projectiles.forEach((pr) => {
        pr.active = false;
        pr.reflected = false;
        pr.mesh.visible = false;
      });

      enemies.forEach((en, idx) => {
        const spec = enemySpecs[idx];
        en.hp = spec.hp;
        en.x = spec.x;
        en.z = spec.z;
        en.vx = 0;
        en.vz = 0;
        en.state = 'patrol';
        en.stateTimer = 0;
        en.flashTimer = 0;
        en.koTimer = 0;
        en.hitThisSwing = false;
        en.group.visible = true;
        en.group.position.set(spec.x, groundHeightAt(spec.x, spec.z), spec.z);
        en.group.rotation.set(0, 0, 0);
        en.group.scale.set(1, 1, 1);
        (en.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
      });

      onHudSyncRef.current({
        hp: sim.hp,
        maxHp: sim.maxHp,
        stamina: sim.stamina,
        maxStamina: sim.maxStamina,
        shards: sim.shards,
        targetShards: TARGET_SHARDS,
        enemiesDefeated: sim.enemiesDefeated,
        elapsedSec: 0,
        nearPortal: false,
        dashReady: true,
        isBlocking: false,
        combo: 0,
        actionBadge: 'none',
        outcome: 'none',
      });
    };

    // Unified Input Hub
    const keysHeld = new Set<string>();
    let attackBufferTimer = 0;
    let dashBufferTimer = 0;
    let skillBufferTimer = 0;
    let mouseBlocking = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (phaseRef.current === 'playing' || phaseRef.current === 'paused') {
          e.preventDefault();
          onTogglePauseRef.current();
        }
        return;
      }

      if (phaseRef.current !== 'playing') return;

      if (!e.repeat) {
        if (e.code === 'Space') {
          e.preventDefault();
          dashBufferTimer = 0.14;
        }
        if (e.code === 'KeyQ' || e.code === 'KeyR') {
          skillBufferTimer = 0.14;
        }
        if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyJ') {
          const distPortal = Math.hypot(sim.px - 0, sim.pz - -16);
          if (e.code === 'KeyE' && distPortal < 6.0) {
            onOpenPortalRef.current();
            return;
          }
          attackBufferTimer = 0.14;
        }
      }
      keysHeld.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeld.delete(e.code);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing') return;
      if (e.target !== renderer.domElement) return;
      if (e.button === 2) {
        mouseBlocking = true;
      } else {
        attackBufferTimer = 0.14;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2) {
        mouseBlocking = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (phaseRef.current === 'playing') {
        e.preventDefault();
      }
    };

    const clearInputs = () => {
      keysHeld.clear();
      mouseBlocking = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const startTimeMs = performance.now();
    let lastTimeMs = startTimeMs;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const camTargetPos = new THREE.Vector3(0, 12, 24);
    const camLookAtPos = new THREE.Vector3(0, 2, -6);

    const tick = () => {
      if (disposed) return;
      const nowFrameMs = performance.now();
      const rawDt = (nowFrameMs - lastTimeMs) / 1000;
      lastTimeMs = nowFrameMs;
      const dt = clampDt(rawDt);
      const elapsed = (nowFrameMs - startTimeMs) / 1000;

      if (resetSignalRef.current !== sim.lastRunNonce) {
        sim.lastRunNonce = resetSignalRef.current;
        resetWorldState();
        clearInputs();
      }

      // Always animate portal monument rings & floating core
      portal.ringOuter.rotation.z = elapsed * 0.45;
      portal.ringOuter.rotation.x = Math.sin(elapsed * 0.4) * 0.25;
      portal.ringInner.rotation.y = -elapsed * 0.72;
      portal.core.rotation.y = elapsed * 1.1;
      portal.core.position.y = 4.1 + Math.sin(elapsed * 2.2) * 0.16;
      portalPointLight.intensity = 4.0 + Math.sin(elapsed * 3.1) * 0.8;

      const curPhase = phaseRef.current;

      if (curPhase === 'title') {
        switchHeroAnim('idle');
        heroMixer?.update(dt);
        // Atmospheric live world flyover orbit around Sanctuary & Portal Obelisk
        const orbitAngle = elapsed * 0.16;
        _v1.set(Math.sin(orbitAngle) * 23, 9.5 + Math.sin(elapsed * 0.35) * 1.6, Math.cos(orbitAngle) * 21 - 2);
        const dampCam = 1 - Math.exp(-3.5 * dt);
        camTargetPos.lerp(_v1, dampCam);
        _v2.set(0, 3.2, -10);
        camLookAtPos.lerp(_v2, dampCam);
        camera.position.copy(camTargetPos);
        camera.lookAt(camLookAtPos);
      } else if (curPhase === 'playing') {
        // Consume UI & gesture bridge triggers
        const bridge = inputBridgeRef.current;
        if (bridge.triggerAttack) {
          attackBufferTimer = 0.14;
          bridge.triggerAttack = false;
        }
        if (bridge.triggerDash) {
          dashBufferTimer = 0.14;
          bridge.triggerDash = false;
        }
        if (bridge.triggerSkill) {
          skillBufferTimer = 0.14;
          bridge.triggerSkill = false;
        }
        if (bridge.triggerPortal) {
          bridge.triggerPortal = false;
          if (Math.hypot(sim.px - 0, sim.pz - -16) < 6.0) {
            onOpenPortalRef.current();
          }
        }

        const applyDamageToPlayer = (rawDmg: number, attacker?: EnemyEntity) => {
          const evalHit = evaluateIncomingHit({
            rawDamage: rawDmg,
            isBlocking: sim.isBlocking,
            blockHeldSec: sim.blockHeldSec,
            stamina: sim.stamina,
          });
          sim.stamina = Math.max(0, Math.min(sim.maxStamina, sim.stamina + evalHit.staminaDelta));

          if (evalHit.parried) {
            sim.invulnTimer = 0.45;
            sim.hitstopTimer = 0.06;
            sim.trauma = Math.min(1, sim.trauma + 0.3);
            sim.actionBadge = 'parry';
            sim.actionBadgeTimer = 1.2;
            rpgAudio.playBlock(true);
            triggerTelegramHaptic('heavy');
            spawnBurst(sim.px, groundHeightAt(sim.px, sim.pz) + 1.2, sim.pz, 18, 0xfbbf24, 7.2, 1.2);
            if (attacker && attacker.state !== 'ko') {
              attacker.hp = Math.max(0, attacker.hp - 18);
              attacker.flashTimer = 0.12;
              attacker.state = 'stunned';
              attacker.stateTimer = evalHit.stunSec;
              const adx = attacker.x - sim.px;
              const adz = attacker.z - sim.pz;
              const ad = Math.max(0.2, Math.hypot(adx, adz));
              attacker.vx = (adx / ad) * 11;
              attacker.vz = (adz / ad) * 11;
            }
            return evalHit;
          }

          if (evalHit.blocked) {
            sim.hp = Math.max(0, sim.hp - evalHit.damage);
            sim.invulnTimer = 0.35;
            sim.trauma = Math.min(1, sim.trauma + 0.18);
            sim.actionBadge = 'block';
            sim.actionBadgeTimer = 0.9;
            rpgAudio.playBlock(false);
            triggerTelegramHaptic('light');
            spawnBurst(sim.px, groundHeightAt(sim.px, sim.pz) + 1.1, sim.pz, 10, 0x38bdf8, 5.0, 0.9);
            if (attacker && attacker.state !== 'ko') {
              attacker.state = 'stunned';
              attacker.stateTimer = evalHit.stunSec;
              const adx = attacker.x - sim.px;
              const adz = attacker.z - sim.pz;
              const ad = Math.max(0.2, Math.hypot(adx, adz));
              attacker.vx = (adx / ad) * 6.5;
              attacker.vz = (adz / ad) * 6.5;
            }
            return evalHit;
          }

          sim.hp = Math.max(0, sim.hp - evalHit.damage);
          sim.invulnTimer = 0.65;
          sim.trauma = Math.min(1, sim.trauma + 0.52);
          rpgAudio.playPlayerHurt();
          triggerTelegramNotification('error');
          spawnBurst(sim.px, groundHeightAt(sim.px, sim.pz) + 1.0, sim.pz, 14, 0xef4444, 5.6, 1.0);
          if (sim.hp <= 0) {
            sim.outcome = 'defeat';
            sim.finishBeatTimer = 0.45;
          }
          return evalHit;
        };

        // Hitstop freezes simulation physics while camera shake & flashes keep ticking
        sim.trauma = Math.max(0, sim.trauma - dt * 1.9);
        if (sim.hitstopTimer > 0) {
          sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
        } else if (sim.outcome === 'none') {
          sim.elapsedSec += dt;
          attackBufferTimer = Math.max(0, attackBufferTimer - dt);
          dashBufferTimer = Math.max(0, dashBufferTimer - dt);
          skillBufferTimer = Math.max(0, skillBufferTimer - dt);
          sim.attackCooldown = Math.max(0, sim.attackCooldown - dt);
          sim.dashCooldown = Math.max(0, sim.dashCooldown - dt);
          sim.skillCooldown = Math.max(0, sim.skillCooldown - dt);
          sim.invulnTimer = Math.max(0, sim.invulnTimer - dt);
          sim.comboTimer = Math.max(0, sim.comboTimer - dt);
          sim.actionBadgeTimer = Math.max(0, sim.actionBadgeTimer - dt);
          if (sim.actionBadgeTimer === 0) sim.actionBadge = 'none';
          if (sim.comboTimer === 0) sim.combo = 0;

          // Blocking state (Shift / Right-Click / Gesture Hold)
          const wantBlock =
            bridge.isBlocking ||
            mouseBlocking ||
            keysHeld.has('ShiftLeft') ||
            keysHeld.has('ShiftRight');
          if (wantBlock && sim.dashTimer <= 0 && sim.stamina > 3) {
            if (!sim.isBlocking) {
              sim.blockHeldSec = 0;
            } else {
              sim.blockHeldSec += dt;
            }
            sim.isBlocking = true;
            sim.stamina = Math.max(0, sim.stamina - 4 * dt);
          } else {
            sim.isBlocking = false;
            sim.blockHeldSec = 0;
            sim.stamina = Math.min(sim.maxStamina, sim.stamina + 24 * dt);
          }

          heroModel.shieldMesh.visible = sim.isBlocking;
          if (sim.isBlocking) {
            const isParryWindow = sim.blockHeldSec <= 0.28;
            heroModel.shieldMat.color.setHex(isParryWindow ? 0xfbbf24 : 0x38bdf8);
            heroModel.shieldMat.emissive.setHex(isParryWindow ? 0xf59e0b : 0x0ea5e9);
            heroModel.shieldMat.emissiveIntensity = isParryWindow ? 2.1 : 1.25;
            heroModel.shieldMesh.rotation.z = elapsed * 2.5;
          }

          // Movement vector
          let ix = bridge.moveX;
          let iz = bridge.moveY;
          if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) iz -= 1;
          if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) iz += 1;
          if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) ix -= 1;
          if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) ix += 1;

          const inputMag = Math.hypot(ix, iz);
          if (inputMag > 1) {
            ix /= inputMag;
            iz /= inputMag;
          }

          // Aether Nova Shockwave Skill (Q or Double-Tap gesture, costs 38 stamina)
          if (skillBufferTimer > 0 && sim.skillCooldown <= 0 && sim.stamina >= 38) {
            skillBufferTimer = 0;
            sim.skillCooldown = 2.6;
            sim.stamina = Math.max(0, sim.stamina - 38);
            sim.novaAnimTimer = 0.42;
            sim.actionBadge = 'nova';
            sim.actionBadgeTimer = 1.1;
            novaRing.visible = true;
            novaRing.position.set(sim.px, groundHeightAt(sim.px, sim.pz) + 0.16, sim.pz);
            novaRing.scale.setScalar(0.5);
            rpgAudio.playNova();
            triggerTelegramHaptic('heavy');
            spawnBurst(sim.px, groundHeightAt(sim.px, sim.pz) + 0.9, sim.pz, 22, 0x38bdf8, 8.2, 1.3);

            for (const en of enemies) {
              if (en.state === 'ko') continue;
              const ndx = en.x - sim.px;
              const ndz = en.z - sim.pz;
              const nd = Math.hypot(ndx, ndz);
              if (nd < 5.6) {
                en.hp -= 32;
                en.flashTimer = 0.12;
                en.state = 'stunned';
                en.stateTimer = 0.75;
                const push = nd > 0.05 ? 12 / nd : 1;
                en.vx += ndx * push;
                en.vz += ndz * push;
                sim.combo += 1;
                sim.comboTimer = 3.2;
                if (en.hp <= 0) {
                  en.state = 'ko';
                  en.koTimer = 0.42;
                  sim.enemiesDefeated += 1;
                  const shardSlot = droppedShardPool.find((d) => d.collected);
                  if (shardSlot) {
                    const dy = groundHeightAt(en.x, en.z);
                    shardSlot.collected = false;
                    shardSlot.x = en.x;
                    shardSlot.z = en.z;
                    shardSlot.mesh.position.set(en.x, dy + 1.0, en.z);
                    shardSlot.ring.position.set(en.x, dy + 0.04, en.z);
                    shardSlot.mesh.visible = true;
                    shardSlot.ring.visible = true;
                  }
                }
              }
            }
          }

          if (sim.novaAnimTimer > 0) {
            sim.novaAnimTimer = Math.max(0, sim.novaAnimTimer - dt);
            const t = 1 - sim.novaAnimTimer / 0.42;
            novaRing.scale.setScalar(0.6 + t * 5.2);
            novaMat.opacity = (1 - t) * 0.85;
            if (sim.novaAnimTimer <= 0) {
              novaRing.visible = false;
            }
          }

          // Dash buffered trigger (swipe or Space)
          if (dashBufferTimer > 0 && sim.dashCooldown <= 0 && sim.dashTimer <= 0 && sim.stamina >= 20) {
            dashBufferTimer = 0;
            sim.dashTimer = 0.18;
            sim.dashCooldown = 1.0;
            sim.stamina = Math.max(0, sim.stamina - 20);
            sim.invulnTimer = Math.max(sim.invulnTimer, 0.28);
            sim.scaleY = 0.82;
            sim.scaleXZ = 1.2;
            const hasSwipeDir = Math.hypot(bridge.dashDirX, bridge.dashDirY) > 0.1;
            const dx = hasSwipeDir ? bridge.dashDirX : inputMag > 0.1 ? ix : -Math.sin(sim.facing);
            const dz = hasSwipeDir ? bridge.dashDirY : inputMag > 0.1 ? iz : -Math.cos(sim.facing);
            bridge.dashDirX = 0;
            bridge.dashDirY = 0;
            sim.pvx = dx * 21;
            sim.pvz = dz * 21;
            rpgAudio.playDash();
            triggerTelegramHaptic('light');
            spawnBurst(sim.px, groundHeightAt(sim.px, sim.pz) + 0.5, sim.pz, 6, 0x38bdf8, 4.5, 0.9);
          }

          // Attack buffered trigger
          if (attackBufferTimer > 0 && sim.attackCooldown <= 0 && sim.attackTimer <= 0) {
            attackBufferTimer = 0;
            sim.attackTimer = 0.34;
            sim.attackCooldown = 0.42;
            sim.scaleY = 1.12;
            sim.scaleXZ = 0.9;
            enemies.forEach((en) => {
              en.hitThisSwing = false;
            });
            rpgAudio.playAttack();
            triggerTelegramHaptic('medium');
          }

          // Velocity integration (slightly slower while holding block)
          if (sim.dashTimer > 0) {
            sim.dashTimer = Math.max(0, sim.dashTimer - dt);
          } else {
            const baseSpeed = heroClassRef.current === 'ranger' ? 9.8 : 8.6;
            const maxSpeed = sim.isBlocking ? baseSpeed * 0.55 : baseSpeed;
            const targetVx = ix * maxSpeed;
            const targetVz = iz * maxSpeed;
            const accel = 1 - Math.exp(-14 * dt);
            sim.pvx = THREE.MathUtils.lerp(sim.pvx, targetVx, accel);
            sim.pvz = THREE.MathUtils.lerp(sim.pvz, targetVz, accel);
          }

          sim.px += sim.pvx * dt;
          sim.pz += sim.pvz * dt;

          // Keep inside natural arena ridge
          const distCenter = Math.hypot(sim.px, sim.pz);
          if (distCenter > ARENA_RADIUS) {
            const scale = ARENA_RADIUS / distCenter;
            sim.px *= scale;
            sim.pz *= scale;
          }

          // Resolve pillar & obelisk circle collisions
          for (const obs of obstacleCircles) {
            const dx = sim.px - obs.x;
            const dz = sim.pz - obs.z;
            const d = Math.hypot(dx, dz);
            const minD = obs.r + 0.55;
            if (d > 0.001 && d < minD) {
              sim.px = obs.x + (dx / d) * minD;
              sim.pz = obs.z + (dz / d) * minD;
            }
          }

          const speedNow = Math.hypot(sim.pvx, sim.pvz);
          if (speedNow > 0.4) {
            const desiredAngle = Math.atan2(-sim.pvx, -sim.pvz);
            let diff = desiredAngle - sim.facing;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            sim.facing += diff * (1 - Math.exp(-14 * dt));
            sim.gaitPhase += speedNow * dt * 1.45;
          }

          // Squash & stretch recovery
          const sqDamp = 1 - Math.exp(-12 * dt);
          sim.scaleY = THREE.MathUtils.lerp(sim.scaleY, 1, sqDamp);
          sim.scaleXZ = THREE.MathUtils.lerp(sim.scaleXZ, 1, sqDamp);

          const py = groundHeightAt(sim.px, sim.pz);
          const bob = speedNow > 0.5 && !heroMixer ? Math.abs(Math.sin(sim.gaitPhase)) * 0.1 : 0;
          heroModel.group.position.set(sim.px, py + bob, sim.pz);
          heroModel.group.rotation.y = sim.facing;
          heroModel.group.scale.set(sim.scaleXZ, sim.scaleY, sim.scaleXZ);

          if (heroMixer) {
            const desiredAnim: HeroAnimState =
              sim.attackTimer > 0
                ? 'attack'
                : sim.isBlocking
                  ? 'block'
                  : speedNow > 0.5
                    ? 'run'
                    : 'idle';
            switchHeroAnim(desiredAnim);
            heroMixer.update(dt);
          }

          // Weapon swing animation & active hit window (windup 0.08 -> active 0.16 -> recovery 0.10)
          if (sim.attackTimer > 0) {
            sim.attackTimer = Math.max(0, sim.attackTimer - dt);
            const progress = 1 - sim.attackTimer / 0.34;
            if (progress < 0.24) {
              heroModel.weaponPivot.rotation.y = -0.8 * (progress / 0.24);
            } else if (progress < 0.72) {
              const p = (progress - 0.24) / 0.48;
              heroModel.weaponPivot.rotation.y = -0.8 + p * 2.4;
              heroModel.weaponPivot.rotation.x = Math.sin(p * Math.PI) * 0.45;

              // Check enemy hits in forward arc
              const fx = -Math.sin(sim.facing);
              const fz = -Math.cos(sim.facing);
              const attackReach = heroClassRef.current === 'arcanist' ? 4.4 : 3.6;
              for (const en of enemies) {
                if (en.state === 'ko' || en.hitThisSwing) continue;
                const edx = en.x - sim.px;
                const edz = en.z - sim.pz;
                const ed = Math.hypot(edx, edz);
                if (ed < attackReach) {
                  const dot = ed > 0.01 ? (edx / ed) * fx + (edz / ed) * fz : 1;
                  if (dot > 0.15 || ed < 1.6) {
                    en.hitThisSwing = true;
                    const baseDmg = heroClassRef.current === 'warden' ? 28 : 24;
                    const dmg = computeComboDamage(baseDmg, sim.combo);
                    en.hp -= dmg;
                    en.flashTimer = 0.06;
                    const kb = ed > 0.01 ? 8.5 / ed : 0;
                    en.vx += edx * kb;
                    en.vz += edz * kb;
                    sim.combo += 1;
                    sim.comboTimer = 3.2;
                    sim.hitstopTimer = 0.045;
                    sim.trauma = Math.min(1, sim.trauma + 0.35);
                    rpgAudio.playHit(en.hp <= 0);
                    triggerTelegramHaptic('heavy');
                    spawnBurst(en.x, groundHeightAt(en.x, en.z) + 1.1, en.z, 14, 0xfbbf24, 6.2, 1.1);

                    if (en.hp <= 0) {
                      en.state = 'ko';
                      en.koTimer = 0.42;
                      sim.enemiesDefeated += 1;
                      const shardSlot = droppedShardPool.find((d) => d.collected);
                      if (shardSlot) {
                        const dy = groundHeightAt(en.x, en.z);
                        shardSlot.collected = false;
                        shardSlot.x = en.x;
                        shardSlot.z = en.z;
                        shardSlot.mesh.position.set(en.x, dy + 1.0, en.z);
                        shardSlot.ring.position.set(en.x, dy + 0.04, en.z);
                        shardSlot.mesh.visible = true;
                        shardSlot.ring.visible = true;
                      }
                      // Every 2nd KO drops an emerald Vitality Orb (+24 HP)
                      if (sim.enemiesDefeated % 2 === 0) {
                        const orbSlot = healthOrbPool.find((o) => !o.active);
                        if (orbSlot) {
                          orbSlot.active = true;
                          orbSlot.x = en.x + 0.8;
                          orbSlot.z = en.z + 0.6;
                          orbSlot.mesh.position.set(orbSlot.x, groundHeightAt(orbSlot.x, orbSlot.z) + 0.9, orbSlot.z);
                          orbSlot.mesh.visible = true;
                        }
                      }
                    }
                  }
                }
              }
            } else {
              const p = (progress - 0.72) / 0.28;
              heroModel.weaponPivot.rotation.y = THREE.MathUtils.lerp(1.6, 0, p);
              heroModel.weaponPivot.rotation.x = 0;
            }
          } else {
            heroModel.weaponPivot.rotation.y = THREE.MathUtils.lerp(heroModel.weaponPivot.rotation.y, 0, 1 - Math.exp(-12 * dt));
            heroModel.weaponPivot.rotation.x = 0;
          }

          // Collect shards (zero-allocation pooled loops)
          const processShardList = (list: ShardPickup[]) => {
            for (const sh of list) {
              if (sh.collected) continue;
              sh.mesh.rotation.y = elapsed * 2.2 + sh.phaseOffset;
              sh.mesh.position.y = groundHeightAt(sh.x, sh.z) + 1.05 + Math.sin(elapsed * 3 + sh.phaseOffset) * 0.16;
              if (Math.hypot(sh.x - sim.px, sh.z - sim.pz) < 1.65) {
                sh.collected = true;
                sh.mesh.visible = false;
                sh.ring.visible = false;
                sim.shards += 1;
                sim.hp = Math.min(sim.maxHp, sim.hp + 8);
                rpgAudio.playPickup();
                triggerTelegramHaptic('light');
                spawnBurst(sh.x, groundHeightAt(sh.x, sh.z) + 1.0, sh.z, 12, 0x38bdf8, 5.2, 1.0);
                if (sim.shards >= TARGET_SHARDS && sim.outcome === 'none') {
                  sim.outcome = 'victory';
                  sim.finishBeatTimer = 0.45;
                  rpgAudio.playLevelUp();
                  triggerTelegramNotification('success');
                }
              }
            }
          };
          processShardList(shardsList);
          processShardList(droppedShardPool);

          // Collect Vitality Orbs
          for (const orb of healthOrbPool) {
            if (!orb.active) continue;
            orb.mesh.rotation.y = elapsed * 3 + orb.phaseOffset;
            orb.mesh.position.y = groundHeightAt(orb.x, orb.z) + 0.9 + Math.sin(elapsed * 4 + orb.phaseOffset) * 0.14;
            if (Math.hypot(orb.x - sim.px, orb.z - sim.pz) < 1.6) {
              orb.active = false;
              orb.mesh.visible = false;
              sim.hp = Math.min(sim.maxHp, sim.hp + 24);
              sim.actionBadge = 'heal';
              sim.actionBadgeTimer = 0.95;
              rpgAudio.playPickup();
              spawnBurst(orb.x, groundHeightAt(orb.x, orb.z) + 0.9, orb.z, 12, 0x34d399, 5.0, 1.0);
            }
          }

          // Enemy AI updates with crowd attack token cap (max 2 active attackers)
          let activeAttackers = enemies.filter((e) => e.state === 'windup' || e.state === 'attack').length;
          for (const en of enemies) {
            if (en.state === 'ko') {
              en.koTimer -= dt;
              const t = Math.max(0, en.koTimer / 0.42);
              en.group.rotation.x = (1 - t) * (Math.PI / 2);
              en.group.scale.setScalar(0.35 + t * 0.65);
              if (en.koTimer <= 0) {
                en.group.visible = false;
              }
              continue;
            }

            // Flash feedback
            if (en.flashTimer > 0) {
              en.flashTimer = Math.max(0, en.flashTimer - dt);
              en.bodyMat.emissive.setHex(0xffffff);
              en.bodyMat.emissiveIntensity = 0.9;
            } else {
              en.bodyMat.emissive.setHex(0x000000);
              en.bodyMat.emissiveIntensity = 0;
            }

            const dx = sim.px - en.x;
            const dz = sim.pz - en.z;
            const dist = Math.hypot(dx, dz);
            const ringMat = en.telegraphRing.material as THREE.MeshBasicMaterial;

            if (en.state === 'patrol') {
              ringMat.opacity = 0;
              const patrolAngle = elapsed * 0.7 + en.id * 1.4;
              const tx = en.homeX + Math.cos(patrolAngle) * 2.5;
              const tz = en.homeZ + Math.sin(patrolAngle) * 2.5;
              en.x += (tx - en.x) * dt * 1.2;
              en.z += (tz - en.z) * dt * 1.2;
              if (dist < 13.5) {
                en.state = 'chase';
              }
            } else if (en.state === 'chase') {
              ringMat.opacity = 0;
              if (dist > 22) {
                en.state = 'patrol';
              } else {
                const desiredFacing = Math.atan2(-dx, -dz);
                en.facing = desiredFacing;
                if (en.archetype === 'wisp') {
                  // Kiter policy: maintain 8-10m range and strafe
                  const strafeX = -dz / Math.max(0.1, dist);
                  const strafeZ = dx / Math.max(0.1, dist);
                  const radial = dist < 7 ? -1 : dist > 11 ? 1 : 0;
                  en.vx = THREE.MathUtils.lerp(en.vx, (dx / dist) * radial * 3.5 + strafeX * 2.8, 4 * dt);
                  en.vz = THREE.MathUtils.lerp(en.vz, (dz / dist) * radial * 3.5 + strafeZ * 2.8, 4 * dt);
                  if (dist < 13 && activeAttackers < 2) {
                    en.state = 'windup';
                    en.stateTimer = 0.58;
                    activeAttackers += 1;
                    rpgAudio.playTelegraph();
                  }
                } else if (en.archetype === 'bastion') {
                  // Heavy charger: closes to 9m then telegraphs linear charge
                  en.vx = THREE.MathUtils.lerp(en.vx, (dx / Math.max(0.1, dist)) * 3.0, 4 * dt);
                  en.vz = THREE.MathUtils.lerp(en.vz, (dz / Math.max(0.1, dist)) * 3.0, 4 * dt);
                  if (dist < 9.5 && activeAttackers < 2) {
                    en.state = 'windup';
                    en.stateTimer = 0.65;
                    en.chargeDirX = dx / Math.max(0.1, dist);
                    en.chargeDirZ = dz / Math.max(0.1, dist);
                    activeAttackers += 1;
                    rpgAudio.playTelegraph();
                  }
                } else {
                  // Construct chaser
                  en.vx = THREE.MathUtils.lerp(en.vx, (dx / Math.max(0.1, dist)) * 4.4, 5 * dt);
                  en.vz = THREE.MathUtils.lerp(en.vz, (dz / Math.max(0.1, dist)) * 4.4, 5 * dt);
                  if (dist < 2.6 && activeAttackers < 2) {
                    en.state = 'windup';
                    en.stateTimer = 0.45;
                    activeAttackers += 1;
                    rpgAudio.playTelegraph();
                  }
                }
              }
            } else if (en.state === 'windup') {
              en.stateTimer -= dt;
              en.vx *= 0.85;
              en.vz *= 0.85;
              ringMat.opacity = 0.45 + Math.sin(elapsed * 26) * 0.25;
              en.telegraphRing.scale.setScalar(1.0 + (1 - Math.max(0, en.stateTimer) / 0.65) * 0.35);
              if (en.stateTimer <= 0) {
                ringMat.opacity = 0;
                en.telegraphRing.scale.setScalar(1);
                en.state = 'attack';
                if (en.archetype === 'wisp') {
                  // Spawn ranged orb toward player
                  const slot = projectiles.find((p) => !p.active);
                  if (slot) {
                    const nd = Math.max(0.1, Math.hypot(dx, dz));
                    slot.active = true;
                    slot.reflected = false;
                    slot.x = en.x;
                    slot.y = groundHeightAt(en.x, en.z) + 1.3;
                    slot.z = en.z;
                    slot.vx = (dx / nd) * 11.5;
                    slot.vz = (dz / nd) * 11.5;
                    slot.life = 2.4;
                    slot.mesh.position.set(slot.x, slot.y, slot.z);
                    slot.mesh.visible = true;
                  }
                  en.stateTimer = 0.25;
                } else if (en.archetype === 'bastion') {
                  en.stateTimer = 0.42;
                  en.vx = en.chargeDirX * 13.5;
                  en.vz = en.chargeDirZ * 13.5;
                } else {
                  en.stateTimer = 0.24;
                  if (dist < 2.8 && sim.invulnTimer <= 0 && sim.outcome === 'none') {
                    applyDamageToPlayer(14, en);
                  }
                }
              }
            } else if (en.state === 'attack') {
              en.stateTimer -= dt;
              if (en.archetype === 'bastion' && dist < 1.85 && sim.invulnTimer <= 0 && sim.outcome === 'none') {
                applyDamageToPlayer(20, en);
              }
              if (en.stateTimer <= 0) {
                en.state = 'recover';
                en.stateTimer = 0.75;
              }
            } else if (en.state === 'stunned') {
              en.stateTimer -= dt;
              ringMat.opacity = 0;
              en.vx *= 0.85;
              en.vz *= 0.85;
              en.bodyMat.emissive.setHex(0xfbbf24);
              en.bodyMat.emissiveIntensity = 0.35;
              if (en.stateTimer <= 0) {
                en.state = 'chase';
              }
            } else if (en.state === 'recover') {
              en.stateTimer -= dt;
              en.vx *= 0.85;
              en.vz *= 0.85;
              if (en.stateTimer <= 0) {
                en.state = 'chase';
              }
            }

            en.x += en.vx * dt;
            en.z += en.vz * dt;
            const eDist = Math.hypot(en.x, en.z);
            if (eDist > ARENA_RADIUS - 2) {
              en.x *= (ARENA_RADIUS - 2) / eDist;
              en.z *= (ARENA_RADIUS - 2) / eDist;
            }
            en.vx *= Math.exp(-4 * dt);
            en.vz *= Math.exp(-4 * dt);

            const ey = groundHeightAt(en.x, en.z);
            const hover = en.archetype === 'wisp' ? Math.sin(elapsed * 3.5 + en.id) * 0.2 : 0;
            en.group.position.set(en.x, ey + hover, en.z);
            en.group.rotation.y = en.facing;
          }

          // Update enemy / reflected projectiles
          for (const pr of projectiles) {
            if (!pr.active) continue;
            pr.life -= dt;
            pr.x += pr.vx * dt;
            pr.z += pr.vz * dt;
            pr.mesh.position.set(pr.x, pr.y, pr.z);
            if (pr.life <= 0) {
              pr.active = false;
              pr.mesh.visible = false;
              continue;
            }
            if (pr.reflected) {
              for (const en of enemies) {
                if (en.state === 'ko') continue;
                if (Math.hypot(pr.x - en.x, pr.z - en.z) < 1.1) {
                  pr.active = false;
                  pr.mesh.visible = false;
                  en.hp -= 28;
                  en.flashTimer = 0.1;
                  en.state = 'stunned';
                  en.stateTimer = 0.8;
                  rpgAudio.playHit(true);
                  spawnBurst(en.x, groundHeightAt(en.x, en.z) + 1.2, en.z, 12, 0x38bdf8, 6.0, 1.0);
                  if (en.hp <= 0) {
                    en.state = 'ko';
                    en.koTimer = 0.42;
                    sim.enemiesDefeated += 1;
                  }
                  break;
                }
              }
            } else if (
              Math.hypot(pr.x - sim.px, pr.z - sim.pz) < 0.95 &&
              sim.invulnTimer <= 0 &&
              sim.outcome === 'none'
            ) {
              const hit = applyDamageToPlayer(12);
              if (hit.parried) {
                pr.reflected = true;
                pr.vx = -pr.vx * 1.45;
                pr.vz = -pr.vz * 1.45;
                pr.life = 1.6;
              } else {
                pr.active = false;
                pr.mesh.visible = false;
              }
            }
          }
        }

        // Handle post-victory/defeat beat before triggering modal
        if (sim.outcome !== 'none' && sim.finishBeatTimer > 0) {
          sim.finishBeatTimer -= dt;
          if (sim.finishBeatTimer <= 0) {
            onRunEndRef.current({
              outcome: sim.outcome,
              shards: sim.shards,
              enemiesDefeated: sim.enemiesDefeated,
              durationSec: Math.round(sim.elapsedSec),
            });
          }
        }

        // Smooth third-person follow camera + trauma shake
        const dampCam = 1 - Math.exp(-8 * dt);
        _v1.set(sim.px, groundHeightAt(sim.px, sim.pz) + 10.5, sim.pz + 13.5);
        camTargetPos.lerp(_v1, dampCam);
        _v2.set(sim.px, groundHeightAt(sim.px, sim.pz) + 1.5, sim.pz - 1.5);
        camLookAtPos.lerp(_v2, dampCam);

        const shakeMag = sim.trauma * sim.trauma * 0.42;
        camera.position.set(
          camTargetPos.x + (Math.random() - 0.5) * shakeMag,
          camTargetPos.y + (Math.random() - 0.5) * shakeMag,
          camTargetPos.z + (Math.random() - 0.5) * shakeMag,
        );
        camera.lookAt(camLookAtPos);

        // Throttled HUD sync (~10Hz)
        const nowMs = performance.now();
        if (nowMs - sim.lastHudPush > 95) {
          sim.lastHudPush = nowMs;
          const nearPortal = Math.hypot(sim.px - 0, sim.pz - -16) < 6.0;
          onHudSyncRef.current({
            hp: Math.round(sim.hp),
            maxHp: sim.maxHp,
            stamina: Math.round(sim.stamina),
            maxStamina: sim.maxStamina,
            shards: sim.shards,
            targetShards: TARGET_SHARDS,
            enemiesDefeated: sim.enemiesDefeated,
            elapsedSec: Math.round(sim.elapsedSec),
            nearPortal,
            dashReady: sim.dashCooldown <= 0,
            isBlocking: sim.isBlocking,
            combo: sim.combo,
            actionBadge: sim.actionBadge,
            outcome: sim.outcome,
          });
        }
      }

      // Update pooled particles in-place
      for (let i = 0; i < PARTICLE_CAP; i++) {
        const p = particles[i];
        if (p.life > 0) {
          p.life -= dt;
          p.vy -= 12 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const s = Math.max(0.01, (p.life / p.maxLife) * p.size);
          _v3.set(p.x, p.y, p.z);
          _quat.identity();
          _scaleVec.setScalar(s);
          _mat4.compose(_v3, _quat, _scaleVec);
        } else {
          _v3.set(0, -100, 0);
          _quat.identity();
          _scaleVec.setScalar(0.001);
          _mat4.compose(_v3, _quat, _scaleVec);
        }
        particleInst.setMatrixAt(i, _mat4);
      }
      particleInst.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      resizeObserver.disconnect();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
      walkwayMap.dispose();
      walkwayBump.dispose();
      stoneTex.map.dispose();
      stoneTex.bumpMap.dispose();
      grassTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [inputBridgeRef]);

  return (
    <div
      ref={mountRef}
      data-testid="rpg-canvas-mount"
      className="fixed inset-0 z-0 h-full w-full select-none"
    />
  );
}
