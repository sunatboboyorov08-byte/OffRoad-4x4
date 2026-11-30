import * as THREE from 'three';
import { VehicleSpec } from './types';

export interface VehicleBodyParts {
  bodyGroup: THREE.Group;
  driverHead: THREE.Group;
  cabSteeringWheel: THREE.Group;
  headlightBeams: THREE.Group;
  spareCan: THREE.Group;
  dualExhaust: THREE.Mesh;
  nitroFlames: THREE.Group;
  brakeLightsMat: THREE.MeshStandardMaterial;
}

export function createRealisticWheel(
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  caliperColor = '#dc2626',
  highDetail = true
): THREE.Group {
  const g = new THREE.Group();

  // Main contoured rubber tire
  const tireGeo = new THREE.CylinderGeometry(1.22, 1.22, 0.92, highDetail ? 26 : 16);
  tireGeo.rotateX(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = highDetail;
  tire.receiveShadow = true;
  g.add(tire);

  // Sidewall bevel shoulders for realistic pneumatic profile
  const shoulderGeo = new THREE.TorusGeometry(0.94, 0.27, 8, highDetail ? 22 : 14);
  const shL = new THREE.Mesh(shoulderGeo, tireMat);
  shL.position.z = 0.24;
  const shR = new THREE.Mesh(shoulderGeo, tireMat);
  shR.position.z = -0.24;
  g.add(shL, shR);

  // Off-road tread blocks
  const lugCount = highDetail ? 16 : 10;
  const lugGeo = new THREE.BoxGeometry(0.24, 0.14, 0.94);
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, tireMat);
    lug.position.set(Math.cos(a) * 1.21, Math.sin(a) * 1.21, 0);
    lug.rotation.z = a;
    g.add(lug);
  }

  // Deep-dish alloy rim drum
  const rimBarrelGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.94, highDetail ? 18 : 12);
  rimBarrelGeo.rotateX(Math.PI / 2);
  const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMat);
  g.add(rimBarrel);

  // Dark recessed wheel well behind spokes
  const innerDarkMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7, metalness: 0.4 });
  const innerDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.95, 14).rotateX(Math.PI / 2), innerDarkMat);
  g.add(innerDisc);

  // Ventilated metallic brake rotor + performance caliper (visible through spokes)
  if (highDetail) {
    const rotorMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.32, metalness: 0.88 });
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.96, 16).rotateX(Math.PI / 2), rotorMat);
    const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.3, metalness: 0.45 });
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.97), caliperMat);
    caliper.position.set(-0.28, 0.16, 0);
    g.add(rotor, caliper);
  }

  // 6-spoke sculpted alloy rim face
  const spokeGeo = new THREE.BoxGeometry(1.18, 0.13, 0.99);
  for (let s = 0; s < 3; s++) {
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.rotation.z = (s * Math.PI) / 3;
    g.add(sp);
  }

  // Center locking hub + lug bolts
  const hubMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.7 });
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 1.03, 12).rotateX(Math.PI / 2), hubMat);
  g.add(hub);

  return g;
}

export function buildVehicleBody(
  spec: VehicleSpec,
  paintOverride?: string,
  accentOverride?: string,
  isPlayer = true
): VehicleBodyParts {
  const bodyGroup = new THREE.Group();

  const paintColor = paintOverride || spec.paint;
  const accentColor = accentOverride || spec.accent;

  // Automotive metallic clearcoat paint
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintColor,
    roughness: 0.28,
    metalness: 0.38,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.52,
    metalness: 0.32,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1b222c',
    roughness: 0.56,
    metalness: 0.55,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: spec.trim || '#e2e8f0',
    roughness: 0.16,
    metalness: 0.92,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0c1824',
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.78,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffef2',
    emissive: '#fef3c7',
    emissiveIntensity: 1.5,
    roughness: 0.1,
  });

  const amberMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#d97706',
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });

  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#dc2626',
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });

  const style = spec.bodyStyle;

  // 1. Heavy Steel Chassis Rails + Skid Plate (shared engineering foundation)
  const frame = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.38, 2.05), darkSteelMat);
  frame.position.set(0, -0.58, 0);
  frame.castShadow = isPlayer;
  bodyGroup.add(frame);

  const skidPlate = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 1.8), chromeMat);
  skidPlate.position.set(3.05, -0.58, 0);
  skidPlate.rotation.z = 0.42;
  bodyGroup.add(skidPlate);

  // Heavy-duty front & rear off-road bumpers + red tow hooks
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 2.98), darkSteelMat);
  frontBumper.position.set(3.55, -0.34, 0);
  frontBumper.castShadow = isPlayer;
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 2.94), darkSteelMat);
  rearBumper.position.set(-3.45, -0.34, 0);
  bodyGroup.add(frontBumper, rearBumper);

  const towMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.4 });
  for (const tz of [-0.75, 0.75]) {
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 6, 10), towMat);
    hook.position.set(3.8, -0.36, tz);
    hook.rotation.y = Math.PI / 2;
    bodyGroup.add(hook);
  }

  // Sculpted wheel-arch fender flares (front & rear, left & right)
  const flareGeo = new THREE.BoxGeometry(1.9, 0.24, 0.24);
  for (const fx of [-2.42, 2.42]) {
    for (const fz of [-1.42, 1.42]) {
      const flare = new THREE.Mesh(flareGeo, accentMat);
      flare.position.set(fx, 0.22, fz);
      bodyGroup.add(flare);
    }
  }

  // Lower rocker panels / side steps
  for (const sz of [-1.42, 1.42]) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.14, 0.26), darkSteelMat);
    step.position.set(0, -0.42, sz);
    bodyGroup.add(step);
  }

  // 2. Style-Specific Sculpted Automotive Body Shell
  if (style === 'cruiser') {
    // Expedition Land Cruiser 4x4 SUV
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.96, 2.74), paintMat);
    lowerBody.position.set(0.05, 0.08, 0);
    lowerBody.castShadow = isPlayer;
    lowerBody.receiveShadow = true;

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.34, 2.58), paintMat);
    hood.position.set(2.25, 0.62, 0);
    hood.rotation.z = -0.04;
    hood.castShadow = isPlayer;

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.85, 1.18, 2.48), paintMat);
    cabin.position.set(-0.95, 1.08, 0);
    cabin.castShadow = isPlayer;

    // Tinted glass wrap
    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 2.22), glassMat);
    wind.position.set(1.04, 1.08, 0);
    wind.rotation.z = 0.26;
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.78, 2.52), glassMat);
    sideWin.position.set(-0.95, 1.12, 0);
    const rearWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 2.1), glassMat);
    rearWin.position.set(-2.88, 1.12, 0);

    // Expedition roof rack + LED light bar
    const rack = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.14, 2.1), darkSteelMat);
    rack.position.set(-0.95, 1.76, 0);
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 1.75), headlightMat);
    lightBar.position.set(0.76, 1.76, 0);

    // Rear tailgate mounted spare tire
    const spareWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.42, 16).rotateZ(Math.PI / 2), darkSteelMat);
    spareWheel.position.set(-3.48, 0.56, 0);
    const spareHub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.45, 12).rotateZ(Math.PI / 2), chromeMat);
    spareHub.position.set(-3.48, 0.56, 0);

    bodyGroup.add(lowerBody, hood, cabin, wind, sideWin, rearWin, rack, lightBar, spareWheel, spareHub);
  } else if (style === 'suv') {
    // Classic Niva Taiga 4x4 (compact upright mountain legend)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.9, 2.56), paintMat);
    lowerBody.position.set(0.05, 0.05, 0);
    lowerBody.castShadow = isPlayer;

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.26, 2.42), paintMat);
    hood.position.set(1.98, 0.55, 0);
    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 1.1), darkSteelMat);
    hoodVent.position.set(1.5, 0.7, 0);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.12, 2.34), paintMat);
    cabin.position.set(-0.85, 1.02, 0);
    cabin.castShadow = isPlayer;

    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 2.1), glassMat);
    wind.position.set(0.86, 1.02, 0);
    wind.rotation.z = 0.22;
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.74, 2.38), glassMat);
    sideWin.position.set(-0.85, 1.06, 0);

    // Iconic front steel bullbar
    const bullBar = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 6, 12, Math.PI), darkSteelMat);
    bullBar.position.set(3.52, 0.05, 0);
    bullBar.rotation.y = Math.PI / 2;

    const roofRack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.9), darkSteelMat);
    roofRack.position.set(-0.9, 1.66, 0);

    bodyGroup.add(lowerBody, hood, hoodVent, cabin, wind, sideWin, bullBar, roofRack);
  } else if (style === 'pickup') {
    // Wide-track Raptor Desert Twin-Cab Pickup
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(6.95, 0.94, 2.86), paintMat);
    lowerBody.position.set(0.05, 0.08, 0);
    lowerBody.castShadow = isPlayer;

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.36, 2.66), paintMat);
    hood.position.set(2.3, 0.64, 0);
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 1.1), accentMat);
    scoop.position.set(2.35, 0.86, 0);

    // Twin cab (open rear cargo bed behind it)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.15, 2.54), paintMat);
    cab.position.set(0.1, 1.08, 0);
    cab.castShadow = isPlayer;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.02, 2.26), glassMat);
    wind.position.set(1.38, 1.08, 0);
    wind.rotation.z = 0.28;
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.72, 2.58), glassMat);
    sideWin.position.set(0.1, 1.12, 0);

    // Open bed recess + tubular sport roll bar + quad roof floodlights
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 2.42), darkSteelMat);
    bedFloor.position.set(-2.22, 0.48, 0);
    const rollArch = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.32, 8).rotateX(Math.PI / 2), darkSteelMat);
    rollArch.position.set(-1.35, 1.56, 0);
    for (const lz of [-1.1, 1.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.25, 8), darkSteelMat);
      post.position.set(-1.35, 0.96, lz);
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8), darkSteelMat);
      brace.position.set(-2.05, 0.96, lz);
      brace.rotation.z = 0.68;
      bodyGroup.add(post, brace);
    }
    for (const fz of [-0.72, -0.24, 0.24, 0.72]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 10).rotateZ(Math.PI / 2), headlightMat);
      pod.position.set(-1.26, 1.72, fz);
      bodyGroup.add(pod);
    }

    bodyGroup.add(lowerBody, hood, scoop, cab, wind, sideWin, bedFloor, rollArch);
  } else if (style === 'gclass') {
    // G-63 Mountain V8 (armored boxy luxury 4x4)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(6.65, 1.02, 2.78), paintMat);
    lowerBody.position.set(0.02, 0.12, 0);
    lowerBody.castShadow = isPlayer;

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.32, 2.66), paintMat);
    hood.position.set(2.24, 0.72, 0);
    // Signature top-of-fender turn-signal pods
    for (const tz of [-1.15, 1.15]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.14), amberMat);
      pod.position.set(2.9, 0.94, tz);
      bodyGroup.add(pod);
    }

    // Crisp upright armored cabin + red accent beltline stripe
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.05, 1.28, 2.64), paintMat);
    cabin.position.set(-1.02, 1.22, 0);
    cabin.castShadow = isPlayer;
    const beltStripe = new THREE.Mesh(new THREE.BoxGeometry(6.68, 0.1, 2.82), accentMat);
    beltStripe.position.set(0.02, 0.46, 0);

    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.02, 2.34), glassMat);
    wind.position.set(1.04, 1.24, 0);
    wind.rotation.z = 0.1;
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(3.62, 0.78, 2.68), glassMat);
    sideWin.position.set(-1.02, 1.28, 0);

    // Rear hard-shell spare tire case with chrome ring
    const caseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.44, 18).rotateZ(Math.PI / 2), chromeMat);
    caseRing.position.set(-3.45, 0.62, 0);
    const caseCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.48, 16).rotateZ(Math.PI / 2), paintMat);
    caseCenter.position.set(-3.45, 0.62, 0);

    // Side-exit twin chrome exhaust tips
    for (const ez of [-1.45, 1.45]) {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.65, 8).rotateX(Math.PI / 2), chromeMat);
      tip.position.set(-0.9, -0.44, ez);
      bodyGroup.add(tip);
    }

    bodyGroup.add(lowerBody, hood, cabin, beltStripe, wind, sideWin, caseRing, caseCenter);
  } else if (style === 'buggy') {
    // Dakar Raid Tubular Rally Buggy
    const hull = new THREE.Mesh(new THREE.BoxGeometry(6.55, 0.78, 2.52), paintMat);
    hull.position.set(0.05, 0.02, 0);
    hull.castShadow = isPlayer;

    const nose = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.42, 2.25), paintMat);
    nose.position.set(2.25, 0.44, 0);
    nose.rotation.z = -0.16;

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.94, 2.14), accentMat);
    canopy.position.set(-0.35, 0.88, 0);
    canopy.castShadow = isPlayer;

    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.96, 1.95), glassMat);
    wind.position.set(1.08, 0.86, 0);
    wind.rotation.z = 0.52;

    // Roof rally intake scoop + rear aero wing
    const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.28, 0.9), paintMat);
    roofScoop.position.set(-0.4, 1.44, 0);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 2.6), accentMat);
    wing.position.set(-2.95, 1.38, 0);
    wing.rotation.z = 0.18;
    for (const wz of [-0.95, 0.95]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.1), darkSteelMat);
      strut.position.set(-2.85, 0.9, wz);
      bodyGroup.add(strut);
    }

    bodyGroup.add(hull, nose, canopy, wind, roofScoop, wing);
  } else {
    // Baja Trophy Titan (widebody desert monster truck)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(7.05, 1.0, 2.98), paintMat);
    lowerBody.position.set(0.05, 0.14, 0);
    lowerBody.castShadow = isPlayer;

    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.4, 2.72), paintMat);
    hood.position.set(2.3, 0.76, 0);
    const powerScoop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, 1.28), accentMat);
    powerScoop.position.set(2.25, 1.04, 0);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.12, 2.58), paintMat);
    cab.position.set(0.25, 1.18, 0);
    cab.castShadow = isPlayer;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.02, 2.34), glassMat);
    wind.position.set(1.5, 1.18, 0);
    wind.rotation.z = 0.34;
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 2.62), glassMat);
    sideWin.position.set(0.25, 1.22, 0);

    // Racing stripe + rear angled trophy spare tires + cage
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.06, 0.72), chromeMat);
    stripe.position.set(1.2, 1.76, 0);
    const rearSpare1 = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.56, 16).rotateX(Math.PI / 2), darkSteelMat);
    rearSpare1.position.set(-2.1, 0.92, -0.58);
    rearSpare1.rotation.z = 0.32;
    const rearSpare2 = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.56, 16).rotateX(Math.PI / 2), darkSteelMat);
    rearSpare2.position.set(-2.1, 0.92, 0.58);
    rearSpare2.rotation.z = 0.32;
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 2.1), headlightMat);
    lightBar.position.set(1.32, 1.82, 0);

    bodyGroup.add(lowerBody, hood, powerScoop, cab, wind, sideWin, stripe, rearSpare1, rearSpare2, lightBar);
  }

  // 3. Detailed Front Radiator Grille, Headlights, Turn Signals, Tail-Lights, Side Mirrors & Door Handles
  const grilleHousing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.64, 1.85), darkSteelMat);
  grilleHousing.position.set(3.48, 0.16, 0);
  bodyGroup.add(grilleHousing);

  for (let g = -2; g <= 2; g++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 1.65), chromeMat);
    slat.position.set(3.5, 0.16 + g * 0.12, 0);
    bodyGroup.add(slat);
  }

  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12).rotateZ(Math.PI / 2), chromeMat);
  badge.position.set(3.58, 0.18, 0);
  bodyGroup.add(badge);

  // Twin projector headlights + amber corner indicators
  for (const hz of [-1.06, 1.06]) {
    const lens =
      style === 'suv' || style === 'gclass'
        ? new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.14, 14).rotateZ(Math.PI / 2), headlightMat)
        : new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.44), headlightMat);
    lens.position.set(3.49, 0.24, hz);
    const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.18), amberMat);
    indicator.position.set(3.48, 0.24, hz + (hz > 0 ? 0.26 : -0.26));
    bodyGroup.add(lens, indicator);
  }

  // Rear LED brake tail-lights
  for (const tz of [-1.08, 1.08]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.42), brakeLightsMat);
    tail.position.set(-3.4, 0.22, tz);
    bodyGroup.add(tail);
  }

  // Side wing mirrors & chrome door handles
  for (const mz of [-1.52, 1.52]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.28), accentMat);
    mirror.position.set(0.95, 0.88, mz);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), chromeMat);
    handle.position.set(0.12, 0.46, mz > 0 ? 1.41 : -1.41);
    bodyGroup.add(mirror, handle);
  }

  // 4. Exhaust Pipes + Upgradeable Dual Exhaust + Twin 3D Electric-Blue Nitro Afterburner Flames
  const exhaustMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.35, metalness: 0.85 });
  const exhaustMain = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.82, 8).rotateZ(Math.PI / 2), exhaustMat);
  exhaustMain.position.set(-3.58, -0.44, 0.64);
  const dualExhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.82, 8).rotateZ(Math.PI / 2), exhaustMat);
  dualExhaust.position.set(-3.58, -0.44, -0.64);
  dualExhaust.visible = false;
  bodyGroup.add(exhaustMain, dualExhaust);

  const nitroFlames = new THREE.Group();
  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: '#0ea5e9',
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const fz of [0.64, -0.64]) {
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.85, 10).rotateZ(Math.PI / 2), outerFlameMat);
    outerCone.position.set(-4.65, -0.44, fz);
    const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.15, 8).rotateZ(Math.PI / 2), innerFlameMat);
    innerCone.position.set(-4.35, -0.44, fz);
    nitroFlames.add(outerCone, innerCone);
  }
  nitroFlames.visible = false;
  bodyGroup.add(nitroFlames);

  // 5. Headlight Volumetric Cones (night/glacier/sunset biomes)
  const headlightBeams = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#fef9c3',
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const beamGeo = new THREE.ConeGeometry(1.75, 12.5, 12, 1, true);
  beamGeo.rotateZ(Math.PI / 2);
  beamGeo.translate(6.2, 0, 0);
  for (const bz of [-0.95, 0.95]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(3.45, 0.22, bz);
    headlightBeams.add(beam);
  }
  headlightBeams.visible = false;
  bodyGroup.add(headlightBeams);

  // 6. Spare Fuel Jerrycan (visible when Fuel Tank upgraded >= 4)
  const spareCan = new THREE.Group();
  const canBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.72, 0.34),
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.25 })
  );
  spareCan.add(canBody);
  spareCan.position.set(-2.35, 1.0, -1.15);
  spareCan.visible = false;
  bodyGroup.add(spareCan);

  // 7. Interior Driver + Animated 3D Steering Wheel
  const cabSteeringWheel = new THREE.Group();
  const driverHead = new THREE.Group();
  if (isPlayer) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.38, 1.9), darkSteelMat);
    dash.position.set(0.88, 0.74, 0);
    bodyGroup.add(dash);

    cabSteeringWheel.position.set(0.62, 0.98, 0.42);
    cabSteeringWheel.rotation.z = -0.32;
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 8, 18).rotateY(Math.PI / 2), darkSteelMat);
    const wheelTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.08), amberMat);
    wheelTopMark.position.set(0, 0.24, 0);
    const spokeA = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.44), chromeMat);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.05), chromeMat);
    spokeB.position.set(0, -0.11, 0);
    cabSteeringWheel.add(wheelRim, wheelTopMark, spokeA, spokeB);
    bodyGroup.add(cabSteeringWheel);

    driverHead.position.set(0.05, 1.24, 0.42);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 10),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.24, metalness: 0.2 })
    );
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.44), glassMat);
    visor.position.set(0.2, 0.03, 0);
    driverHead.add(helmet, visor);
    bodyGroup.add(driverHead);
  }

  return {
    bodyGroup,
    driverHead,
    cabSteeringWheel,
    headlightBeams,
    spareCan,
    dualExhaust,
    nitroFlames,
    brakeLightsMat,
  };
}
