import {
  BASELINE_Y,
  Boulder,
  Bridge,
  ChasmZone,
  GRAVITY,
  GameMode,
  LevelWorld,
  MudZone,
  PX_PER_METER,
  Pickup,
  RivalCar,
  SignProp,
  SurfaceType,
  TERRAIN_STEP,
  TerrainPoint,
  TruckState,
  Upgrades,
  VEHICLES,
  VehicleId,
  VehicleSpec,
  clamp,
  clampInt,
  getBiomeForLevel,
  getLevelDistanceMeters,
  lerp,
} from './types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateLevelWorld(level: number, mode: GameMode = 'OFFROAD'): LevelWorld {
  const isRace = mode === 'RACE';
  const rand = mulberry32(level * (isRace ? 7331 : 9187) + (isRace ? 8819 : 4219));
  const lengthMeters = getLevelDistanceMeters(level, mode);
  const finishX = lengthMeters * PX_PER_METER;
  const worldEndX = finishX + 1600;
  const startX = -420;
  const numPoints = Math.ceil((worldEndX - startX) / TERRAIN_STEP) + 2;

  const diff = Math.min(1, (level - 1) / 9);
  const ampScale = isRace ? 0.56 + diff * 0.42 : 1 + diff * 1.1;
  const freqScale = isRace ? 0.78 + diff * 0.22 : 1 + diff * 0.42;
  const sharpCrest = isRace ? 0.04 : 0.14 + diff * 0.32;

  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;
  const p5 = rand() * Math.PI * 2;

  const points: TerrainPoint[] = [];
  for (let i = 0; i < numPoints; i++) {
    const x = startX + i * TERRAIN_STEP;
    let envelope = 1;
    const flatLead = isRace ? 520 : 260;
    if (x < flatLead) {
      envelope = 0;
    } else if (x < flatLead + 680) {
      const t = (x - flatLead) / 680;
      envelope = t * t * (3 - 2 * t);
    } else if (x > finishX - 260) {
      const t = clamp((finishX + 140 - x) / 400, 0, 1);
      envelope = t * t * (3 - 2 * t);
    }

    const stageProgress = clamp(x / finishX, 0, 1);
    const localAmp = ampScale * (0.72 + 0.52 * stageProgress);

    const macroHill = Math.sin(x * 0.00145 * freqScale + p1) * 136 * localAmp;
    const medHill = Math.sin(x * 0.0038 * freqScale + p2) * 72 * localAmp;
    const steepWave = Math.sin(x * 0.0074 * freqScale + p3) * (isRace ? 18 : 32) * localAmp;
    const ridgeRaw = Math.abs(Math.sin(x * 0.0052 * freqScale + p4));
    const narrowPeak = -(Math.pow(ridgeRaw, 2.4) * 52 * sharpCrest * localAmp);
    const microBump = Math.sin(x * 0.022 + p5) * (isRace ? 2.1 + diff * 2.5 : 3.5 + diff * 6);
    const climbTrend = -stageProgress * (isRace ? 80 + level * 14 : 150 + level * 20);

    const y = BASELINE_Y + envelope * (macroHill + medHill + steepWave + narrowPeak + microBump + climbTrend);
    points.push({ x, y, surface: 'grass' });
  }

  const bridges: Bridge[] = [];
  const boulders: Boulder[] = [];
  const mudZones: MudZone[] = [];
  const chasmZones: ChasmZone[] = [];
  const signs: SignProp[] = [];

  const idxAt = (x: number): number => clampInt(Math.round((x - startX) / TERRAIN_STEP), 0, points.length - 1);

  const featureZones: Array<[number, number]> = [];
  let cursorX = isRace ? 1650 : 1150;
  const minGap = isRace ? 1250 : Math.max(660, 1180 - level * 52);
  const maxGap = isRace ? 1850 : Math.max(980, 1680 - level * 60);

  while (cursorX < finishX - 750) {
    const roll = rand();
    const chasmChance = isRace ? 0 : level >= 2 ? Math.min(0.28, 0.14 + (level - 2) * 0.03) : 0.1;
    const bridgeChance = isRace ? 0 : 0.35;

    if (roll < bridgeChance) {
      const span = Math.round(lerp(280, 420, rand()) / TERRAIN_STEP) * TERRAIN_STEP;
      const iStart = idxAt(cursorX);
      const iEnd = idxAt(cursorX + span);
      if (iEnd < points.length - 12) {
        const leftY = points[iStart].y;
        const rightY = lerp(leftY, points[iEnd].y, 0.45);
        for (let k = iEnd; k <= Math.min(points.length - 1, iEnd + 6); k++) {
          const t = (k - iEnd) / 6;
          points[k].y = lerp(rightY, points[k].y, t);
        }
        for (let k = iStart + 1; k < iEnd; k++) {
          const u = (k - iStart) / (iEnd - iStart);
          const depth = Math.sin(u * Math.PI) * (230 + diff * 80);
          points[k].y = lerp(leftY, rightY, u) + depth;
          points[k].surface = 'rock';
        }
        const plankCount = Math.max(8, Math.round(span / 32));
        const nodes = [];
        for (let n = 0; n <= plankCount; n++) {
          const u = n / plankCount;
          nodes.push({
            x: lerp(points[iStart].x, points[iEnd].x, u),
            y: lerp(leftY, rightY, u),
            baseY: lerp(leftY, rightY, u),
            vy: 0,
            pinned: n === 0 || n === plankCount,
          });
        }
        bridges.push({
          x1: points[iStart].x,
          x2: points[iEnd].x,
          leftY,
          rightY,
          nodes,
        });
        featureZones.push([cursorX - 100, cursorX + span + 100]);
        cursorX += span;
      }
    } else if (roll < bridgeChance + chasmChance) {
      const gapWidth = Math.round(lerp(130, 190 + diff * 50, rand()) / TERRAIN_STEP) * TERRAIN_STEP;
      const iRampStart = idxAt(cursorX - 168);
      const iLip = idxAt(cursorX);
      const iLand = idxAt(cursorX + gapWidth);
      if (iLand < points.length - 16) {
        const baseY = points[iRampStart].y;
        for (let k = iRampStart; k <= iLip; k++) {
          const u = (k - iRampStart) / Math.max(1, iLip - iRampStart);
          points[k].y = baseY - Math.pow(u, 1.55) * 44;
          points[k].surface = 'rock';
        }
        const lipY = points[iLip].y;
        const landY = lipY + 28;
        for (let k = iLip + 1; k < iLand; k++) {
          const u = (k - iLip) / (iLand - iLip);
          const abyss = Math.sin(u * Math.PI) * 320 + 180;
          points[k].y = lipY + abyss;
          points[k].surface = 'chasm';
        }
        for (let k = iLand; k <= Math.min(points.length - 1, iLand + 10); k++) {
          const u = (k - iLand) / 10;
          const target = landY + u * 22;
          points[k].y = lerp(target, points[k].y, u * u);
          if (u < 0.4) points[k].surface = 'rock';
        }
        chasmZones.push({ x1: points[iLip].x, x2: points[iLand].x, lipY });
        featureZones.push([cursorX - 200, cursorX + gapWidth + 220]);
        cursorX += gapWidth + 160;
      }
    } else {
      const mudLen = Math.round(lerp(210, 340 + diff * 80, rand()) / TERRAIN_STEP) * TERRAIN_STEP;
      const iStart = idxAt(cursorX);
      const iEnd = idxAt(cursorX + mudLen);
      if (iEnd < points.length - 10) {
        const y1 = points[iStart].y;
        const y2 = points[iEnd].y;
        for (let k = iStart; k <= iEnd; k++) {
          const u = (k - iStart) / Math.max(1, iEnd - iStart);
          const dip = Math.sin(u * Math.PI) * 28;
          points[k].y = lerp(y1, y2, u) + dip;
          if (k > iStart && k < iEnd) {
            points[k].surface = 'mud';
          }
        }
        mudZones.push({ x1: points[iStart].x, x2: points[iEnd].x });
        featureZones.push([cursorX - 60, cursorX + mudLen + 60]);
        cursorX += mudLen;
      }
    }

    cursorX += lerp(minGap, maxGap, rand());
  }

  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].surface === 'grass') {
      const slope = Math.abs((points[i + 1].y - points[i - 1].y) / (2 * TERRAIN_STEP));
      if (slope > 0.56) {
        points[i].surface = 'rock';
      }
    }
  }

  const isInsideFeature = (x: number): boolean => featureZones.some(([a, b]) => x >= a && x <= b);

  function sampleGround(x: number): { y: number; nx: number; ny: number; surface: SurfaceType } {
    const fIdx = (x - startX) / TERRAIN_STEP;
    const i = clampInt(Math.floor(fIdx), 0, points.length - 2);
    const t = clamp(fIdx - i, 0, 1);
    const pA = points[i];
    const pB = points[i + 1];
    const y = lerp(pA.y, pB.y, t);
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      y,
      nx: dy / len,
      ny: -dx / len,
      surface: pA.surface,
    };
  }

  function sampleDriveableY(x: number): number {
    for (const b of bridges) {
      if (x >= b.x1 && x <= b.x2) {
        const u = (x - b.x1) / (b.x2 - b.x1);
        return lerp(b.leftY, b.rightY, u);
      }
    }
    return sampleGround(x).y;
  }

  // Trail rocks distributed across the wider 3D road so steering around them is active and rewarding
  const boulderSpacing = Math.max(320, 680 - level * 42);
  let boulderId = 0;
  for (let bx = 920; bx < finishX - 350; bx += boulderSpacing * (0.72 + rand() * 0.56)) {
    if (isInsideFeature(bx)) continue;
    const g = sampleGround(bx);
    if (g.surface === 'chasm' || g.surface === 'mud') continue;
    // Compact off-road trail stones (radius 7.5–12.5 px) distributed across lanes [-4.2, +4.2]
    const r = lerp(7.5, 11.2 + diff * 2.2, rand());
    boulders.push({
      id: boulderId++,
      x: bx,
      y: g.y - r,
      vx: 0,
      vy: 0,
      r,
      angle: rand() * Math.PI * 2,
      omega: 0,
      mass: r * 1.1,
      zOffset: (rand() - 0.5) * 8.4,
    });
  }

  // Fuel jerrycans (generous placement across varied lanes on the wider road)
  const pickups: Pickup[] = [];
  let pickupId = 0;
  const baseFuelGap = Math.min(245, 165 + (level - 1) * 8) * PX_PER_METER;
  let nextFuelX = Math.min(200, 150 + (level - 1) * 7) * PX_PER_METER;
  while (nextFuelX < finishX - 180) {
    let fx = nextFuelX + (rand() - 0.5) * 130;
    for (const c of chasmZones) {
      if (fx > c.x1 - 30 && fx < c.x2 + 30) {
        fx = c.x2 + 95;
      }
    }
    const onBridge = bridges.some((b) => fx >= b.x1 - 24 && fx <= b.x2 + 24);
    const fy = sampleDriveableY(fx) - 34;
    pickups.push({
      id: pickupId++,
      type: 'fuel',
      value: 0,
      x: fx,
      y: fy,
      zOffset: (rand() - 0.5) * (onBridge ? 3.2 : 6.0),
      collected: false,
      bobPhase: rand() * Math.PI * 2,
    });
    nextFuelX += baseFuelGap * (0.93 + rand() * 0.14);
  }

  // Jump arc coins over chasms
  for (const c of chasmZones) {
    const mid = (c.x1 + c.x2) * 0.5;
    const span = c.x2 - c.x1;
    const arcLaneZ = (rand() - 0.5) * 3.8;
    for (let k = -2; k <= 2; k++) {
      const u = k / 2;
      const cx = mid + u * (span * 0.45);
      const cy = c.lipY - 78 + u * u * 42;
      pickups.push({
        id: pickupId++,
        type: 'coin',
        value: k === 0 ? 100 : 25,
        x: cx,
        y: cy,
        zOffset: arcLaneZ,
        collected: false,
        bobPhase: (k + 2) * 0.45,
      });
    }
  }

  // Gold coin trails curving gracefully across the wider trail lanes
  let coinCursor = 420;
  while (coinCursor < finishX - 240) {
    const count = 3 + Math.floor(rand() * 4);
    const isHighValue = rand() < 0.25 + diff * 0.2;
    const val = isHighValue ? (rand() < 0.35 ? 100 : 25) : 5;
    const startLaneZ = (rand() - 0.5) * 6.8;
    const laneDrift = (rand() - 0.5) * 2.4;
    for (let k = 0; k < count; k++) {
      const cx = coinCursor + k * 54;
      if (cx > finishX - 160) break;
      const inChasm = chasmZones.some((c) => cx > c.x1 - 15 && cx < c.x2 + 15);
      if (inChasm) continue;
      const onBridge = bridges.some((b) => cx >= b.x1 - 24 && cx <= b.x2 + 24);
      const cy = sampleDriveableY(cx) - 30;
      const rawZ = startLaneZ + (k / Math.max(1, count - 1)) * laneDrift;
      const cz = clamp(rawZ, onBridge ? -2.0 : -4.0, onBridge ? 2.0 : 4.0);
      const nearFuel = pickups.some((p) => p.type === 'fuel' && Math.hypot(p.x - cx, p.y - cy) < 52);
      if (!nearFuel) {
        pickups.push({
          id: pickupId++,
          type: 'coin',
          value: val,
          x: cx,
          y: cy,
          zOffset: cz,
          collected: false,
          bobPhase: k * 0.4,
        });
      }
    }
    coinCursor += lerp(360, 620, rand());
  }

  // Blue Nitro Canisters scattered strategically along the trail (recharges limited Nitro boost!)
  const nitroGap = (isRace ? 190 : 250) * PX_PER_METER;
  let nextNitroX = (isRace ? 140 : 185) * PX_PER_METER;
  while (nextNitroX < finishX - 240) {
    const nx = nextNitroX + (rand() - 0.5) * 160;
    const inChasm = chasmZones.some((c) => nx > c.x1 - 24 && nx < c.x2 + 24);
    if (!inChasm) {
      const onBridge = bridges.some((b) => nx >= b.x1 - 24 && nx <= b.x2 + 24);
      const ny = sampleDriveableY(nx) - 34;
      const nearOther = pickups.some((p) => Math.hypot(p.x - nx, p.y - ny) < 58);
      if (!nearOther) {
        pickups.push({
          id: pickupId++,
          type: 'nitro',
          value: 45,
          x: nx,
          y: ny,
          zOffset: (rand() - 0.5) * (onBridge ? 3.0 : 6.4),
          collected: false,
          bobPhase: rand() * Math.PI * 2,
        });
      }
    }
    nextNitroX += nitroGap * (0.9 + rand() * 0.25);
  }

  // Distance signs every 100m
  for (let m = 100; m < lengthMeters; m += 100) {
    const sx = m * PX_PER_METER;
    const inGap =
      chasmZones.some((c) => sx > c.x1 - 20 && sx < c.x2 + 20) ||
      bridges.some((b) => sx > b.x1 - 20 && sx < b.x2 + 20);
    if (!inGap) {
      signs.push({ x: sx, y: sampleGround(sx).y, label: `${m}m` });
    }
  }

  return {
    level,
    mode,
    biome: getBiomeForLevel(level),
    lengthMeters,
    finishX,
    startX,
    points,
    bridges,
    boulders,
    mudZones,
    chasmZones,
    pickups,
    signs,
    sampleGround,
    idxAt,
  };
}

export function createTruck(world: LevelWorld, upgrades: Upgrades, vehicle?: VehicleSpec): TruckState {
  const spec = vehicle || VEHICLES[0];
  const spawnX = 90;
  const groundY = world.sampleGround(spawnX).y;

  const engLvl = upgrades.engine;
  const suspLvl = upgrades.suspension;
  const tireLvl = upgrades.tires;
  const fuelLvl = upgrades.fuel;

  // Extended fuel capacity scaled by vehicle spec
  const maxFuel = (74 + (fuelLvl - 1) * 11) * spec.fuelMult;
  const maxNitro = 100 * spec.nitroMult;
  const wheelRadius = (22 + (tireLvl - 1) * 0.32) * spec.wheelRadiusScale;

  return {
    x: spawnX,
    y: groundY - 56,
    vx: 0,
    vy: 0,
    angle: 0,
    omega: 0,
    mass: 5.2,
    invMass: 1 / 5.2,
    inertia: 9600,
    invInertia: 1 / 9600,

    wheelBaseHalf: 45,
    anchorY: 7,
    wheelRadius,

    engineTorque: (2720 + (engLvl - 1) * 290) * spec.torqueMult,
    maxWheelSpeed: (520 + (engLvl - 1) * 52) * spec.speedMult,
    springK: (420 + (suspLvl - 1) * 42) * spec.suspMult,
    springDamp: (42 + (suspLvl - 1) * 4.6) * spec.suspMult,
    tireGrip: (1.75 + (tireLvl - 1) * 0.16) * spec.gripMult,
    airTorque: 2.25 + (suspLvl - 1) * 0.16,

    fuel: maxFuel,
    maxFuel,
    nitro: maxNitro,
    maxNitro,
    nitroActive: false,
    nitroCooldown: 0,
    outOfFuelTimer: 0,
    lowFuelBeepTimer: 0,

    wheels: [
      {
        localX: -45,
        localY: 7,
        restExt: 31,
        minExt: 11,
        maxExt: 45,
        ext: 29,
        extVel: 0,
        angle: 0,
        omega: 0,
        wx: spawnX - 45,
        wy: groundY - wheelRadius,
        grounded: false,
        inMud: false,
        mudCoat: 0,
        normalForce: 0,
        slip: 0,
        contactX: 0,
        contactY: 0,
        nx: 0,
        ny: -1,
      },
      {
        localX: 45,
        localY: 7,
        restExt: 31,
        minExt: 11,
        maxExt: 45,
        ext: 29,
        extVel: 0,
        angle: 0,
        omega: 0,
        wx: spawnX + 45,
        wy: groundY - wheelRadius,
        grounded: false,
        inMud: false,
        mudCoat: 0,
        normalForce: 0,
        slip: 0,
        contactX: 0,
        contactY: 0,
        nx: 0,
        ny: -1,
      },
    ],

    rpm: 0.15,
    speedKmh: 0,
    throttleSmooth: 0,
    brakeSmooth: 0,
    z: 0,
    vz: 0,
    steer: 0,
    yaw: 0,
    roll: 0,
    airTime: 0,
    airRotationAccum: 0,
    headBob: 0,
    headBobVel: 0,
    crashed: false,
    crashReason: '',
    maxXReached: spawnX,
  };
}

function closestPointOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-6) return { x: ax, y: ay, t: 0 };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t, t };
}

function applyChassisImpulse(truck: TruckState, ix: number, iy: number, rx: number, ry: number): void {
  truck.vx += ix * truck.invMass;
  truck.vy += iy * truck.invMass;
  truck.omega += (rx * iy - ry * ix) * truck.invInertia;
}

export interface StepCallbacks {
  onCrashPoint: (px: number, py: number) => void;
  onStunt: (label: string, bonus: number) => void;
}

export interface StepResult {
  strongImpact: number;
  gas: boolean;
  brake: boolean;
  hasFuel: boolean;
  nitroActive: boolean;
  nitroStarted: boolean;
}

export function stepPhysics(
  dt: number,
  world: LevelWorld,
  truck: TruckState,
  input: { gas: boolean; brake: boolean; steer: number; nitro?: boolean },
  callbacks: StepCallbacks
): StepResult {
  const SUBSTEPS = 6;
  const h = dt / SUBSTEPS;

  // Slower, longer-lasting fuel burn (even more forgiving in Rally Race mode so focus stays on racing!)
  const levelFuelDrain = (world.mode === 'RACE' ? 0.55 : 1.0) + (world.level - 1) * 0.05;
  const activeThrottle = (input.gas || input.brake || truck.nitroActive) && truck.fuel > 0 && !truck.crashed;
  if (!truck.crashed && truck.fuel > 0) {
    const drain = (activeThrottle ? 1.05 : 0.24) * levelFuelDrain;
    truck.fuel = Math.max(0, truck.fuel - drain * dt);
  }

  const hasFuel = truck.fuel > 0;
  const wantNitro = Boolean(input.nitro) && hasFuel && !truck.crashed;
  const wasNitro = truck.nitroActive;

  // Limited-use Nitro (Супер газ): requires cooldown = 0 AND >=35% charge to ignite, triggers 4.5s cooldown after burst!
  if (truck.nitroCooldown > 0) {
    truck.nitroCooldown = Math.max(0, truck.nitroCooldown - dt);
  }
  const minIgniteCharge = truck.maxNitro * 0.35;
  if (wantNitro && truck.nitroCooldown <= 0 && (wasNitro ? truck.nitro > 0.5 : truck.nitro >= minIgniteCharge)) {
    truck.nitroActive = true;
    truck.nitro = Math.max(0, truck.nitro - 36 * dt);
    if (truck.nitro <= 0.5) {
      truck.nitro = 0;
      truck.nitroActive = false;
      truck.nitroCooldown = 4.8; // Lockout cooldown after full burn so it cannot be spammed!
    }
  } else {
    if (wasNitro) {
      truck.nitroCooldown = Math.max(truck.nitroCooldown, 3.6); // Mandatory cooldown between nitro bursts
    }
    truck.nitroActive = false;
    // Slow recharge only while driving (cannot instantly refill)
    if (!truck.crashed && hasFuel && truck.nitro < truck.maxNitro) {
      const rechargeRate = Math.abs(truck.vx) > 60 ? 6.8 : 2.2;
      truck.nitro = Math.min(truck.maxNitro, truck.nitro + rechargeRate * dt);
    }
  }
  const nitroStarted = !wasNitro && truck.nitroActive;

  const gas = hasFuel && (input.gas || truck.nitroActive) && !truck.crashed;
  const brake = hasFuel && input.brake && !truck.nitroActive && !truck.crashed;
  const targetSteer = truck.crashed ? 0 : clamp(input.steer, -1, 1);

  // Smooth acceleration/brake throttle ramps & steering wheel damping
  truck.throttleSmooth = lerp(truck.throttleSmooth, gas ? 1 : 0, clamp(dt * (truck.nitroActive ? 14 : 7.5), 0, 1));
  truck.brakeSmooth = lerp(truck.brakeSmooth, brake ? 1 : 0, clamp(dt * 9.0, 0, 1));
  truck.steer = lerp(truck.steer, targetSteer, clamp(dt * 12, 0, 1));

  let strongImpact = 0;

  for (let step = 0; step < SUBSTEPS; step++) {
    // 1. Update Wooden Log Bridges
    for (const b of world.bridges) {
      if (Math.abs(truck.x - (b.x1 + b.x2) * 0.5) > 900) continue;
      const nodes = b.nodes;
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        const neighborAvgY = (nodes[i - 1].y + nodes[i + 1].y) * 0.5;
        const edgeDist = Math.min(i, nodes.length - 1 - i);
        const edgeSupport = edgeDist === 1 ? 85 : 22;
        const fTension = (neighborAvgY - n.y) * 580 + (n.baseY - n.y) * edgeSupport;
        n.vy += (fTension + 20) * h;
        n.vy *= Math.pow(0.16, h);
      }
      for (let i = 1; i < nodes.length - 1; i++) {
        const n = nodes[i];
        n.y += n.vy * h;
        n.y = clamp(n.y, n.baseY - 14, n.baseY + 52);
      }
    }

    // 2. Update Smaller Dynamic Road Rocks
    for (const rock of world.boulders) {
      if (Math.abs(rock.x - truck.x) > 850) continue;
      rock.vy += GRAVITY * h;
      rock.x += rock.vx * h;
      rock.y += rock.vy * h;
      rock.angle += rock.omega * h;

      const iMin = world.idxAt(rock.x - rock.r - TERRAIN_STEP);
      const iMax = Math.min(world.points.length - 2, world.idxAt(rock.x + rock.r + TERRAIN_STEP));
      for (let i = iMin; i <= iMax; i++) {
        const pA = world.points[i];
        const pB = world.points[i + 1];
        const cp = closestPointOnSegment(rock.x, rock.y, pA.x, pA.y, pB.x, pB.y);
        const dx = rock.x - cp.x;
        const dy = rock.y - cp.y;
        const dist = Math.hypot(dx, dy);
        if (dist < rock.r && dist > 1e-4) {
          let nx = dx / dist;
          let ny = dy / dist;
          if (ny > 0.35) {
            const segDx = pB.x - pA.x;
            const segDy = pB.y - pA.y;
            const segLen = Math.hypot(segDx, segDy) || 1;
            nx = segDy / segLen;
            ny = -segDx / segLen;
          }
          const pen = rock.r - dist;
          rock.x += nx * pen * 0.9;
          rock.y += ny * pen * 0.9;
          const vn = rock.vx * nx + rock.vy * ny;
          if (vn < 0) {
            rock.vx -= nx * vn * 1.12;
            rock.vy -= ny * vn * 1.12;
          }
          const tx = -ny;
          const ty = nx;
          const vt = rock.vx * tx + rock.vy * ty;
          rock.vx -= tx * vt * 0.14;
          rock.vy -= ty * vt * 0.14;
          rock.omega = (vt / rock.r) * 0.8;
        }
      }
      rock.vx *= Math.pow(0.55, h);
      rock.omega *= Math.pow(0.55, h);
    }

    // 3. Chassis Gravity, Linear Drag & Strong Angular Damping (rotational stability)
    truck.vy += GRAVITY * h;
    truck.vx *= Math.pow(0.96, h);
    truck.vy *= Math.pow(0.985, h);
    truck.omega *= Math.pow(0.24, h);

    const cosA = Math.cos(truck.angle);
    const sinA = Math.sin(truck.angle);
    const downX = -sinA;
    const downY = cosA;

    let groundedCount = 0;

    // 4. Wheel Suspension & Terrain/Bridge/Rock Collisions
    for (let wi = 0; wi < 2; wi++) {
      const w = truck.wheels[wi];
      const prevExt = w.ext;

      const anchorRX = w.localX * cosA - w.localY * sinA;
      const anchorRY = w.localX * sinA + w.localY * cosA;
      const ax = truck.x + anchorRX;
      const ay = truck.y + anchorRY;

      const springRelax = (w.restExt - w.ext) * 210 - w.extVel * 26;
      w.extVel += springRelax * h;
      w.ext += w.extVel * h;
      w.ext = clamp(w.ext, w.minExt, w.maxExt);

      let wx = ax + downX * w.ext;
      let wy = ay + downY * w.ext;

      let bestPen = 0;
      let bestNx = 0;
      let bestNy = -1;
      let contactSurface: SurfaceType | 'wood' = 'grass';
      let hitBridgeNodeA: Bridge['nodes'][number] | null = null;
      let hitBridgeNodeB: Bridge['nodes'][number] | null = null;
      let hitBridgeT = 0;
      let hitRock: Boulder | null = null;

      // Check if wheel is driving above a wooden bridge span so under-bridge ravine walls never snag it
      let overBridgeDeck = false;
      for (const b of world.bridges) {
        if (wx > b.x1 + 4 && wx < b.x2 - 4) {
          const u = (wx - b.x1) / Math.max(1, b.x2 - b.x1);
          const deckY = lerp(b.leftY, b.rightY, u);
          if (wy < deckY + 56) {
            overBridgeDeck = true;
            break;
          }
        }
      }

      // Terrain segments (finite-segment collision: no phantom half-plane walls past segment endpoints!)
      const iMin = world.idxAt(wx - truck.wheelRadius - TERRAIN_STEP);
      const iMax = Math.min(world.points.length - 2, world.idxAt(wx + truck.wheelRadius + TERRAIN_STEP));
      for (let i = iMin; i <= iMax; i++) {
        const pA = world.points[i];
        const pB = world.points[i + 1];
        if (overBridgeDeck) {
          const segMidX = (pA.x + pB.x) * 0.5;
          if (world.bridges.some((b) => segMidX > b.x1 + 2 && segMidX < b.x2 - 2)) {
            continue;
          }
        }

        const cp = closestPointOnSegment(wx, wy, pA.x, pA.y, pB.x, pB.y);
        const segDx = pB.x - pA.x;
        const segDy = pB.y - pA.y;
        const segLen = Math.hypot(segDx, segDy) || 1;
        const segNx = segDy / segLen;
        const segNy = -segDx / segLen;

        const dx = wx - cp.x;
        const dy = wy - cp.y;
        const dist = Math.hypot(dx, dy);
        const side = dx * segNx + dy * segNy;
        const withinSpan = wx >= pA.x && wx <= pB.x;

        let pen = 0;
        let nx = segNx;
        let ny = segNy;
        if (dist < truck.wheelRadius) {
          if (side <= 0) {
            pen = truck.wheelRadius - side;
          } else if (dist > 1e-4) {
            pen = truck.wheelRadius - dist;
            nx = dx / dist;
            ny = dy / dist;
          }
        } else if (withinSpan && side <= 0) {
          // Deep tunneling recovery ONLY when wheel center is directly below this exact segment
          pen = truck.wheelRadius - side;
        } else {
          continue;
        }

        if (pen > bestPen) {
          bestPen = pen;
          bestNx = nx;
          bestNy = ny;
          contactSurface = pA.surface;
          hitBridgeNodeA = null;
          hitRock = null;
        }
      }

      // Wooden bridges (finite-segment collision)
      for (const b of world.bridges) {
        if (wx < b.x1 - truck.wheelRadius || wx > b.x2 + truck.wheelRadius) continue;
        const nodes = b.nodes;
        for (let i = 0; i < nodes.length - 1; i++) {
          const nA = nodes[i];
          const nB = nodes[i + 1];
          if (wx + truck.wheelRadius < Math.min(nA.x, nB.x) || wx - truck.wheelRadius > Math.max(nA.x, nB.x)) continue;
          const cp = closestPointOnSegment(wx, wy, nA.x, nA.y, nB.x, nB.y);
          const segDx = nB.x - nA.x;
          const segDy = nB.y - nA.y;
          const segLen = Math.hypot(segDx, segDy) || 1;
          const segNx = segDy / segLen;
          const segNy = -segDx / segLen;
          const dx = wx - cp.x;
          const dy = wy - cp.y;
          const side = dx * segNx + dy * segNy;
          const dist = Math.hypot(dx, dy);
          const withinSpan = wx >= Math.min(nA.x, nB.x) && wx <= Math.max(nA.x, nB.x);

          if (side <= -28) continue;

          let pen = 0;
          let nx = segNx;
          let ny = segNy;
          if (dist < truck.wheelRadius) {
            if (side <= 0) {
              pen = truck.wheelRadius - side;
            } else if (dist > 1e-4) {
              pen = truck.wheelRadius - dist;
              nx = dx / dist;
              ny = dy / dist;
            }
          } else if (withinSpan && side <= 0) {
            pen = truck.wheelRadius - side;
          } else {
            continue;
          }

          if (pen > bestPen) {
            bestPen = pen;
            bestNx = nx;
            bestNy = ny;
            contactSurface = 'wood';
            hitBridgeNodeA = nA;
            hitBridgeNodeB = nB;
            hitBridgeT = cp.t;
            hitRock = null;
          }
        }
      }

      // Small trail rocks (Z-aware: steering left/right dodges them; rolling over gives a realistic soft bump)
      for (const rock of world.boulders) {
        if (Math.abs(truck.z - rock.zOffset) > 1.38) continue;
        const dx = wx - rock.x;
        const dy = wy - rock.y;
        const minDist = truck.wheelRadius + rock.r;
        if (Math.abs(dx) > minDist || Math.abs(dy) > minDist) continue;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist && dist > 1e-4) {
          const pen = (minDist - dist) * 0.45;
          if (pen > bestPen) {
            bestPen = pen;
            // Bias normal mostly upward so tiny pebbles nudge suspension instead of acting like brick walls
            const rnx = (dx / dist) * 0.42;
            const rny = Math.min(-0.85, dy / dist);
            const rLen = Math.hypot(rnx, rny) || 1;
            bestNx = rnx / rLen;
            bestNy = rny / rLen;
            contactSurface = 'rock';
            hitRock = rock;
            hitBridgeNodeA = null;
          }
        }
      }

      w.grounded = bestPen > 0;
      w.inMud = w.grounded && contactSurface === 'mud';
      w.normalForce = 0;

      if (w.grounded) {
        groundedCount++;
        const align = -(bestNx * downX + bestNy * downY);
        const strutCompress = bestPen * clamp(align, 0.35, 1.0);
        const targetExt = w.ext - strutCompress;

        if (targetExt < w.minExt) {
          const overflow = w.minExt - targetExt;
          w.ext = w.minExt;
          truck.x += bestNx * overflow * 0.82;
          truck.y += bestNy * overflow * 0.82;
        } else {
          w.ext = targetExt;
        }

        w.extVel = (w.ext - prevExt) / h;

        wx = ax + downX * w.ext;
        wy = ay + downY * w.ext;

        const rx = wx - truck.x;
        const ry = wy - truck.y;

        const hubVx = truck.vx - truck.omega * ry;
        const hubVy = truck.vy + truck.omega * rx;
        const vn = hubVx * bestNx + hubVy * bestNy;

        if (vn < -180) {
          strongImpact = Math.max(strongImpact, (-vn - 180) / 360);
        }

        const compression = Math.max(0, w.restExt - w.ext);
        const springForce = compression * truck.springK;
        const dampForce = -vn * truck.springDamp;
        const totalNormalForce = Math.max(0, springForce + dampForce);
        w.normalForce = totalNormalForce;

        const nImpulse = totalNormalForce * h;
        applyChassisImpulse(truck, bestNx * nImpulse, bestNy * nImpulse, rx, ry);

        if (!hitRock && w.ext <= w.minExt + 0.5 && vn < 0) {
          const rCrossN = rx * bestNy - ry * bestNx;
          const effMass = truck.invMass + rCrossN * rCrossN * truck.invInertia;
          const jBump = -(1.05 * vn) / effMass;
          applyChassisImpulse(truck, bestNx * jBump, bestNy * jBump, rx, ry);
        }

        if (hitBridgeNodeA && hitBridgeNodeB) {
          const bridgePush = Math.min(280, totalNormalForce * 0.048) * h;
          if (!hitBridgeNodeA.pinned) hitBridgeNodeA.vy += bridgePush * (1 - hitBridgeT);
          if (!hitBridgeNodeB.pinned) hitBridgeNodeB.vy += bridgePush * hitBridgeT;
        }

        if (hitRock) {
          // Small stones kick and roll easily under the big 4x4 tires
          const rockPush = Math.min(360, totalNormalForce * 0.04 + Math.abs(hubVx) * 0.72) * h;
          hitRock.vx -= bestNx * rockPush * 1.8;
          hitRock.vy -= bestNy * rockPush * 0.5;
          hitRock.omega -= bestNx * rockPush * 0.09;
        }

        const tx = -bestNy;
        const ty = bestNx;
        const vt = hubVx * tx + hubVy * ty;

        let surfMu = truck.tireGrip;
        let rollDrag = 0.28;
        if (contactSurface === 'mud') {
          surfMu *= 0.42;
          rollDrag = 3.2;
          w.mudCoat = Math.min(1, w.mudCoat + h * 1.8);
        } else if (contactSurface === 'wood') {
          surfMu *= 0.96;
          w.mudCoat = Math.max(0, w.mudCoat - h * 0.35);
        } else {
          w.mudCoat = Math.max(0, w.mudCoat - h * 0.25);
        }

        const bias = wi === 0 ? 0.52 : 0.48;
        let driveForce = 0;
        const nitroTorqueBoost = truck.nitroActive ? 1.72 : 1.0;
        const nitroSpeedBoost = truck.nitroActive ? 1.42 : 1.0;

        if (truck.throttleSmooth > 0.02) {
          const effMaxSpeed = truck.maxWheelSpeed * nitroSpeedBoost;
          const speedRatio = clamp(vt / effMaxSpeed, -0.4, 1.15);
          const torqueCurve = Math.max(0.22, 1.0 - Math.max(0, speedRatio) * 0.7);
          driveForce = truck.engineTorque * nitroTorqueBoost * bias * torqueCurve * truck.throttleSmooth;
        } else if (truck.brakeSmooth > 0.02) {
          if (vt > 18) {
            driveForce = -truck.engineTorque * 0.96 * bias * truck.brakeSmooth;
          } else {
            const revRatio = clamp(-vt / (truck.maxWheelSpeed * 0.5), 0, 1);
            driveForce = -truck.engineTorque * 0.62 * bias * (1 - revRatio * 0.7) * truck.brakeSmooth;
          }
        } else {
          // Firm rolling resistance & hill-hold friction so tires don't slide loosely on flat dirt
          driveForce = -vt * (1.6 + rollDrag * 3.0);
        }

        if (contactSurface === 'mud') {
          driveForce -= vt * 6.2;
        }

        // Strong dry-ground traction eliminates wheelspin ("букс") on flat & normal roads; only mud slips noticeably
        const dryFloor = contactSurface === 'mud' ? 420 : truck.nitroActive ? 3100 : 1850;
        const maxTraction = Math.max(dryFloor, totalNormalForce * surfMu * 1.75);
        const clampedForce = clamp(driveForce, -maxTraction, maxTraction);
        const rawSlip = Math.abs(driveForce) > maxTraction ? (Math.abs(driveForce) - maxTraction) / maxTraction : 0;
        const slipRatio = contactSurface === 'mud' ? clamp(rawSlip, 0, 1.2) : clamp(rawSlip * 0.35, 0, 0.35);
        w.slip = slipRatio;

        // Low CoM anti-squat application point keeps the 4x4 planted on climbs
        const tImpulse = clampedForce * h;
        applyChassisImpulse(truck, tx * tImpulse, ty * tImpulse, rx * 0.1, ry * 0.08);

        const targetOmega =
          vt / truck.wheelRadius + (w.inMud ? (gas ? slipRatio * 5.5 : brake ? -slipRatio * 3.5 : 0) : 0);
        w.omega = lerp(w.omega, targetOmega, 0.62);
        w.angle += w.omega * h;

        w.contactX = wx - bestNx * truck.wheelRadius;
        w.contactY = wy - bestNy * truck.wheelRadius;
        w.nx = bestNx;
        w.ny = bestNy;
      } else {
        w.slip = 0;
        w.mudCoat = Math.max(0, w.mudCoat - h * 0.08);
        if (gas) {
          w.omega = lerp(w.omega, truck.maxWheelSpeed / truck.wheelRadius, h * 5.5);
        } else if (brake) {
          w.omega = lerp(w.omega, -(truck.maxWheelSpeed * 0.5) / truck.wheelRadius, h * 6.5);
        } else {
          w.omega *= Math.pow(0.4, h);
        }
        w.angle += w.omega * h;
      }

      w.wx = wx;
      w.wy = wy;
    }

    // 5. Controlled Pitch Stabilization, Slope-Aware Torque & Mid-Air Self-Leveling
    const normAng = Math.atan2(Math.sin(truck.angle), Math.cos(truck.angle));
    if (groundedCount === 0) {
      // Controllable mid-air tilt + subtle natural leveling stabilization so jumps land cleanly
      if (gas) truck.omega -= truck.airTorque * h;
      if (brake) truck.omega += truck.airTorque * h;
      if (!gas && !brake) {
        truck.omega -= normAng * 1.8 * h;
      }
      // Extra rotational air resistance prevents wild uncontrollable spinning
      truck.omega *= Math.pow(0.42, h);
    } else {
      // Grounded driving: subtle controlled hood-lift on Gas & nose-dip on Brake
      // Tight slope guard keeps all 4 tires firmly planted on hills and crests
      if (gas) {
        const slopeGuard = clamp((normAng + 0.18) / 0.24, 0, 1);
        truck.omega -= 3.8 * truck.throttleSmooth * slopeGuard * h;
      }
      if (brake) {
        const brakeGuard = clamp((0.18 - normAng) / 0.24, 0, 1);
        truck.omega += 3.6 * truck.brakeSmooth * brakeGuard * h;
      }
    }

    // Hard angular velocity cap eliminates wild flipping on bumps and jumps
    truck.omega = clamp(truck.omega, -3.2, 3.2);

    // 6. Chassis Body & Driver Head Collision
    const bodyPoints = [
      { lx: -56, ly: 6, r: 9, isHead: false },
      { lx: 58, ly: 6, r: 9, isHead: false },
      { lx: 0, ly: 14, r: 10, isHead: false },
      { lx: -22, ly: -32, r: 10, isHead: false },
      { lx: 18, ly: -30, r: 10, isHead: false },
      { lx: -4, ly: -33, r: 11, isHead: true },
    ];

    for (const bp of bodyPoints) {
      const rx = bp.lx * cosA - bp.ly * sinA;
      const ry = bp.lx * sinA + bp.ly * cosA;
      const px = truck.x + rx;
      const py = truck.y + ry;

      const g = world.sampleGround(px);
      const pen = py + bp.r - g.y;
      if (pen > 0) {
        const pvx = truck.vx - truck.omega * ry;
        const pvy = truck.vy + truck.omega * rx;
        const vn = pvx * g.nx + pvy * g.ny;

        const absAngle = Math.abs(Math.atan2(Math.sin(truck.angle), Math.cos(truck.angle)));
        if (bp.isHead && !truck.crashed && (absAngle > 1.52 || (pen > 4 && vn < -150))) {
          truck.crashed = true;
          truck.crashReason = 'Driver Down';
          strongImpact = 1.0;
          callbacks.onCrashPoint(px, py);
        }

        truck.x += g.nx * pen * 0.72;
        truck.y += g.ny * pen * 0.72;
        if (vn < 0) {
          const rCrossN = rx * g.ny - ry * g.nx;
          const effMass = truck.invMass + rCrossN * rCrossN * truck.invInertia;
          const j = -(1.15 * vn) / effMass;
          applyChassisImpulse(truck, g.nx * j, g.ny * j, rx, ry);
          const tx = -g.ny;
          const ty = g.nx;
          const vt = pvx * tx + pvy * ty;
          const jf = (-vt * 0.12) / effMass;
          applyChassisImpulse(truck, tx * jf, ty * jf, rx, ry);
        }
      }

      if (bp.isHead && !truck.crashed) {
        for (const b of world.bridges) {
          if (px < b.x1 || px > b.x2) continue;
          const nodes = b.nodes;
          for (let i = 0; i < nodes.length - 1; i++) {
            if (px >= nodes[i].x && px <= nodes[i + 1].x) {
              const t = (px - nodes[i].x) / Math.max(1, nodes[i + 1].x - nodes[i].x);
              const by = lerp(nodes[i].y, nodes[i + 1].y, t);
              const absAngle = Math.abs(Math.atan2(Math.sin(truck.angle), Math.cos(truck.angle)));
              if (py + bp.r > by && py < by + 24 && absAngle > 1.55) {
                truck.crashed = true;
                truck.crashReason = 'Driver Down';
                strongImpact = 1.0;
                callbacks.onCrashPoint(px, py);
              }
            }
          }
        }
      }
    }

    // 7. Integrate Chassis
    truck.x += truck.vx * h;
    truck.y += truck.vy * h;
    truck.angle += truck.omega * h;

    if (truck.x < -120) {
      truck.x = -120;
      truck.vx = Math.max(0, truck.vx);
    }
  }

  // Head bob spring
  const targetBob = clamp(-truck.vx * 0.008, -4, 4);
  truck.headBobVel += ((targetBob - truck.headBob) * 110 - truck.headBobVel * 11) * dt;
  truck.headBob += truck.headBobVel * dt;

  // 3D Wide-Road Lateral Lane Steering Physics (steer left = -Z, steer right = +Z)
  const anyWheelGrounded = truck.wheels[0].grounded || truck.wheels[1].grounded;
  const onBridge = world.bridges.some((b) => truck.x >= b.x1 - 24 && truck.x <= b.x2 + 24);
  const maxLaneZ = onBridge ? 2.5 : 4.65;
  const steerSpeedFactor = clamp(Math.abs(truck.vx) / 135, 0.24, 1.48);
  const steerSign = truck.vx < -18 ? -1 : 1;
  const targetVz = anyWheelGrounded && !truck.crashed ? truck.steer * steerSign * 6.5 * steerSpeedFactor : truck.vz * 0.94;
  truck.vz = lerp(truck.vz, targetVz, clamp(dt * 9.5, 0, 1));
  truck.z = clamp(truck.z + truck.vz * dt, -maxLaneZ, maxLaneZ);
  if (Math.abs(truck.z) >= maxLaneZ - 0.01) {
    truck.vz *= 0.3;
  }
  const targetYaw = anyWheelGrounded ? -truck.steer * 0.28 * clamp(Math.abs(truck.vx) / 150, 0.28, 1.0) * steerSign : 0;
  const targetRoll = anyWheelGrounded ? -truck.steer * 0.16 * clamp(Math.abs(truck.vx) / 200, 0.18, 1.0) : 0;
  truck.yaw = lerp(truck.yaw, targetYaw, clamp(dt * 8.5, 0, 1));
  truck.roll = lerp(truck.roll, targetRoll, clamp(dt * 8.5, 0, 1));

  // Telemetry
  const forwardSpeedPx = Math.hypot(truck.vx, truck.vy);
  truck.speedKmh = Math.round(forwardSpeedPx * 0.19);
  const wheelAvgOmega = (Math.abs(truck.wheels[0].omega) + Math.abs(truck.wheels[1].omega)) * 0.5;
  const maxOmega = truck.maxWheelSpeed / truck.wheelRadius;
  const targetRpm = hasFuel
    ? clamp(0.14 + (wheelAvgOmega / maxOmega) * 0.72 + (gas ? 0.22 : 0), 0.12, 1.0)
    : 0;
  truck.rpm = lerp(truck.rpm, targetRpm, clamp(dt * 8, 0, 1));

  if (truck.x > truck.maxXReached) truck.maxXReached = truck.x;

  // Chasm fall detection
  if (!truck.crashed) {
    const groundAtTruck = world.sampleGround(truck.x);
    if (groundAtTruck.surface === 'chasm' && truck.y > groundAtTruck.y - 45) {
      truck.crashed = true;
      truck.crashReason = 'Fell into Chasm';
      strongImpact = 1.0;
    }
  }

  // Stunts (Air Time & Flips)
  const anyGrounded = truck.wheels[0].grounded || truck.wheels[1].grounded;
  if (!anyGrounded && !truck.crashed) {
    truck.airTime += dt;
    truck.airRotationAccum += truck.omega * dt;
  } else {
    if (truck.airTime > 1.15 && !truck.crashed) {
      const airBonus = Math.round((truck.airTime * 30) / 10) * 10;
      callbacks.onStunt(`AIR TIME +${airBonus}`, airBonus);
    }
    const fullFlips = Math.floor(Math.abs(truck.airRotationAccum) / (Math.PI * 1.72));
    if (fullFlips >= 1 && !truck.crashed) {
      const dirName = truck.airRotationAccum < 0 ? 'BACKFLIP' : 'FRONTFLIP';
      const bonus = fullFlips * 150;
      callbacks.onStunt(fullFlips > 1 ? `${fullFlips}X ${dirName} +${bonus}` : `${dirName} +${bonus}`, bonus);
    }
    truck.airTime = 0;
    truck.airRotationAccum = 0;
  }

  // Out of fuel stall
  if (!truck.crashed && truck.fuel <= 0) {
    if (Math.abs(truck.vx) < 28 && anyGrounded) {
      truck.outOfFuelTimer += dt;
      if (truck.outOfFuelTimer >= 2.2) {
        truck.crashed = true;
        truck.crashReason = 'Out of Fuel';
      }
    } else {
      truck.outOfFuelTimer = Math.max(0, truck.outOfFuelTimer - dt * 0.5);
    }
  }

  return { strongImpact, gas, brake, hasFuel, nitroActive: truck.nitroActive, nitroStarted };
}

/* ================= 10 STRONG AI RALLY RIVALS ================= */
const RIVAL_ROSTER: Array<{ name: string; vehicleId: VehicleId; paint: string; accent: string }> = [
  { name: 'Rustam V8', vehicleId: 'trophy', paint: '#dc2626', accent: '#111827' },
  { name: 'Timur Dakar', vehicleId: 'buggy', paint: '#facc15', accent: '#0f172a' },
  { name: 'Farhod G63', vehicleId: 'gclass', paint: '#0f172a', accent: '#ef4444' },
  { name: 'Aziz Raptor', vehicleId: 'raptor', paint: '#2563eb', accent: '#f8fafc' },
  { name: 'Daler Ridge', vehicleId: 'cruiser', paint: '#ea580c', accent: '#1e293b' },
  { name: 'Somon Storm', vehicleId: 'buggy', paint: '#10b981', accent: '#09090b' },
  { name: 'Behruz 4x4', vehicleId: 'gclass', paint: '#e2e8f0', accent: '#1e293b' },
  { name: 'Shohruh Baja', vehicleId: 'trophy', paint: '#7c3aed', accent: '#fbbf24' },
  { name: 'Jamshed Pro', vehicleId: 'raptor', paint: '#0891b2', accent: '#0f172a' },
  { name: 'Nazar Taiga', vehicleId: 'niva', paint: '#15803d', accent: '#f8fafc' },
];

export function createRivals(world: LevelWorld, level: number): RivalCar[] {
  const rand = mulberry32(level * 4099 + 1337);
  const rivals: RivalCar[] = [];
  const levelBoost = 1 + (level - 1) * 0.055;

  // Staggered 10-car championship grid across the wide 12.8m trail
  const laneSlots = [-4.1, -2.6, -1.1, 1.3, 2.8, 4.1, -3.5, -1.7, 1.8, 3.6];
  for (let i = 0; i < 10; i++) {
    const entry = RIVAL_ROSTER[i];
    const row = Math.floor(i / 2);
    const startX = 115 + row * 72 + (i % 2) * 32;
    const z = laneSlots[i];
    const g = world.sampleGround(startX);
    // Skill tiers from strong pack (0.94) up to elite podium bosses (1.14)
    const skillTier = 0.94 + (i / 9) * 0.2;

    rivals.push({
      id: i,
      name: entry.name,
      vehicleId: entry.vehicleId,
      paint: entry.paint,
      accent: entry.accent,
      x: startX,
      y: g.y - 48,
      z,
      vx: 0,
      vz: 0,
      angle: 0,
      yaw: 0,
      roll: 0,
      steer: 0,
      wheelAngle: 0,
      baseSpeed: (445 + (i % 4) * 24) * skillTier * levelBoost,
      skillTier,
      targetLaneZ: z,
      laneTimer: 0.9 + rand() * 1.6,
      nitroFuel: 75 + rand() * 25,
      nitroActive: false,
      nitroCooldown: 2.0 + rand() * 3.5,
      finished: false,
      finishTime: 0,
    });
  }
  return rivals;
}

export function stepRivals(
  dt: number,
  world: LevelWorld,
  rivals: RivalCar[],
  player: TruckState,
  raceTime: number
): void {
  const maxLaneZ = 4.55;

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const g = world.sampleGround(r.x);
    const slopeSin = clamp(-g.nx, -0.65, 0.65); // positive uphill

    // Smart AI Nitro Management (limited bursts with cooldown just like the player!)
    if (r.nitroCooldown > 0) {
      r.nitroCooldown = Math.max(0, r.nitroCooldown - dt);
    }
    const behindPlayer = player.x - r.x;
    const wantAiNitro =
      !r.finished &&
      r.nitroCooldown <= 0 &&
      r.nitroFuel >= 40 &&
      (behindPlayer > 75 || slopeSin > 0.22 || (r.x > world.finishX * 0.78 && Math.abs(behindPlayer) < 280));

    if (r.nitroActive) {
      r.nitroFuel = Math.max(0, r.nitroFuel - 36 * dt);
      if (r.nitroFuel <= 2 || r.finished) {
        r.nitroActive = false;
        r.nitroCooldown = 5.2;
      }
    } else {
      if (wantAiNitro) {
        r.nitroActive = true;
      } else {
        r.nitroFuel = Math.min(100, r.nitroFuel + 7.2 * dt);
      }
    }

    // Competitive pace with natural rubber-banding so all 10 rivals stay fiercely challenging
    let rubberBand = 1.0;
    if (behindPlayer > 260) {
      rubberBand = 1.16; // Trailing rivals push hard to catch back up
    } else if (behindPlayer < -420) {
      rubberBand = 0.88; // Runaway leader stays catchable with skillful nitro & driving
    }

    const mudFactor = g.surface === 'mud' ? 0.64 : 1.0;
    const hillFactor = 1.0 - slopeSin * 0.34;
    const nitroFactor = r.nitroActive ? 1.36 : 1.0;
    const targetVx = r.finished
      ? Math.max(0, r.vx * 0.92)
      : clamp(r.baseSpeed * rubberBand * mudFactor * hillFactor * nitroFactor, 180, 740);

    const accelRate = r.nitroActive ? 4.4 : 2.35;
    r.vx = lerp(r.vx, targetVx, clamp(dt * accelRate, 0, 1));
    r.x += r.vx * dt;

    // Obstacle avoidance & tactical overtaking lane selection
    r.laneTimer -= dt;
    if (r.laneTimer <= 0) {
      r.laneTimer = 1.1 + ((r.id * 17 + Math.floor(raceTime * 3)) % 10) * 0.18;
      // Pick a clear lane avoiding rocks ahead
      let bestLane = r.targetLaneZ;
      for (const rock of world.boulders) {
        const dx = rock.x - r.x;
        if (dx > 0 && dx < 320 && Math.abs(rock.zOffset - r.z) < 1.8) {
          bestLane = rock.zOffset > 0 ? clamp(rock.zOffset - 2.6, -maxLaneZ, maxLaneZ) : clamp(rock.zOffset + 2.6, -maxLaneZ, maxLaneZ);
          break;
        }
      }
      // Subtle racing line drift
      if (bestLane === r.targetLaneZ) {
        const wave = Math.sin(raceTime * 0.55 + r.id * 1.7) * 3.8;
        bestLane = clamp(wave, -maxLaneZ, maxLaneZ);
      }
      r.targetLaneZ = bestLane;
    }

    // Avoid rival-to-rival overlap
    for (let j = 0; j < rivals.length; j++) {
      if (i === j) continue;
      const o = rivals[j];
      if (Math.abs(o.x - r.x) < 120 && Math.abs(o.z - r.z) < 2.2) {
        const push = r.z >= o.z ? 1 : -1;
        r.targetLaneZ = clamp(r.z + push * 1.9, -maxLaneZ, maxLaneZ);
      }
    }

    const zErr = clamp(r.targetLaneZ - r.z, -2.5, 2.5);
    r.steer = lerp(r.steer, clamp(zErr * 0.55, -1, 1), clamp(dt * 7, 0, 1));
    r.vz = lerp(r.vz, r.steer * 5.2, clamp(dt * 8, 0, 1));
    r.z = clamp(r.z + r.vz * dt, -maxLaneZ, maxLaneZ);

    // Terrain ground hugging + pitch/yaw/roll
    const gNow = world.sampleGround(r.x);
    const targetY = gNow.y - 48;
    r.y = lerp(r.y, targetY, clamp(dt * 18, 0, 1));
    const groundAngle = Math.atan2(gNow.nx, -gNow.ny);
    r.angle = lerp(r.angle, groundAngle, clamp(dt * 12, 0, 1));
    r.yaw = lerp(r.yaw, -r.steer * 0.22, clamp(dt * 8, 0, 1));
    r.roll = lerp(r.roll, -r.steer * 0.12, clamp(dt * 8, 0, 1));
    r.wheelAngle += (r.vx / 22) * dt;

    // Realistic soft door-to-door bump physics between player & rival
    const dxP = player.x - r.x;
    const dzP = player.z - r.z;
    if (Math.abs(dxP) < 92 && Math.abs(dzP) < 2.15 && !player.crashed) {
      const zPush = dzP >= 0 ? 1 : -1;
      const overlapZ = 2.15 - Math.abs(dzP);
      player.z = clamp(player.z + zPush * overlapZ * 0.45, -4.65, 4.65);
      r.z = clamp(r.z - zPush * overlapZ * 0.45, -maxLaneZ, maxLaneZ);
      player.vz += zPush * 1.8;
      r.vz -= zPush * 1.8;
      if (dxP < 0 && player.vx > r.vx) {
        // Rear-end bump slows player slightly and nudges rival forward
        const transfer = (player.vx - r.vx) * 0.28;
        player.vx -= transfer;
        r.vx += transfer * 0.65;
      }
    }

    if (!r.finished && r.x >= world.finishX) {
      r.finished = true;
      r.finishTime = raceTime;
    }
  }
}
