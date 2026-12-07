import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { rpgAudio } from './audio';
import {
  buildEnemyModel,
  buildHeroModel,
  buildPortalObelisk,
  type EnemyArchetype,
  type EnemyModelRig,
  type HeroModelRig,
} from './models';
import {
  clampDt,
  computeComboDamage,
  evaluateIncomingHit,
  getBiomeConfig,
  getHeroClassConfig,
  pickAnimationClipName,
  type BiomeId,
  type HeroAnimState,
  type HeroClass,
} from './rules';
import {
  createGrassTerrainTexture,
  createRadialShadowTexture,
  createStoneFlagstoneTextures,
} from './textures';
import type { MmoWebSocketClient } from '../lib/mmoClient';
import { loadCustomGlb } from '../lib/modelStorage';
import { triggerTelegramHaptic, triggerTelegramNotification } from '../lib/telegram';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface EnemyHudBar {
  id: number;
  label: string;
  hp: number;
  maxHp: number;
  xPct: number;
  yPct: number;
}

export interface FloatingCombatText {
  id: number;
  text: string;
  kind: 'damage' | 'crit' | 'parry' | 'heal' | 'shard';
  xPct: number;
  yPct: number;
  alpha: number;
}

export interface RemotePlayerHudLabel {
  id: string;
  name: string;
  level: number;
  heroClass: HeroClass;
  xPct: number;
  yPct: number;
}

export interface RadarSnapshot {
  px: number;
  pz: number;
  facing: number;
  enemies: Array<{ x: number; z: number; archetype: EnemyArchetype }>;
  shards: Array<{ x: number; z: number }>;
  peers: Array<{ x: number; z: number }>;
}

export interface HudSnapshot {
  heroClass: HeroClass;
  biome: BiomeId;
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
  attackCdRatio: number;
  dashCdRatio: number;
  skillCdRatio: number;
  isBlocking: boolean;
  combo: number;
  actionBadge: 'none' | 'parry' | 'block' | 'nova' | 'heal';
  outcome: 'none' | 'victory' | 'defeat';
  enemyBars: EnemyHudBar[];
  floatingTexts: FloatingCombatText[];
  remoteLabels: RemotePlayerHudLabel[];
  radar: RadarSnapshot;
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
  heroName: string;
  heroLevel: number;
  biome: BiomeId;
  runNonce: number;
  customModelsVersion?: number;
  inputBridgeRef: React.MutableRefObject<InputBridge>;
  mmoClientRef?: React.MutableRefObject<MmoWebSocketClient | null>;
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
  rig: EnemyModelRig;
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
  gaitPhase: number;
  state: 'patrol' | 'chase' | 'windup' | 'attack' | 'recover' | 'stunned' | 'ko';
  stateTimer: number;
  flashTimer: number;
  koTimer: number;
  hitThisSwing: boolean;
  homeX: number;
  homeZ: number;
  chargeDirX: number;
  chargeDirZ: number;
  isBoss?: boolean;
  customLabel?: string;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<HeroAnimState, THREE.AnimationAction>>;
  activeAnim?: HeroAnimState | null;
  glbMaterials?: THREE.MeshStandardMaterial[];
}

interface RemoteHeroEntity {
  id: string;
  heroClass: HeroClass;
  rig: HeroModelRig;
  x: number;
  z: number;
  facing: number;
  gaitPhase: number;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<HeroAnimState, THREE.AnimationAction>>;
  activeAnim?: HeroAnimState | null;
  glbLoading?: boolean;
}

interface HeroProjectile {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  damage: number;
  colorHex: number;
  active: boolean;
}

interface WorldFloatingText {
  id: number;
  text: string;
  kind: FloatingCombatText['kind'];
  wx: number;
  wy: number;
  wz: number;
  life: number;
  maxLife: number;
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
  heroName,
  heroLevel,
  biome,
  runNonce,
  customModelsVersion = 0,
  inputBridgeRef,
  mmoClientRef,
  onHudSync,
  onRunEnd,
  onOpenPortal,
  onTogglePause,
}: RpgWorldCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const heroClassRef = useRef<HeroClass>(heroClass);
  const heroNameRef = useRef<string>(heroName);
  const heroLevelRef = useRef<number>(heroLevel);
  const biomeRef = useRef<BiomeId>(biome);
  const onHudSyncRef = useRef(onHudSync);
  const onRunEndRef = useRef(onRunEnd);
  const onOpenPortalRef = useRef(onOpenPortal);
  const onTogglePauseRef = useRef(onTogglePause);
  const resetSignalRef = useRef(runNonce);
  const rebuildHeroRef = useRef<((cls: HeroClass) => void) | null>(null);
  const reloadCustomModelsRef = useRef<(() => void) | null>(null);
  const applyBiomeRef = useRef<((nextBiome: BiomeId) => void) | null>(null);

  phaseRef.current = phase;
  heroClassRef.current = heroClass;
  heroNameRef.current = heroName;
  heroLevelRef.current = heroLevel;
  biomeRef.current = biome;
  onHudSyncRef.current = onHudSync;
  onRunEndRef.current = onRunEnd;
  onOpenPortalRef.current = onOpenPortal;
  onTogglePauseRef.current = onTogglePause;

  useEffect(() => {
    if (applyBiomeRef.current) {
      applyBiomeRef.current(biome);
    }
  }, [biome]);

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
    keyLight.shadow.bias = -0.0015;
    keyLight.shadow.normalBias = 0.04;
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
        const idx = particleCursor;
        const p = particles[idx];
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
        particleInst.setColorAt(idx, _color);
      }
      if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
    };
    scene.add(particleInst);

    // Hero character setup + custom GLB & AnimationMixer bridge
    let heroModel = buildHeroModel(heroClassRef.current, shadowTex);
    heroModel.group.position.set(0, 0, 10);
    scene.add(heroModel.group);

    const gltfLoader = new GLTFLoader();
    const glbAssetCache = new Map<string, Promise<GLTF | null>>();
    const loadBuiltInGlb = (url: string): Promise<GLTF | null> => {
      const existing = glbAssetCache.get(url);
      if (existing) return existing;
      const pending = gltfLoader.loadAsync(url).catch(() => null);
      glbAssetCache.set(url, pending);
      return pending;
    };

    const KAYKIT_HIDDEN_MESHES: Partial<Record<HeroClass, Set<string>>> = {
      warden: new Set([
        '2H_Sword',
        '1H_Sword_Offhand',
        'Rectangle_Shield',
        'Round_Shield',
        'Spike_Shield',
      ]),
      arcanist: new Set(['1H_Wand', 'Spellbook', 'Spellbook_open']),
      ranger: new Set(['Knife_Offhand', '1H_Crossbow', 'Knife', 'Throwable']),
    };

    const prepareGlbInstance = (
      root: THREE.Object3D,
      targetHeight: number,
      heroKind?: HeroClass,
    ) => {
      const hiddenSet = heroKind ? KAYKIT_HIDDEN_MESHES[heroKind] : undefined;
      root.traverse((obj) => {
        if (hiddenSet && hiddenSet.has(obj.name)) {
          obj.visible = false;
        }
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const height = Math.max(0.01, size.y);
      const scale = targetHeight / height;
      root.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(root);
      const center = scaledBox.getCenter(new THREE.Vector3());
      root.position.set(-center.x, -scaledBox.min.y, -center.z);
      root.rotation.y = Math.PI;
    };

    const buildGlbActions = (
      root: THREE.Object3D,
      animations: THREE.AnimationClip[],
      combatMode?: 'melee' | 'magic' | 'bow',
    ) => {
      const mixer = new THREE.AnimationMixer(root);
      const clipNames = animations.map((c) => c.name);
      const actions: Partial<Record<HeroAnimState, THREE.AnimationAction>> = {};
      (['idle', 'run', 'attack', 'block'] as HeroAnimState[]).forEach((st) => {
        const matchName = pickAnimationClipName(clipNames, st, combatMode);
        const clip = matchName ? animations.find((c) => c.name === matchName) : undefined;
        if (clip) {
          const action = mixer.clipAction(clip);
          if (st === 'attack') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          actions[st] = action;
        }
      });
      return { mixer, actions };
    };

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

    const switchHeroAnim = (next: HeroAnimState, forceRestart = false) => {
      if (!heroMixer) return;
      if (!forceRestart && activeHeroAnim === next) return;
      const nextAction = heroActions[next] ?? heroActions.idle;
      if (!nextAction) return;
      const prevAction = activeHeroAnim ? (heroActions[activeHeroAnim] ?? heroActions.idle) : null;
      if (prevAction && prevAction !== nextAction) {
        prevAction.fadeOut(0.14);
      }
      nextAction.reset().fadeIn(0.12).play();
      activeHeroAnim = next;
    };

    const mountHeroGlb = (
      root: THREE.Object3D,
      animations: THREE.AnimationClip[],
      heroKind?: HeroClass,
    ) => {
      prepareGlbInstance(root, 1.95, heroKind);
      clearGroupChildren(heroModel.customBodySlot);
      heroModel.customBodySlot.add(root);
      heroModel.proceduralBody.visible = false;
      heroModel.defaultWeaponGroup.visible = false;

      if (animations && animations.length > 0) {
        const combatMode = getHeroClassConfig(heroClassRef.current).combatMode;
        const built = buildGlbActions(root, animations, combatMode);
        heroMixer = built.mixer;
        heroActions = built.actions;
        activeHeroAnim = null;
        switchHeroAnim('idle');
      }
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
        if (disposed || seq !== modelLoadSeq) return;
        if (rec) {
          gltfLoader.parse(
            rec.buffer.slice(0),
            '',
            (gltf) => {
              if (disposed || seq !== modelLoadSeq) return;
              mountHeroGlb(gltf.scene, gltf.animations || []);
            },
            () => {
              // Fall back to built-in CC0 GLB if custom GLB fails
            },
          );
          return;
        }

        const cls = heroClassRef.current;
        void loadBuiltInGlb(`/models/${cls}.glb`).then((gltf) => {
          if (disposed || seq !== modelLoadSeq || !gltf) return;
          const clone = SkeletonUtils.clone(gltf.scene);
          mountHeroGlb(clone, gltf.animations || [], cls);
        });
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
      const nextCfg = getHeroClassConfig(nextClass);
      sim.maxHp = nextCfg.maxHp;
      sim.hp = Math.min(sim.hp, nextCfg.maxHp);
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

    // Hero Ranged Projectiles pool (Arcanist orbs & Ranger arrows)
    const heroProjGeo = new THREE.OctahedronGeometry(0.22, 1);
    const heroProjectiles: HeroProjectile[] = Array.from({ length: 10 }, () => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      });
      const mesh = new THREE.Mesh(heroProjGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      return {
        mesh,
        mat,
        x: 0,
        y: 1.2,
        z: 0,
        vx: 0,
        vz: 0,
        life: 0,
        damage: 20,
        colorHex: 0x38bdf8,
        active: false,
      };
    });

    // Pooled Floating Combat Text (14 slots)
    const FLOATING_CAP = 14;
    let floatingIdSeq = 1;
    const floatingPool: WorldFloatingText[] = Array.from({ length: FLOATING_CAP }, () => ({
      id: 0,
      text: '',
      kind: 'damage',
      wx: 0,
      wy: 0,
      wz: 0,
      life: 0,
      maxLife: 0.85,
    }));
    let floatingCursor = 0;
    const spawnFloatingText = (
      wx: number,
      wy: number,
      wz: number,
      text: string,
      kind: FloatingCombatText['kind'],
    ) => {
      const slot = floatingPool[floatingCursor];
      floatingCursor = (floatingCursor + 1) % FLOATING_CAP;
      slot.id = floatingIdSeq++;
      slot.text = text;
      slot.kind = kind;
      slot.wx = wx + (Math.random() - 0.5) * 0.45;
      slot.wy = wy;
      slot.wz = wz;
      slot.maxLife = kind === 'parry' || kind === 'crit' ? 1.05 : 0.82;
      slot.life = slot.maxLife;
    };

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
      const entity: EnemyEntity = {
        id: idx,
        archetype: spec.archetype,
        group: built.group,
        rig: built,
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
        gaitPhase: idx * 1.1,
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

      const glbUrl =
        spec.archetype === 'wisp' ? '/models/skeleton_mage.glb' : '/models/skeleton_warrior.glb';
      void loadBuiltInGlb(glbUrl).then((gltf) => {
        if (disposed || !gltf) return;
        const clone = SkeletonUtils.clone(gltf.scene);
        prepareGlbInstance(clone, spec.archetype === 'bastion' ? 2.15 : 1.85);
        const clonedMats: THREE.MeshStandardMaterial[] = [];
        clone.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.material) {
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map((m) => {
                const cm = m.clone();
                if (cm instanceof THREE.MeshStandardMaterial) clonedMats.push(cm);
                return cm;
              });
            } else {
              const cm = mesh.material.clone();
              mesh.material = cm;
              if (cm instanceof THREE.MeshStandardMaterial) clonedMats.push(cm);
            }
          }
        });
        built.bodyPivot.visible = false;
        built.leftLegPivot.visible = false;
        built.rightLegPivot.visible = false;
        built.group.add(clone);
        entity.glbMaterials = clonedMats;
        if (gltf.animations && gltf.animations.length > 0) {
          const animData = buildGlbActions(
            clone,
            gltf.animations,
            spec.archetype === 'wisp' ? 'magic' : 'melee',
          );
          entity.mixer = animData.mixer;
          entity.actions = animData.actions;
          entity.activeAnim = null;
          const idleAct = animData.actions.idle;
          if (idleAct) {
            idleAct.play();
            entity.activeAnim = 'idle';
          }
        }
      });

      return entity;
    });

    // Simulation state
    const initCfg = getHeroClassConfig(heroClassRef.current);
    const sim = {
      px: 0,
      pz: 10,
      pvx: 0,
      pvz: 0,
      facing: 0, // 0 faces -Z (toward Portal Obelisk!)
      hp: initCfg.maxHp,
      maxHp: initCfg.maxHp,
      stamina: 100,
      maxStamina: 100,
      shards: 0,
      enemiesDefeated: 0,
      elapsedSec: 0,
      combo: 0,
      comboTimer: 0,
      attackTimer: 0,
      attackCooldown: 0,
      attackShotFired: false,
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
      lastMmoPush: 0,
    };

    const remoteEntities = new Map<string, RemoteHeroEntity>();

    const applyBiomeTheme = (nextBiome: BiomeId) => {
      const cfg = getBiomeConfig(nextBiome);
      skyColor.setHex(cfg.skyHex);
      scene.background = skyColor;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(cfg.fogHex);
      }
      hemiLight.color.setHex(cfg.hemiSkyHex);
      hemiLight.groundColor.setHex(cfg.hemiGroundHex);
      keyLight.color.setHex(cfg.keyLightHex);
      rimLight.color.setHex(cfg.rimLightHex);
      portalPointLight.color.setHex(cfg.portalHex);
      terrainMat.color.setHex(cfg.terrainTintHex);
      courtyardMat.color.setHex(cfg.courtyardTintHex);
      (portalCueRing.material as THREE.MeshBasicMaterial).color.setHex(cfg.portalHex);
      (portal.core.material as THREE.MeshStandardMaterial).color.setHex(cfg.portalHex);
      (portal.core.material as THREE.MeshStandardMaterial).emissive.setHex(cfg.portalHex);

      // Tune enemies per biome (Forge turns enemy #5 into the Obsidian Titan Boss!)
      enemies.forEach((en, idx) => {
        const baseSpec = enemySpecs[idx];
        const isForgeBoss = nextBiome === 'forge' && idx === 5;
        const hpMult = nextBiome === 'caverns' ? 1.2 : nextBiome === 'forge' ? 1.35 : 1.0;
        const nextMaxHp = isForgeBoss ? 240 : Math.round(baseSpec.hp * hpMult);
        en.isBoss = isForgeBoss;
        en.customLabel = isForgeBoss ? cfg.bossName : undefined;
        en.maxHp = nextMaxHp;
        en.hp = nextMaxHp;
        en.x = baseSpec.x;
        en.z = baseSpec.z;
        en.vx = 0;
        en.vz = 0;
        en.state = 'patrol';
        en.stateTimer = 0;
        en.koTimer = 0;
        en.group.visible = true;
        en.group.rotation.set(0, 0, 0);
        en.group.scale.setScalar(isForgeBoss ? 1.65 : 1.0);
        en.group.position.set(baseSpec.x, groundHeightAt(baseSpec.x, baseSpec.z), baseSpec.z);
        en.bodyMat.color.setHex(
          nextBiome === 'forge'
            ? isForgeBoss
              ? 0x1c1917
              : 0x3b1f1c
            : nextBiome === 'caverns'
              ? 0x1e293b
              : en.archetype === 'construct'
                ? 0x262b38
                : en.archetype === 'wisp'
                  ? 0x3b1f4f
                  : 0x4b3d2d,
        );
      });
    };

    applyBiomeRef.current = applyBiomeTheme;
    applyBiomeTheme(biomeRef.current);

    const resetWorldState = () => {
      const cfg = getHeroClassConfig(heroClassRef.current);
      sim.px = 0;
      sim.pz = 10;
      sim.pvx = 0;
      sim.pvz = 0;
      sim.facing = 0;
      sim.hp = cfg.maxHp;
      sim.maxHp = cfg.maxHp;
      sim.stamina = 100;
      sim.maxStamina = 100;
      sim.shards = 0;
      sim.enemiesDefeated = 0;
      sim.elapsedSec = 0;
      sim.combo = 0;
      sim.comboTimer = 0;
      sim.attackTimer = 0;
      sim.attackCooldown = 0;
      sim.attackShotFired = false;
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

      heroProjectiles.forEach((pr) => {
        pr.active = false;
        pr.mesh.visible = false;
      });

      floatingPool.forEach((ft) => {
        ft.life = 0;
      });

      enemies.forEach((en, idx) => {
        const spec = enemySpecs[idx];
        en.hp = spec.hp;
        en.x = spec.x;
        en.z = spec.z;
        en.vx = 0;
        en.vz = 0;
        en.gaitPhase = idx * 1.1;
        en.state = 'patrol';
        en.stateTimer = 0;
        en.flashTimer = 0;
        en.koTimer = 0;
        en.hitThisSwing = false;
        en.group.visible = true;
        en.group.position.set(spec.x, groundHeightAt(spec.x, spec.z), spec.z);
        en.group.rotation.set(0, 0, 0);
        en.group.scale.set(1, 1, 1);
        en.rig.leftLegPivot.rotation.set(0, 0, 0);
        en.rig.rightLegPivot.rotation.set(0, 0, 0);
        en.rig.leftArmPivot.rotation.set(0, 0, 0);
        en.rig.rightArmPivot.rotation.set(0, 0, 0);
        en.rig.bodyPivot.rotation.set(0, 0, 0);
        (en.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
      });
      applyBiomeTheme(biomeRef.current);

      onHudSyncRef.current({
        heroClass: heroClassRef.current,
        biome: biomeRef.current,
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
        attackCdRatio: 0,
        dashCdRatio: 0,
        skillCdRatio: 0,
        isBlocking: false,
        combo: 0,
        actionBadge: 'none',
        outcome: 'none',
        enemyBars: [],
        floatingTexts: [],
        remoteLabels: [],
        radar: {
          px: sim.px,
          pz: sim.pz,
          facing: sim.facing,
          enemies: enemySpecs.map((e) => ({ x: e.x, z: e.z, archetype: e.archetype })),
          shards: worldShardCoords.map(([x, z]) => ({ x, z })),
          peers: [],
        },
      });
    };

    const handleEnemyDefeated = (en: EnemyEntity) => {
      if (en.state === 'ko') return;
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
          orbSlot.mesh.position.set(
            orbSlot.x,
            groundHeightAt(orbSlot.x, orbSlot.z) + 0.9,
            orbSlot.z,
          );
          orbSlot.mesh.visible = true;
        }
      }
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
        if (e.code === 'KeyG') {
          const distPortal = Math.hypot(sim.px - 0, sim.pz - -16);
          if (distPortal < 6.0) {
            onOpenPortalRef.current();
          }
          return;
        }
        if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyJ') {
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
            spawnFloatingText(sim.px, groundHeightAt(sim.px, sim.pz) + 2.1, sim.pz, 'ПАРІРУВАННЯ!', 'parry');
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
              spawnFloatingText(attacker.x, groundHeightAt(attacker.x, attacker.z) + 1.9, attacker.z, '-18', 'parry');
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
          spawnFloatingText(sim.px, groundHeightAt(sim.px, sim.pz) + 2.0, sim.pz, `-${evalHit.damage}`, 'damage');
          if (sim.hp <= 0) {
            sim.outcome = 'defeat';
            sim.finishBeatTimer = 0.45;
          }
          return evalHit;
        };

        const applyDamageToEnemy = (
          en: EnemyEntity,
          dmg: number,
          kbX: number,
          kbZ: number,
          burstColor: number,
          isCrit: boolean,
        ) => {
          en.hp -= dmg;
          en.flashTimer = 0.08;
          en.vx += kbX;
          en.vz += kbZ;
          sim.combo += 1;
          sim.comboTimer = 3.2;
          rpgAudio.playHit(en.hp <= 0 || isCrit);
          spawnBurst(en.x, groundHeightAt(en.x, en.z) + 1.1, en.z, 12, burstColor, 6.0, 1.05);
          spawnFloatingText(
            en.x,
            groundHeightAt(en.x, en.z) + 2.0,
            en.z,
            isCrit ? `КРИТ -${dmg}!` : `-${dmg}`,
            isCrit ? 'crit' : 'damage',
          );
          if (en.hp <= 0) {
            handleEnemyDefeated(en);
          }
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
                en.state = 'stunned';
                en.stateTimer = 0.75;
                const push = nd > 0.05 ? 12 / nd : 1;
                applyDamageToEnemy(en, 32, ndx * push, ndz * push, 0x38bdf8, true);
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
          const activeClassCfg = getHeroClassConfig(heroClassRef.current);
          if (attackBufferTimer > 0 && sim.attackCooldown <= 0 && sim.attackTimer <= 0) {
            attackBufferTimer = 0;
            sim.attackTimer = 0.34;
            sim.attackCooldown = activeClassCfg.attackCooldown;
            sim.attackShotFired = false;
            sim.scaleY = 1.12;
            sim.scaleXZ = 0.9;
            enemies.forEach((en) => {
              en.hitThisSwing = false;
            });
            switchHeroAnim('attack', true);
            rpgAudio.playAttack();
            triggerTelegramHaptic('medium');
          }

          // Velocity integration (slightly slower while holding block)
          if (sim.dashTimer > 0) {
            sim.dashTimer = Math.max(0, sim.dashTimer - dt);
          } else {
            const baseSpeed = activeClassCfg.moveSpeed;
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

          // Procedural articulated hero limb animations (when no custom rigged GLB is active)
          const limbDamp = 1 - Math.exp(-16 * dt);
          if (!heroMixer) {
            const isMoving = speedNow > 0.5;
            const swingSin = isMoving ? Math.sin(sim.gaitPhase) : 0;
            const idleBreath = Math.sin(elapsed * 2.4) * 0.04;

            const targetLegL = sim.dashTimer > 0 ? 0.55 : swingSin * 0.68;
            const targetLegR = sim.dashTimer > 0 ? -0.45 : -swingSin * 0.68;
            heroModel.leftLegPivot.rotation.x = THREE.MathUtils.lerp(heroModel.leftLegPivot.rotation.x, targetLegL, limbDamp);
            heroModel.rightLegPivot.rotation.x = THREE.MathUtils.lerp(heroModel.rightLegPivot.rotation.x, targetLegR, limbDamp);

            const targetBodyLean = sim.dashTimer > 0 ? -0.35 : isMoving ? -0.1 : idleBreath * 0.5;
            heroModel.bodyPivot.rotation.x = THREE.MathUtils.lerp(heroModel.bodyPivot.rotation.x, targetBodyLean, limbDamp);
            heroModel.capePivot.rotation.x = THREE.MathUtils.lerp(
              heroModel.capePivot.rotation.x,
              sim.dashTimer > 0 ? 0.85 : isMoving ? 0.42 + Math.sin(elapsed * 9) * 0.08 : 0.14 + idleBreath,
              limbDamp,
            );

            if (sim.isBlocking) {
              heroModel.leftArmPivot.rotation.x = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.x, -1.15, limbDamp);
              heroModel.leftArmPivot.rotation.y = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.y, 0.42, limbDamp);
            } else if (activeClassCfg.combatMode === 'bow' && sim.attackTimer > 0) {
              heroModel.leftArmPivot.rotation.x = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.x, -1.35, limbDamp);
              heroModel.leftArmPivot.rotation.y = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.y, 0.1, limbDamp);
            } else {
              heroModel.leftArmPivot.rotation.x = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.x, -swingSin * 0.55 + idleBreath, limbDamp);
              heroModel.leftArmPivot.rotation.y = THREE.MathUtils.lerp(heroModel.leftArmPivot.rotation.y, 0, limbDamp);
            }
          }

          // Weapon swing / ranged cast animation & active hit window
          if (sim.attackTimer > 0) {
            sim.attackTimer = Math.max(0, sim.attackTimer - dt);
            const progress = 1 - sim.attackTimer / 0.34;
            if (activeClassCfg.combatMode === 'melee') {
              if (progress < 0.24) {
                heroModel.rightArmPivot.rotation.x = -0.95 * (progress / 0.24);
                heroModel.weaponPivot.rotation.y = -0.8 * (progress / 0.24);
              } else if (progress < 0.72) {
                const p = (progress - 0.24) / 0.48;
                heroModel.rightArmPivot.rotation.x = THREE.MathUtils.lerp(-0.95, 0.35, p);
                heroModel.weaponPivot.rotation.y = -0.8 + p * 2.4;
                heroModel.weaponPivot.rotation.x = Math.sin(p * Math.PI) * 0.45;

                // Check enemy hits in forward arc
                const fx = -Math.sin(sim.facing);
                const fz = -Math.cos(sim.facing);
                for (const en of enemies) {
                  if (en.state === 'ko' || en.hitThisSwing) continue;
                  const edx = en.x - sim.px;
                  const edz = en.z - sim.pz;
                  const ed = Math.hypot(edx, edz);
                  if (ed < activeClassCfg.attackReach) {
                    const dot = ed > 0.01 ? (edx / ed) * fx + (edz / ed) * fz : 1;
                    if (dot > 0.15 || ed < 1.6) {
                      en.hitThisSwing = true;
                      const dmg = computeComboDamage(activeClassCfg.baseDamage, sim.combo);
                      const isCrit = sim.combo >= 3;
                      const kb = ed > 0.01 ? 8.5 / ed : 0;
                      sim.hitstopTimer = 0.045;
                      sim.trauma = Math.min(1, sim.trauma + 0.35);
                      triggerTelegramHaptic('heavy');
                      applyDamageToEnemy(en, dmg, edx * kb, edz * kb, 0xfbbf24, isCrit);
                    }
                  }
                }
              } else {
                const p = (progress - 0.72) / 0.28;
                heroModel.rightArmPivot.rotation.x = THREE.MathUtils.lerp(0.35, 0, p);
                heroModel.weaponPivot.rotation.y = THREE.MathUtils.lerp(1.6, 0, p);
                heroModel.weaponPivot.rotation.x = 0;
              }
            } else {
              // Ranged / Magic attack animation (Arcanist staff thrust / Ranger bow release)
              if (progress < 0.32) {
                heroModel.rightArmPivot.rotation.x = -1.25 * (progress / 0.32);
              } else {
                heroModel.rightArmPivot.rotation.x = THREE.MathUtils.lerp(-1.25, -0.35, (progress - 0.32) / 0.68);
                if (!sim.attackShotFired) {
                  sim.attackShotFired = true;
                  const slot = heroProjectiles.find((p) => !p.active);
                  if (slot) {
                    // Slight soft aim-assist toward enemy in front cone
                    let dirX = -Math.sin(sim.facing);
                    let dirZ = -Math.cos(sim.facing);
                    let bestDist = activeClassCfg.attackReach;
                    for (const en of enemies) {
                      if (en.state === 'ko') continue;
                      const edx = en.x - sim.px;
                      const edz = en.z - sim.pz;
                      const ed = Math.hypot(edx, edz);
                      if (ed > 0.1 && ed < bestDist) {
                        const dot = (edx / ed) * dirX + (edz / ed) * dirZ;
                        if (dot > 0.45) {
                          bestDist = ed;
                          dirX = edx / ed;
                          dirZ = edz / ed;
                        }
                      }
                    }
                    const isBow = activeClassCfg.combatMode === 'bow';
                    slot.active = true;
                    slot.colorHex = activeClassCfg.projectileColor;
                    slot.mat.color.setHex(slot.colorHex);
                    slot.mat.emissive.setHex(slot.colorHex);
                    slot.x = sim.px + dirX * 0.7;
                    slot.y = py + 1.25;
                    slot.z = sim.pz + dirZ * 0.7;
                    slot.vx = dirX * activeClassCfg.projectileSpeed;
                    slot.vz = dirZ * activeClassCfg.projectileSpeed;
                    slot.life = activeClassCfg.attackReach / activeClassCfg.projectileSpeed + 0.12;
                    slot.damage = computeComboDamage(activeClassCfg.baseDamage, sim.combo);
                    slot.mesh.position.set(slot.x, slot.y, slot.z);
                    slot.mesh.rotation.y = Math.atan2(-dirX, -dirZ);
                    slot.mesh.scale.set(isBow ? 0.38 : 1.05, isBow ? 0.38 : 1.05, isBow ? 2.1 : 1.05);
                    slot.mesh.visible = true;
                    spawnBurst(slot.x, slot.y, slot.z, 5, slot.colorHex, 3.5, 0.7);
                  }
                }
              }
            }
          } else {
            const swingSin = speedNow > 0.5 && !heroMixer ? Math.sin(sim.gaitPhase) : 0;
            heroModel.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
              heroModel.rightArmPivot.rotation.x,
              swingSin * 0.5,
              limbDamp,
            );
            heroModel.weaponPivot.rotation.y = THREE.MathUtils.lerp(heroModel.weaponPivot.rotation.y, 0, limbDamp);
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
                spawnFloatingText(sh.x, groundHeightAt(sh.x, sh.z) + 1.8, sh.z, '+1 Уламок', 'shard');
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
              spawnFloatingText(orb.x, groundHeightAt(orb.x, orb.z) + 1.7, orb.z, '+24 HP', 'heal');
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

            // Flash feedback (procedural + cloned GLB materials)
            if (en.flashTimer > 0) {
              en.flashTimer = Math.max(0, en.flashTimer - dt);
              en.bodyMat.emissive.setHex(0xffffff);
              en.bodyMat.emissiveIntensity = 0.9;
              if (en.glbMaterials) {
                for (const m of en.glbMaterials) {
                  m.emissive.setHex(0xffffff);
                  m.emissiveIntensity = 0.75;
                }
              }
            } else {
              en.bodyMat.emissive.setHex(0x000000);
              en.bodyMat.emissiveIntensity = 0;
              if (en.glbMaterials) {
                for (const m of en.glbMaterials) {
                  m.emissive.setHex(en.state === 'stunned' ? 0xfbbf24 : 0x000000);
                  m.emissiveIntensity = en.state === 'stunned' ? 0.35 : 0;
                }
              }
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
              const pdx = tx - en.x;
              const pdz = tz - en.z;
              en.x += pdx * dt * 1.2;
              en.z += pdz * dt * 1.2;
              if (Math.hypot(pdx, pdz) > 0.05) {
                en.facing = Math.atan2(-pdx, -pdz);
              }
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
            // Keep enemies out of pillars and the Portal Obelisk
            for (const obs of obstacleCircles) {
              const odx = en.x - obs.x;
              const odz = en.z - obs.z;
              const od = Math.hypot(odx, odz);
              const minObsDist = obs.r + (en.archetype === 'bastion' ? 0.85 : 0.6);
              if (od > 0.001 && od < minObsDist) {
                en.x = obs.x + (odx / od) * minObsDist;
                en.z = obs.z + (odz / od) * minObsDist;
              }
            }
            // Soft separation so enemies do not stack on top of each other
            for (const other of enemies) {
              if (other.id <= en.id || other.state === 'ko') continue;
              const sdx = en.x - other.x;
              const sdz = en.z - other.z;
              const sd = Math.hypot(sdx, sdz);
              if (sd > 0.001 && sd < 1.55) {
                const push = (1.55 - sd) * 0.5;
                en.x += (sdx / sd) * push;
                en.z += (sdz / sd) * push;
                other.x -= (sdx / sd) * push;
                other.z -= (sdz / sd) * push;
              }
            }
            en.vx *= Math.exp(-4 * dt);
            en.vz *= Math.exp(-4 * dt);

            const ey = groundHeightAt(en.x, en.z);
            const hover = en.archetype === 'wisp' ? Math.sin(elapsed * 3.5 + en.id) * 0.2 : 0;
            en.group.position.set(en.x, ey + hover, en.z);
            en.group.rotation.y = en.facing;

            // Articulated enemy limb + GLB skeletal animation
            const eSpeed = Math.hypot(en.vx, en.vz);
            if (en.mixer && en.actions) {
              const desiredEnemyAnim: HeroAnimState =
                en.state === 'attack'
                  ? 'attack'
                  : en.state === 'windup'
                    ? 'block'
                    : eSpeed > 0.35 || en.state === 'patrol'
                      ? 'run'
                      : 'idle';
              if (en.activeAnim !== desiredEnemyAnim) {
                const nextAct = en.actions[desiredEnemyAnim] ?? en.actions.idle;
                const prevAct = en.activeAnim ? (en.actions[en.activeAnim] ?? en.actions.idle) : null;
                if (nextAct) {
                  if (prevAct && prevAct !== nextAct) prevAct.fadeOut(0.14);
                  nextAct.reset().fadeIn(0.12).play();
                  en.activeAnim = desiredEnemyAnim;
                }
              }
              en.mixer.update(dt);
            } else {
              if (eSpeed > 0.35 || en.state === 'patrol') {
                en.gaitPhase += Math.max(2.2, eSpeed) * dt * 1.6;
              }
              const eSin = Math.sin(en.gaitPhase);
              const eDamp = 1 - Math.exp(-14 * dt);
              const isWinding = en.state === 'windup';
              const isAttacking = en.state === 'attack';
              en.rig.leftLegPivot.rotation.x = THREE.MathUtils.lerp(
                en.rig.leftLegPivot.rotation.x,
                eSpeed > 0.4 ? eSin * 0.55 : 0,
                eDamp,
              );
              en.rig.rightLegPivot.rotation.x = THREE.MathUtils.lerp(
                en.rig.rightLegPivot.rotation.x,
                eSpeed > 0.4 ? -eSin * 0.55 : 0,
                eDamp,
              );
              en.rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
                en.rig.rightArmPivot.rotation.x,
                isWinding ? -1.4 : isAttacking ? 0.75 : -eSin * 0.4,
                eDamp,
              );
              en.rig.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
                en.rig.leftArmPivot.rotation.x,
                isWinding ? -0.9 : isAttacking ? 0.45 : eSin * 0.4,
                eDamp,
              );
            }
          }

          // Update hero ranged projectiles (Arcanist orbs & Ranger arrows)
          for (const pr of heroProjectiles) {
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
            for (const en of enemies) {
              if (en.state === 'ko') continue;
              if (Math.hypot(pr.x - en.x, pr.z - en.z) < 1.25) {
                pr.active = false;
                pr.mesh.visible = false;
                const pd = Math.max(0.1, Math.hypot(pr.vx, pr.vz));
                const isCrit = sim.combo >= 3;
                applyDamageToEnemy(
                  en,
                  pr.damage,
                  (pr.vx / pd) * 5.2,
                  (pr.vz / pd) * 5.2,
                  pr.colorHex,
                  isCrit,
                );
                break;
              }
            }
          }

          // Tick floating combat texts upward
          for (const ft of floatingPool) {
            if (ft.life > 0) {
              ft.life = Math.max(0, ft.life - dt);
              ft.wy += 1.35 * dt;
            }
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
                  en.state = 'stunned';
                  en.stateTimer = 0.8;
                  applyDamageToEnemy(en, 28, 0, 0, 0x38bdf8, true);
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

        // Synchronize & animate remote MMO players in the same biome
        const mmoClient = mmoClientRef?.current;
        const activePeers = mmoClient?.peers;
        const remoteLabels: RemotePlayerHudLabel[] = [];
        const radarPeers: Array<{ x: number; z: number }> = [];

        if (activePeers) {
          for (const [peerId, entity] of remoteEntities.entries()) {
            const peer = activePeers.get(peerId);
            if (!peer || peer.biome !== biomeRef.current) {
              scene.remove(entity.rig.group);
              remoteEntities.delete(peerId);
            }
          }

          const peerLerp = 1 - Math.exp(-12 * dt);
          for (const peer of activePeers.values()) {
            if (peer.biome !== biomeRef.current) continue;
            let entity = remoteEntities.get(peer.id);
            if (!entity || entity.heroClass !== peer.heroClass) {
              if (entity) {
                entity.mixer?.stopAllAction();
                scene.remove(entity.rig.group);
              }
              const rig = buildHeroModel(peer.heroClass, shadowTex);
              rig.group.position.set(peer.x, groundHeightAt(peer.x, peer.z), peer.z);
              scene.add(rig.group);
              const nextEntity: RemoteHeroEntity = {
                id: peer.id,
                heroClass: peer.heroClass,
                rig,
                x: peer.x,
                z: peer.z,
                facing: peer.facing,
                gaitPhase: 0,
                glbLoading: true,
              };
              remoteEntities.set(peer.id, nextEntity);
              entity = nextEntity;

              const peerCls = peer.heroClass;
              void loadBuiltInGlb(`/models/${peerCls}.glb`).then((gltf) => {
                if (disposed || remoteEntities.get(peer.id) !== nextEntity || !gltf) return;
                const clone = SkeletonUtils.clone(gltf.scene);
                prepareGlbInstance(clone, 1.95, peerCls);
                nextEntity.rig.customBodySlot.add(clone);
                nextEntity.rig.proceduralBody.visible = false;
                nextEntity.rig.defaultWeaponGroup.visible = false;
                if (gltf.animations && gltf.animations.length > 0) {
                  const built = buildGlbActions(
                    clone,
                    gltf.animations,
                    getHeroClassConfig(peerCls).combatMode,
                  );
                  nextEntity.mixer = built.mixer;
                  nextEntity.actions = built.actions;
                  nextEntity.activeAnim = null;
                  const idleAct = built.actions.idle;
                  if (idleAct) {
                    idleAct.play();
                    nextEntity.activeAnim = 'idle';
                  }
                }
              });
            }
            const moveDist = Math.hypot(peer.x - entity.x, peer.z - entity.z);
            entity.x = THREE.MathUtils.lerp(entity.x, peer.x, peerLerp);
            entity.z = THREE.MathUtils.lerp(entity.z, peer.z, peerLerp);
            let angleDiff = peer.facing - entity.facing;
            while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
            while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
            entity.facing += angleDiff * peerLerp;

            const ry = groundHeightAt(entity.x, entity.z);
            entity.rig.group.position.set(entity.x, ry, entity.z);
            entity.rig.group.rotation.y = entity.facing;
            entity.rig.shieldMesh.visible = peer.anim === 'block';

            if (entity.mixer && entity.actions) {
              const desiredPeerAnim: HeroAnimState =
                peer.anim === 'attack' || peer.anim === 'block'
                  ? peer.anim
                  : peer.anim === 'run' || moveDist > 0.08
                    ? 'run'
                    : 'idle';
              if (entity.activeAnim !== desiredPeerAnim) {
                const nextAct = entity.actions[desiredPeerAnim] ?? entity.actions.idle;
                const prevAct = entity.activeAnim ? (entity.actions[entity.activeAnim] ?? entity.actions.idle) : null;
                if (nextAct) {
                  if (prevAct && prevAct !== nextAct) prevAct.fadeOut(0.14);
                  nextAct.reset().fadeIn(0.12).play();
                  entity.activeAnim = desiredPeerAnim;
                }
              }
              entity.mixer.update(dt);
            } else if (peer.anim === 'run' || moveDist > 0.08) {
              entity.gaitPhase += dt * 11;
              const s = Math.sin(entity.gaitPhase);
              entity.rig.leftLegPivot.rotation.x = s * 0.6;
              entity.rig.rightLegPivot.rotation.x = -s * 0.6;
              entity.rig.leftArmPivot.rotation.x = -s * 0.48;
              entity.rig.rightArmPivot.rotation.x = peer.anim === 'attack' ? -0.9 : s * 0.48;
              entity.rig.capePivot.rotation.x = 0.4;
            } else {
              entity.rig.leftLegPivot.rotation.x = THREE.MathUtils.lerp(entity.rig.leftLegPivot.rotation.x, 0, peerLerp);
              entity.rig.rightLegPivot.rotation.x = THREE.MathUtils.lerp(entity.rig.rightLegPivot.rotation.x, 0, peerLerp);
              entity.rig.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
                entity.rig.leftArmPivot.rotation.x,
                peer.anim === 'block' ? -1.1 : 0,
                peerLerp,
              );
              entity.rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
                entity.rig.rightArmPivot.rotation.x,
                peer.anim === 'attack' ? -0.9 : 0,
                peerLerp,
              );
              entity.rig.capePivot.rotation.x = 0.14;
            }
            radarPeers.push({ x: entity.x, z: entity.z });
          }
        }

        // Throttled HUD sync (~13Hz) + WebSocket MMO state publish
        const nowMs = performance.now();
        if (mmoClient && nowMs - sim.lastMmoPush > 70) {
          sim.lastMmoPush = nowMs;
          const speedNowMmo = Math.hypot(sim.pvx, sim.pvz);
          const localAnim: HeroAnimState =
            sim.attackTimer > 0
              ? 'attack'
              : sim.isBlocking
                ? 'block'
                : speedNowMmo > 0.5
                  ? 'run'
                  : 'idle';
          mmoClient.sendState({
            name: heroNameRef.current,
            heroClass: heroClassRef.current,
            biome: biomeRef.current,
            level: heroLevelRef.current,
            x: Number(sim.px.toFixed(2)),
            z: Number(sim.pz.toFixed(2)),
            facing: Number(sim.facing.toFixed(3)),
            anim: localAnim,
            hp: Math.round(sim.hp),
            maxHp: sim.maxHp,
          });
        }

        if (nowMs - sim.lastHudPush > 75) {
          sim.lastHudPush = nowMs;
          const nearPortal = Math.hypot(sim.px - 0, sim.pz - -16) < 6.0;
          const enemyBars: EnemyHudBar[] = [];
          const radarEnemies: Array<{ x: number; z: number; archetype: EnemyArchetype }> = [];
          for (const en of enemies) {
            if (en.state === 'ko') continue;
            radarEnemies.push({ x: en.x, z: en.z, archetype: en.archetype });
            const dHero = Math.hypot(en.x - sim.px, en.z - sim.pz);
            if (dHero <= 22 || en.hp < en.maxHp || en.isBoss) {
              const barY =
                groundHeightAt(en.x, en.z) +
                (en.isBoss ? 4.0 : en.archetype === 'bastion' ? 2.65 : 2.35);
              _v3.set(en.x, barY, en.z).project(camera);
              if (_v3.z >= -1 && _v3.z <= 1) {
                const xPct = (_v3.x * 0.5 + 0.5) * 100;
                const yPct = (-_v3.y * 0.5 + 0.5) * 100;
                if (xPct > 4 && xPct < 96 && yPct > 6 && yPct < 90) {
                  enemyBars.push({
                    id: en.id,
                    label:
                      en.customLabel ||
                      (en.archetype === 'bastion'
                        ? 'Бастіон'
                        : en.archetype === 'wisp'
                          ? 'Дух'
                          : 'Вартовий'),
                    hp: Math.max(0, Math.round(en.hp)),
                    maxHp: en.maxHp,
                    xPct,
                    yPct,
                  });
                }
              }
            }
          }

          if (activePeers) {
            for (const peer of activePeers.values()) {
              if (peer.biome !== biomeRef.current) continue;
              const entity = remoteEntities.get(peer.id);
              const rx = entity ? entity.x : peer.x;
              const rz = entity ? entity.z : peer.z;
              _v3.set(rx, groundHeightAt(rx, rz) + 2.35, rz).project(camera);
              if (_v3.z >= -1 && _v3.z <= 1) {
                const xPct = (_v3.x * 0.5 + 0.5) * 100;
                const yPct = (-_v3.y * 0.5 + 0.5) * 100;
                if (xPct > 4 && xPct < 96 && yPct > 6 && yPct < 90) {
                  remoteLabels.push({
                    id: peer.id,
                    name: peer.name,
                    level: peer.level,
                    heroClass: peer.heroClass,
                    xPct,
                    yPct,
                  });
                }
              }
            }
          }

          const floatingTexts: FloatingCombatText[] = [];
          for (const ft of floatingPool) {
            if (ft.life <= 0) continue;
            _v3.set(ft.wx, ft.wy, ft.wz).project(camera);
            if (_v3.z >= -1 && _v3.z <= 1) {
              const xPct = (_v3.x * 0.5 + 0.5) * 100;
              const yPct = (-_v3.y * 0.5 + 0.5) * 100;
              if (xPct > 3 && xPct < 97 && yPct > 4 && yPct < 94) {
                floatingTexts.push({
                  id: ft.id,
                  text: ft.text,
                  kind: ft.kind,
                  xPct,
                  yPct,
                  alpha: Math.min(1, (ft.life / ft.maxLife) * 1.4),
                });
              }
            }
          }

          const radarShards: Array<{ x: number; z: number }> = [];
          for (const sh of shardsList) {
            if (!sh.collected) radarShards.push({ x: sh.x, z: sh.z });
          }
          for (const sh of droppedShardPool) {
            if (!sh.collected) radarShards.push({ x: sh.x, z: sh.z });
          }

          onHudSyncRef.current({
            heroClass: heroClassRef.current,
            biome: biomeRef.current,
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
            attackCdRatio: Math.min(1, sim.attackCooldown / Math.max(0.01, getHeroClassConfig(heroClassRef.current).attackCooldown)),
            dashCdRatio: Math.min(1, sim.dashCooldown / 1.0),
            skillCdRatio: Math.min(1, sim.skillCooldown / 2.6),
            isBlocking: sim.isBlocking,
            combo: sim.combo,
            actionBadge: sim.actionBadge,
            outcome: sim.outcome,
            enemyBars,
            floatingTexts,
            remoteLabels,
            radar: {
              px: sim.px,
              pz: sim.pz,
              facing: sim.facing,
              enemies: radarEnemies,
              shards: radarShards,
              peers: radarPeers,
            },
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
