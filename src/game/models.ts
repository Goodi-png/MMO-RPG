import * as THREE from 'three';
import type { HeroClass } from './rules';

export interface HeroModelRig {
  group: THREE.Group;
  proceduralBody: THREE.Group;
  customBodySlot: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  capePivot: THREE.Group;
  weaponPivot: THREE.Group;
  defaultWeaponGroup: THREE.Group;
  customWeaponSlot: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  shieldMesh: THREE.Mesh;
  shieldMat: THREE.MeshStandardMaterial;
}

export function buildHeroModel(
  heroClass: HeroClass,
  shadowTex: THREE.Texture,
): HeroModelRig {
  const group = new THREE.Group();
  const proceduralBody = new THREE.Group();
  const customBodySlot = new THREE.Group();
  group.add(proceduralBody, customBodySlot);

  const accentHex =
    heroClass === 'warden' ? 0xf59e0b : heroClass === 'arcanist' ? 0x38bdf8 : 0x34d399;
  const cloakHex =
    heroClass === 'warden' ? 0x881337 : heroClass === 'arcanist' ? 0x1e3a8a : 0x14532d;
  const trimHex =
    heroClass === 'warden' ? 0xd97706 : heroClass === 'arcanist' ? 0x0ea5e9 : 0xa3e635;

  const armorMat = new THREE.MeshStandardMaterial({
    color: heroClass === 'arcanist' ? 0x334155 : heroClass === 'ranger' ? 0x475569 : 0xdbeafe,
    metalness: heroClass === 'warden' ? 0.82 : 0.48,
    roughness: heroClass === 'warden' ? 0.22 : 0.45,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: cloakHex,
    metalness: 0.08,
    roughness: 0.78,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x452b1c,
    metalness: 0.12,
    roughness: 0.72,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimHex,
    metalness: 0.75,
    roughness: 0.25,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.6,
    roughness: 0.18,
    metalness: 0.3,
  });

  // 1. Contact shadow disc (always visible under hero)
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.8, 24),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  group.add(shadowMesh);

  // 2. Articulated Hip-Pivoted Legs
  const makeLeg = (xOffset: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOffset, 0.72, 0);

    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.11, 0.38, 8),
      heroClass === 'warden' ? armorMat : clothMat,
    );
    thigh.position.y = -0.19;
    thigh.castShadow = true;

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.22), leatherMat);
    shin.position.set(0, -0.52, -0.02);
    shin.castShadow = true;

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.12, 0.12), trimMat);
    kneePad.position.set(0, -0.35, -0.1);

    legPivot.add(thigh, shin, kneePad);
    return legPivot;
  };

  const leftLegPivot = makeLeg(-0.17);
  const rightLegPivot = makeLeg(0.17);
  proceduralBody.add(leftLegPivot, rightLegPivot);

  // 3. Upper Body Pivot (hip at y=0.72)
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.72, 0);
  proceduralBody.add(bodyPivot);

  // Belt & armored waist faulds
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.18, 10), leatherMat);
  belt.position.y = 0.06;
  belt.castShadow = true;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), trimMat);
  buckle.position.set(0, 0.06, -0.31);
  const tunicSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.34, 10), clothMat);
  tunicSkirt.position.y = -0.09;
  tunicSkirt.castShadow = true;
  bodyPivot.add(tunicSkirt, belt, buckle);

  // Sculpted cuirass / robe chest
  const chestShape = new THREE.Shape();
  chestShape.moveTo(-0.3, 0);
  chestShape.lineTo(0.3, 0);
  chestShape.lineTo(0.37, 0.56);
  chestShape.lineTo(-0.37, 0.56);
  chestShape.closePath();
  const chestGeo = new THREE.ExtrudeGeometry(chestShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  chestGeo.center();
  const torso = new THREE.Mesh(chestGeo, heroClass === 'arcanist' ? clothMat : armorMat);
  torso.position.y = 0.4;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Chest emblem / core
  const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), visorMat);
  chestCore.position.set(0, 0.44, -0.18);
  chestCore.scale.set(1, 1.3, 0.5);
  bodyPivot.add(chestCore);

  // Ranger quiver on back
  if (heroClass === 'ranger') {
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.52, 8), leatherMat);
    quiver.position.set(-0.18, 0.46, 0.22);
    quiver.rotation.z = -0.32;
    quiver.rotation.x = 0.15;
    const fletch = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.14, 6), visorMat);
    fletch.position.set(-0.26, 0.74, 0.26);
    fletch.rotation.z = -0.32;
    bodyPivot.add(quiver, fletch);
  }

  // Arcanist floating rune collar ring
  if (heroClass === 'arcanist') {
    const runeCollar = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 8, 24), visorMat);
    runeCollar.rotation.x = Math.PI / 2 - 0.15;
    runeCollar.position.set(0, 0.68, 0.02);
    bodyPivot.add(runeCollar);
  }

  // 4. Articulated Flowing Cape
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 0.64, 0.21);
  const capeGeo = new THREE.BoxGeometry(0.58, 0.92, 0.05);
  capeGeo.translate(0, -0.46, 0.02);
  const cape = new THREE.Mesh(capeGeo, clothMat);
  cape.castShadow = true;
  const capeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.09, 0.06), trimMat);
  capeTrim.position.set(0, -0.89, 0.02);
  capePivot.add(cape, capeTrim);
  capePivot.rotation.x = 0.14;
  bodyPivot.add(capePivot);

  // 5. Head Pivot (class-distinct helm / hood)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.74, 0);
  bodyPivot.add(headPivot);

  if (heroClass === 'arcanist') {
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.36, 8), clothMat);
    hood.position.y = 0.2;
    hood.castShadow = true;
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 12), clothMat);
    hatBrim.position.y = 0.34;
    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 8), clothMat);
    hatCone.position.set(0, 0.58, 0.04);
    hatCone.rotation.x = 0.18;
    const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.26, 0.06, 10), trimMat);
    hatBand.position.y = 0.38;
    headPivot.add(hood, hatBrim, hatCone, hatBand);
  } else if (heroClass === 'ranger') {
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.38, 8), clothMat);
    hood.position.y = 0.2;
    hood.castShadow = true;
    const cowlPeak = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.28, 6), clothMat);
    cowlPeak.position.set(0, 0.42, 0.04);
    cowlPeak.rotation.x = 0.25;
    headPivot.add(hood, cowlPeak);
  } else {
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.4, 8), armorMat);
    helm.position.y = 0.21;
    helm.castShadow = true;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.36), clothMat);
    crest.position.set(0, 0.44, 0.04);
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), trimMat);
    hornL.position.set(-0.22, 0.38, 0);
    hornL.rotation.z = 0.65;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), trimMat);
    hornR.position.set(0.22, 0.38, 0);
    hornR.rotation.z = -0.65;
    headPivot.add(helm, crest, hornL, hornR);
  }

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.08), visorMat);
  visor.position.set(0, 0.22, -0.22);
  headPivot.add(visor);

  // 6. Articulated Left & Right Arms
  const pauldronGeo = new THREE.SphereGeometry(0.18, 10, 8);
  const armGeo = new THREE.CylinderGeometry(0.095, 0.085, 0.46, 8);
  armGeo.translate(0, -0.23, 0);
  const gauntletGeo = new THREE.BoxGeometry(0.16, 0.16, 0.18);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.44, 0.58, 0);
  const leftPauldron = new THREE.Mesh(pauldronGeo, armorMat);
  leftPauldron.scale.set(1.1, 0.85, 1.0);
  leftPauldron.castShadow = true;
  const leftArm = new THREE.Mesh(armGeo, clothMat);
  leftArm.castShadow = true;
  const leftGauntlet = new THREE.Mesh(gauntletGeo, leatherMat);
  leftGauntlet.position.set(0, -0.46, -0.03);
  leftArmPivot.add(leftPauldron, leftArm, leftGauntlet);

  // Off-hand shield for Warden
  if (heroClass === 'warden') {
    const kiteShield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 0.46), armorMat);
    kiteShield.position.set(-0.1, -0.38, -0.14);
    kiteShield.castShadow = true;
    const shieldBoss = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), visorMat);
    shieldBoss.position.set(-0.15, -0.38, -0.14);
    shieldBoss.scale.set(0.5, 1, 1);
    leftArmPivot.add(kiteShield, shieldBoss);
  } else if (heroClass === 'arcanist') {
    const offOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), visorMat);
    offOrb.position.set(-0.06, -0.48, -0.18);
    leftArmPivot.add(offOrb);
  }
  bodyPivot.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.44, 0.58, 0);
  const rightPauldron = new THREE.Mesh(pauldronGeo, armorMat);
  rightPauldron.scale.set(1.1, 0.85, 1.0);
  rightPauldron.castShadow = true;
  const rightArm = new THREE.Mesh(armGeo, clothMat);
  rightArm.castShadow = true;
  const rightGauntlet = new THREE.Mesh(gauntletGeo, leatherMat);
  rightGauntlet.position.set(0, -0.46, -0.03);
  rightArmPivot.add(rightPauldron, rightArm, rightGauntlet);
  bodyPivot.add(rightArmPivot);

  // 7. Signature weapon pivot attached to right hand (forward is -Z)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.02, -0.46, -0.08);
  const defaultWeaponGroup = new THREE.Group();
  const customWeaponSlot = new THREE.Group();
  weaponPivot.add(defaultWeaponGroup, customWeaponSlot);

  if (heroClass === 'arcanist') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.55, 8), leatherMat);
    shaft.rotation.x = Math.PI / 3;
    shaft.position.set(0, 0.15, -0.38);
    const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 8, 16), trimMat);
    cradle.position.set(0, 0.54, -0.98);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), visorMat);
    orb.position.set(0, 0.54, -0.98);
    defaultWeaponGroup.add(shaft, cradle, orb);
  } else if (heroClass === 'ranger') {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.5, -0.08),
      new THREE.Vector3(0, 0, -0.38),
      new THREE.Vector3(0, 0.5, -0.08),
    ]);
    const bow = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.035, 6, false), trimMat);
    const bowString = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.98, 4), armorMat);
    bowString.position.set(0, 0, -0.08);
    const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.65, 6), leatherMat);
    arrowShaft.rotation.x = Math.PI / 2;
    arrowShaft.position.set(0, 0, -0.32);
    const arrowTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), visorMat);
    arrowTip.rotation.x = -Math.PI / 2;
    arrowTip.position.set(0, 0, -0.66);
    defaultWeaponGroup.add(bow, bowString, arrowShaft, arrowTip);
  } else {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.3, 8), leatherMat);
    hilt.rotation.x = Math.PI / 2.6;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.09), trimMat);
    guard.position.set(0, 0.05, -0.18);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 1.2), armorMat);
    blade.position.set(0, 0.19, -0.76);
    blade.rotation.x = -0.18;
    const runeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.052, 0.94), visorMat);
    runeEdge.position.set(0, 0.19, -0.76);
    runeEdge.rotation.x = -0.18;
    defaultWeaponGroup.add(hilt, guard, blade, runeEdge);
  }
  rightArmPivot.add(weaponPivot);

  // 8. Energy Shield Barrier (visible during Block / Parry from all angles)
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
    new THREE.CylinderGeometry(1.05, 0.94, 1.52, 8, 1, true),
    shieldMat,
  );
  shieldMesh.position.set(0, 0.98, 0);
  shieldMesh.visible = false;
  group.add(shieldMesh);

  return {
    group,
    proceduralBody,
    customBodySlot,
    bodyPivot,
    headPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    capePivot,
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

export interface EnemyModelRig {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  telegraphRing: THREE.Mesh;
  bodyPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
}

export function buildEnemyModel(
  archetype: EnemyArchetype,
  shadowTex: THREE.Texture,
): EnemyModelRig {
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
    roughness: archetype === 'bastion' ? 0.35 : 0.62,
    metalness: archetype === 'bastion' ? 0.78 : 0.3,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: coreHex,
    emissive: coreHex,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    metalness: 0.2,
  });

  const bodyPivot = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  const leftLegPivot = new THREE.Group();
  const rightLegPivot = new THREE.Group();
  group.add(bodyPivot, leftLegPivot, rightLegPivot);

  if (archetype === 'wisp') {
    bodyPivot.position.y = 1.25;
    const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 6), bodyMat);
    mantle.rotation.x = Math.PI;
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), coreMat);
    crown.position.y = 0.6;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 8, 20), coreMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.32;

    leftArmPivot.position.set(-0.4, 0.25, 0);
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.16), bodyMat);
    wingL.position.set(-0.22, 0, 0);
    wingL.rotation.z = 0.35;
    leftArmPivot.add(wingL);

    rightArmPivot.position.set(0.4, 0.25, 0);
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.16), bodyMat);
    wingR.position.set(0.22, 0, 0);
    wingR.rotation.z = -0.35;
    rightArmPivot.add(wingR);

    bodyPivot.add(mantle, crown, halo, leftArmPivot, rightArmPivot);
  } else if (archetype === 'bastion') {
    leftLegPivot.position.set(-0.34, 0.78, 0);
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 8), bodyMat);
    legL.position.y = -0.38;
    legL.castShadow = true;
    leftLegPivot.add(legL);

    rightLegPivot.position.set(0.34, 0.78, 0);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 8), bodyMat);
    legR.position.y = -0.38;
    legR.castShadow = true;
    rightLegPivot.add(legR);

    bodyPivot.position.y = 0.78;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.12, 0.86), bodyMat);
    hull.position.y = 0.56;
    hull.castShadow = true;
    const furnace = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), coreMat);
    furnace.position.set(0, 0.58, -0.44);
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.38, 6), bodyMat);
    horn.position.y = 1.3;

    leftArmPivot.position.set(-0.76, 0.94, 0);
    const shoulderL = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), bodyMat);
    const fistL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 0.28), bodyMat);
    fistL.position.set(0, -0.36, -0.08);
    leftArmPivot.add(shoulderL, fistL);

    rightArmPivot.position.set(0.76, 0.94, 0);
    const shoulderR = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), bodyMat);
    const fistR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 0.28), bodyMat);
    fistR.position.set(0, -0.36, -0.08);
    rightArmPivot.add(shoulderR, fistR);

    bodyPivot.add(hull, furnace, horn, leftArmPivot, rightArmPivot);
  } else {
    // Articulated Shadow Construct
    leftLegPivot.position.set(-0.18, 0.65, 0);
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.2), bodyMat);
    legL.position.y = -0.32;
    legL.castShadow = true;
    leftLegPivot.add(legL);

    rightLegPivot.position.set(0.18, 0.65, 0);
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.2), bodyMat);
    legR.position.y = -0.32;
    legR.castShadow = true;
    rightLegPivot.add(legR);

    bodyPivot.position.y = 0.65;
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.74, 0.48), bodyMat);
    chest.position.y = 0.38;
    chest.castShadow = true;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), bodyMat);
    head.position.y = 0.96;
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.08), coreMat);
    eyes.position.set(0, 0.96, -0.2);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), coreMat);
    core.position.set(0, 0.4, -0.25);

    leftArmPivot.position.set(-0.46, 0.62, 0);
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.16), bodyMat);
    armL.position.y = -0.22;
    leftArmPivot.add(armL);

    rightArmPivot.position.set(0.46, 0.62, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.16), bodyMat);
    armR.position.y = -0.22;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.75, 0.11), coreMat);
    blade.position.set(0, -0.35, -0.26);
    blade.rotation.x = 0.7;
    rightArmPivot.add(armR, blade);

    bodyPivot.add(chest, head, eyes, core, leftArmPivot, rightArmPivot);
  }

  return {
    group,
    bodyMat,
    coreMat,
    telegraphRing,
    bodyPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
  };
}
