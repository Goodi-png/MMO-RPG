import * as THREE from 'three';
import type { HeroClass } from './rules';

export function buildHeroModel(
  heroClass: HeroClass,
  shadowTex: THREE.Texture,
): {
  group: THREE.Group;
  proceduralBody: THREE.Group;
  customBodySlot: THREE.Group;
  weaponPivot: THREE.Group;
  defaultWeaponGroup: THREE.Group;
  customWeaponSlot: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  shieldMesh: THREE.Mesh;
  shieldMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const proceduralBody = new THREE.Group();
  const customBodySlot = new THREE.Group();
  group.add(proceduralBody, customBodySlot);

  const accentHex =
    heroClass === 'warden' ? 0xf59e0b : heroClass === 'arcanist' ? 0x22d3ee : 0x34d399;
  const cloakHex =
    heroClass === 'warden' ? 0x7c2d12 : heroClass === 'arcanist' ? 0x1e3a5f : 0x1e462f;

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.82,
    roughness: 0.24,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: cloakHex,
    metalness: 0.08,
    roughness: 0.82,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3f2a1d,
    metalness: 0.1,
    roughness: 0.74,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.3,
  });

  // 1. Contact shadow disc (always visible under hero)
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 24),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  group.add(shadowMesh);

  // 2. Boots (left + right)
  const bootGeo = new THREE.BoxGeometry(0.22, 0.34, 0.34);
  const leftBoot = new THREE.Mesh(bootGeo, leatherMat);
  leftBoot.position.set(-0.18, 0.17, 0.02);
  leftBoot.castShadow = true;
  const rightBoot = new THREE.Mesh(bootGeo, leatherMat);
  rightBoot.position.set(0.18, 0.17, 0.02);
  rightBoot.castShadow = true;
  proceduralBody.add(leftBoot, rightBoot);

  // 3. Armored greaves / tunic skirt
  const lowerBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.36, 0.52, 8),
    clothMat,
  );
  lowerBody.position.y = 0.56;
  lowerBody.castShadow = true;
  proceduralBody.add(lowerBody);

  // 4. Sculpted cuirass (ExtrudeGeometry with bevel)
  const chestShape = new THREE.Shape();
  chestShape.moveTo(-0.34, 0);
  chestShape.lineTo(0.34, 0);
  chestShape.lineTo(0.4, 0.62);
  chestShape.lineTo(-0.4, 0.62);
  chestShape.closePath();
  const chestGeo = new THREE.ExtrudeGeometry(chestShape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  chestGeo.center();
  const torso = new THREE.Mesh(chestGeo, armorMat);
  torso.position.y = 1.1;
  torso.castShadow = true;
  proceduralBody.add(torso);

  // 5. Flowing cape
  const capeGeo = new THREE.BoxGeometry(0.62, 0.92, 0.08);
  const cape = new THREE.Mesh(capeGeo, clothMat);
  cape.position.set(0, 0.98, 0.25);
  cape.rotation.x = 0.16;
  cape.castShadow = true;
  proceduralBody.add(cape);

  // 6. Pauldrons
  const pauldronGeo = new THREE.SphereGeometry(0.2, 12, 10);
  const leftPauldron = new THREE.Mesh(pauldronGeo, armorMat);
  leftPauldron.position.set(-0.46, 1.32, 0);
  leftPauldron.scale.set(1.1, 0.8, 1.0);
  leftPauldron.castShadow = true;
  const rightPauldron = new THREE.Mesh(pauldronGeo, armorMat);
  rightPauldron.position.set(0.46, 1.32, 0);
  rightPauldron.scale.set(1.1, 0.8, 1.0);
  rightPauldron.castShadow = true;
  proceduralBody.add(leftPauldron, rightPauldron);

  // 7. Helmet + glowing visor
  const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.42, 8), armorMat);
  helm.position.y = 1.66;
  helm.castShadow = true;
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 6), clothMat);
  crest.position.set(0, 1.94, 0.02);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), visorMat);
  visor.position.set(0, 1.66, -0.22);
  proceduralBody.add(helm, crest, visor);

  // 8. Signature weapon pivot (forward is -Z)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.52, 1.08, -0.1);
  const defaultWeaponGroup = new THREE.Group();
  const customWeaponSlot = new THREE.Group();
  weaponPivot.add(defaultWeaponGroup, customWeaponSlot);

  if (heroClass === 'arcanist') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.5, 8), leatherMat);
    shaft.rotation.x = Math.PI / 3;
    shaft.position.set(0, 0.15, -0.35);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), visorMat);
    orb.position.set(0, 0.52, -0.95);
    defaultWeaponGroup.add(shaft, orb);
  } else if (heroClass === 'ranger') {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.45, -0.1),
      new THREE.Vector3(0, 0, -0.35),
      new THREE.Vector3(0, 0.45, -0.1),
    ]);
    const bow = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.035, 6, false), armorMat);
    const arrowTip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 6), visorMat);
    arrowTip.rotation.x = -Math.PI / 2;
    arrowTip.position.set(0, 0, -0.48);
    defaultWeaponGroup.add(bow, arrowTip);
  } else {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 8), leatherMat);
    hilt.rotation.x = Math.PI / 2.6;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.08), armorMat);
    guard.position.set(0, 0.05, -0.18);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 1.15), armorMat);
    blade.position.set(0, 0.18, -0.72);
    blade.rotation.x = -0.18;
    const runeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.9), visorMat);
    runeEdge.position.set(0, 0.18, -0.72);
    runeEdge.rotation.x = -0.18;
    defaultWeaponGroup.add(hilt, guard, blade, runeEdge);
  }
  group.add(weaponPivot);

  // 9. Energy Shield Barrier (visible during Block / Parry from all angles)
  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.5,
    transparent: true,
    opacity: 0.45,
    roughness: 0.2,
    metalness: 0.3,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shieldMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.02, 0.92, 1.48, 8, 1, true),
    shieldMat,
  );
  shieldMesh.position.set(0, 0.98, 0);
  shieldMesh.visible = false;
  group.add(shieldMesh);

  return {
    group,
    proceduralBody,
    customBodySlot,
    weaponPivot,
    defaultWeaponGroup,
    customWeaponSlot,
    visorMat,
    shieldMesh,
    shieldMat,
  };
}

export function buildPortalObelisk(): {
  group: THREE.Group;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  core: THREE.Mesh;
} {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x3b4454,
    roughness: 0.78,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a448,
    roughness: 0.25,
    metalness: 0.88,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.6,
    roughness: 0.15,
    metalness: 0.3,
  });

  // 1-2. Two-tier octagonal dais
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 0.45, 8), stoneMat);
  dais1.position.y = 0.225;
  dais1.receiveShadow = true;
  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.4, 8), stoneMat);
  dais2.position.y = 0.65;
  dais2.receiveShadow = true;
  group.add(dais1, dais2);

  // 3-4. Twin carved monolith pillars
  const pillarGeo = new THREE.BoxGeometry(0.95, 6.2, 1.1);
  const leftPillar = new THREE.Mesh(pillarGeo, stoneMat);
  leftPillar.position.set(-2.3, 3.8, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, stoneMat);
  rightPillar.position.set(2.3, 3.8, 0);
  rightPillar.castShadow = true;
  group.add(leftPillar, rightPillar);

  // 5. Archway lintel + crown spire
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.85, 1.3), stoneMat);
  lintel.position.set(0, 7.1, 0);
  lintel.castShadow = true;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.8, 6), brassMat);
  spire.position.set(0, 8.35, 0);
  group.add(lintel, spire);

  // 6-7. Rotating brass astrolabe rings
  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.09, 10, 32), brassMat);
  ringOuter.position.set(0, 4.1, 0);
  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.07, 10, 28), brassMat);
  ringInner.position.set(0, 4.1, 0);
  ringInner.rotation.y = Math.PI / 3;
  group.add(ringOuter, ringInner);

  // 8. Luminous portal core
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 1), coreMat);
  core.position.set(0, 4.1, 0);
  group.add(core);

  return { group, ringOuter, ringInner, core };
}

export type EnemyArchetype = 'construct' | 'wisp' | 'bastion';

export function buildEnemyModel(
  archetype: EnemyArchetype,
  shadowTex: THREE.Texture,
): {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  telegraphRing: THREE.Mesh;
} {
  const group = new THREE.Group();

  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(archetype === 'bastion' ? 1.05 : 0.72, 20),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  group.add(shadowMesh);

  const telegraphMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const telegraphRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.35, 24),
    telegraphMat,
  );
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.04;
  group.add(telegraphRing);

  const bodyHex =
    archetype === 'construct' ? 0x262b38 : archetype === 'wisp' ? 0x3b1f4f : 0x4b3d2d;
  const coreHex =
    archetype === 'construct' ? 0xf43f5e : archetype === 'wisp' ? 0xfbbf24 : 0xf97316;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyHex,
    roughness: archetype === 'bastion' ? 0.35 : 0.65,
    metalness: archetype === 'bastion' ? 0.78 : 0.25,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: coreHex,
    emissive: coreHex,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.2,
  });

  if (archetype === 'wisp') {
    const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 6), bodyMat);
    mantle.position.y = 1.25;
    mantle.rotation.x = Math.PI;
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), coreMat);
    crown.position.y = 1.85;
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.14), bodyMat);
    wingL.position.set(-0.48, 1.55, 0);
    wingL.rotation.z = 0.35;
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.14), bodyMat);
    wingR.position.set(0.48, 1.55, 0);
    wingR.rotation.z = -0.35;
    group.add(mantle, crown, wingL, wingR);
  } else if (archetype === 'bastion') {
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 8), bodyMat);
    legL.position.set(-0.34, 0.375, 0);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 8), bodyMat);
    legR.position.set(0.34, 0.375, 0);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.15, 0.86), bodyMat);
    hull.position.y = 1.3;
    hull.castShadow = true;
    const shoulderL = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), bodyMat);
    shoulderL.position.set(-0.76, 1.75, 0);
    const shoulderR = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), bodyMat);
    shoulderR.position.set(0.76, 1.75, 0);
    const furnace = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), coreMat);
    furnace.position.set(0, 1.35, -0.44);
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.38, 6), bodyMat);
    horn.position.y = 2.08;
    group.add(legL, legR, hull, shoulderL, shoulderR, furnace, horn);
  } else {
    // Shadow Construct
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.36, 0.65, 6), bodyMat);
    base.position.y = 0.325;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.78, 0.5), bodyMat);
    chest.position.y = 1.02;
    chest.castShadow = true;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), bodyMat);
    head.position.y = 1.62;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), coreMat);
    core.position.set(0, 1.05, -0.26);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.75, 0.14), coreMat);
    blade.position.set(0.46, 0.95, -0.2);
    blade.rotation.x = 0.45;
    group.add(base, chest, head, core, blade);
  }

  return { group, bodyMat, coreMat, telegraphRing };
}
