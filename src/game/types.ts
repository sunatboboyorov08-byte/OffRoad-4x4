export type SurfaceType = 'grass' | 'rock' | 'mud' | 'chasm';

export type GameState = 'TITLE' | 'PLAYING' | 'PAUSED' | 'LEVEL_COMPLETE' | 'GAME_OVER' | 'GARAGE';

export type GameMode = 'OFFROAD' | 'RACE';

export type CameraMode = 'SIDE_3D' | 'CHASE_3D' | 'ORBIT_3D' | 'ORBIT_360';

export type VehicleId = 'niva' | 'cruiser' | 'raptor' | 'gclass' | 'buggy' | 'trophy';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  tagline: string;
  bodyStyle: 'suv' | 'cruiser' | 'pickup' | 'gclass' | 'buggy' | 'trophy';
  price: number;
  paint: string;
  accent: string;
  trim: string;
  rimColor: string;
  torqueMult: number;
  speedMult: number;
  gripMult: number;
  suspMult: number;
  fuelMult: number;
  nitroMult: number;
  wheelRadiusScale: number;
  stats: { power: number; speed: number; grip: number; nitro: number }; // 0..100 UI bars
}

export interface Upgrades {
  engine: number;
  suspension: number;
  tires: number;
  fuel: number;
}

export interface SaveData {
  coins: number;
  currentLevel: number;
  bestLevel: number;
  raceLevel: number;
  bestRaceLevel: number;
  muted: boolean;
  selectedVehicle: VehicleId;
  unlockedVehicles: VehicleId[];
  upgrades: Upgrades;
}

export interface UpgradeDef {
  key: keyof Upgrades;
  name: string;
  desc: string;
  baseCost: number;
  costScale: number;
  statText: (lvl: number) => string;
}

export interface BiomePalette {
  name: string;
  skyTop: string;
  skyMid: string;
  skyBot: string;
  fogColor: string;
  sunColor: string;
  hemiSky: string;
  hemiGround: string;
  grassTop: string;
  grassSide: string;
  dirtRoad: string;
  rockColor: string;
  mudColor: string;
  pineColor: string;
  snowPeak: string;
  headlight: boolean;
}

export interface TerrainPoint {
  x: number;
  y: number;
  surface: SurfaceType;
}

export interface BridgeNode {
  x: number;
  y: number;
  baseY: number;
  vy: number;
  pinned: boolean;
}

export interface Bridge {
  x1: number;
  x2: number;
  leftY: number;
  rightY: number;
  nodes: BridgeNode[];
}

export interface Boulder {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
  omega: number;
  mass: number;
  zOffset: number;
}

export interface Pickup {
  id: number;
  type: 'coin' | 'fuel' | 'nitro';
  value: number;
  x: number;
  y: number;
  zOffset: number;
  collected: boolean;
  bobPhase: number;
}

export interface RivalCar {
  id: number;
  name: string;
  vehicleId: VehicleId;
  paint: string;
  accent: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
  yaw: number;
  roll: number;
  steer: number;
  wheelAngle: number;
  baseSpeed: number;
  skillTier: number;
  targetLaneZ: number;
  laneTimer: number;
  nitroFuel: number;
  nitroActive: boolean;
  nitroCooldown: number;
  finished: boolean;
  finishTime: number;
}

export interface ChasmZone {
  x1: number;
  x2: number;
  lipY: number;
}

export interface MudZone {
  x1: number;
  x2: number;
}

export interface SignProp {
  x: number;
  y: number;
  label: string;
}

export interface LevelWorld {
  level: number;
  mode: GameMode;
  biome: BiomePalette;
  lengthMeters: number;
  finishX: number;
  startX: number;
  points: TerrainPoint[];
  bridges: Bridge[];
  boulders: Boulder[];
  mudZones: MudZone[];
  chasmZones: ChasmZone[];
  pickups: Pickup[];
  signs: SignProp[];
  sampleGround: (x: number) => { y: number; nx: number; ny: number; surface: SurfaceType };
  idxAt: (x: number) => number;
}

export interface WheelState {
  localX: number;
  localY: number;
  restExt: number;
  minExt: number;
  maxExt: number;
  ext: number;
  extVel: number;
  angle: number;
  omega: number;
  wx: number;
  wy: number;
  grounded: boolean;
  inMud: boolean;
  mudCoat: number;
  normalForce: number;
  slip: number;
  contactX: number;
  contactY: number;
  nx: number;
  ny: number;
}

export interface TruckState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  mass: number;
  invMass: number;
  inertia: number;
  invInertia: number;
  wheelBaseHalf: number;
  anchorY: number;
  wheelRadius: number;
  engineTorque: number;
  maxWheelSpeed: number;
  springK: number;
  springDamp: number;
  tireGrip: number;
  airTorque: number;
  fuel: number;
  maxFuel: number;
  nitro: number;
  maxNitro: number;
  nitroActive: boolean;
  nitroCooldown: number;
  outOfFuelTimer: number;
  lowFuelBeepTimer: number;
  wheels: [WheelState, WheelState];
  rpm: number;
  speedKmh: number;
  throttleSmooth: number;
  brakeSmooth: number;
  z: number;
  vz: number;
  steer: number;
  yaw: number;
  roll: number;
  airTime: number;
  airRotationAccum: number;
  headBob: number;
  headBobVel: number;
  crashed: boolean;
  crashReason: string;
  maxXReached: number;
}

export interface HudSnapshot {
  fuelPct: number;
  fuelFrac: number;
  nitroPct: number;
  nitroActive: boolean;
  nitroCooldown: number;
  coins: number;
  runCoins: number;
  level: number;
  mode: GameMode;
  biomeName: string;
  distMeters: number;
  lengthMeters: number;
  speedKmh: number;
  rpm: number;
  racePosition: number;
  totalRacers: number;
  rivalProgress: number[];
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'cruiser',
    name: 'Land Cruiser 4x4',
    tagline: 'Balanced expedition SUV with full-time 4WD and heavy chassis stability.',
    bodyStyle: 'cruiser',
    price: 0,
    paint: '#d95b26',
    accent: '#1e293b',
    trim: '#cbd5e1',
    rimColor: '#e2e8f0',
    torqueMult: 1.0,
    speedMult: 1.0,
    gripMult: 1.04,
    suspMult: 1.04,
    fuelMult: 1.08,
    nitroMult: 1.0,
    wheelRadiusScale: 1.0,
    stats: { power: 68, speed: 68, grip: 76, nitro: 65 },
  },
  {
    id: 'niva',
    name: 'Niva Taiga 4x4',
    tagline: 'Nimble mountain legend — light frame, crisp steering, unbeatable rock traction.',
    bodyStyle: 'suv',
    price: 0,
    paint: '#2d6a4f',
    accent: '#111827',
    trim: '#e5e7eb',
    rimColor: '#cbd5e1',
    torqueMult: 0.96,
    speedMult: 1.03,
    gripMult: 1.1,
    suspMult: 1.06,
    fuelMult: 1.04,
    nitroMult: 1.02,
    wheelRadiusScale: 0.96,
    stats: { power: 64, speed: 72, grip: 82, nitro: 68 },
  },
  {
    id: 'raptor',
    name: 'Raptor Desert V6',
    tagline: 'Wide-track twin-cab desert pickup built for high-speed jumps and rally raids.',
    bodyStyle: 'pickup',
    price: 500,
    paint: '#1d4ed8',
    accent: '#0f172a',
    trim: '#94a3b8',
    rimColor: '#334155',
    torqueMult: 1.12,
    speedMult: 1.12,
    gripMult: 1.08,
    suspMult: 1.14,
    fuelMult: 1.05,
    nitroMult: 1.12,
    wheelRadiusScale: 1.06,
    stats: { power: 80, speed: 82, grip: 80, nitro: 78 },
  },
  {
    id: 'gclass',
    name: 'G-63 Mountain V8',
    tagline: 'Armored alpine twin-turbo V8 — crushing uphill torque and luxury steel presence.',
    bodyStyle: 'gclass',
    price: 1200,
    paint: '#1f2937',
    accent: '#dc2626',
    trim: '#f1f5f9',
    rimColor: '#f59e0b',
    torqueMult: 1.22,
    speedMult: 1.16,
    gripMult: 1.14,
    suspMult: 1.12,
    fuelMult: 1.1,
    nitroMult: 1.18,
    wheelRadiusScale: 1.05,
    stats: { power: 90, speed: 86, grip: 86, nitro: 84 },
  },
  {
    id: 'buggy',
    name: 'Dakar Raid Buggy',
    tagline: 'Tubular desert racer with razor-sharp steering and explosive rally acceleration.',
    bodyStyle: 'buggy',
    price: 2200,
    paint: '#eab308',
    accent: '#18181b',
    trim: '#f8fafc',
    rimColor: '#f59e0b',
    torqueMult: 1.24,
    speedMult: 1.26,
    gripMult: 1.16,
    suspMult: 1.24,
    fuelMult: 1.02,
    nitroMult: 1.28,
    wheelRadiusScale: 1.08,
    stats: { power: 88, speed: 96, grip: 90, nitro: 94 },
  },
  {
    id: 'trophy',
    name: 'Baja Trophy Titan',
    tagline: 'Unstoppable championship off-road monster with massive tires and twin-tank nitro.',
    bodyStyle: 'trophy',
    price: 3600,
    paint: '#b91c1c',
    accent: '#09090b',
    trim: '#fbbf24',
    rimColor: '#fbbf24',
    torqueMult: 1.34,
    speedMult: 1.28,
    gripMult: 1.24,
    suspMult: 1.28,
    fuelMult: 1.2,
    nitroMult: 1.35,
    wheelRadiusScale: 1.14,
    stats: { power: 98, speed: 98, grip: 96, nitro: 100 },
  },
];

export function getVehicleById(id: VehicleId): VehicleSpec {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}

export const STORAGE_KEY = 'steppe_ridge_4x4_save_v1';
export const PX_PER_METER = 18;
export const WORLD_SCALE = 1 / PX_PER_METER;
export const BASELINE_Y = 320;
export const TERRAIN_STEP = 28;
export const GRAVITY = 880;
export const MAX_UPGRADE_LEVEL = 10;

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    key: 'engine',
    name: 'Engine',
    desc: 'Higher horsepower, stronger wheelie torque, and steeper hill climbing.',
    baseCost: 150,
    costScale: 1.52,
    statText: (lvl) => `${Math.round(150 + (lvl - 1) * 28)} HP`,
  },
  {
    key: 'suspension',
    name: 'Suspension',
    desc: 'Better 3D coil absorption and damping over rocky ridges and jumps.',
    baseCost: 130,
    costScale: 1.48,
    statText: (lvl) => `${Math.round(52 + (lvl - 1) * 5.2)}% Damping`,
  },
  {
    key: 'tires',
    name: 'Tires',
    desc: 'Deep lug grip for muddy dips, rock climbs, and crisp braking.',
    baseCost: 140,
    costScale: 1.5,
    statText: (lvl) => `${(1.0 + (lvl - 1) * 0.14).toFixed(2)}x Grip`,
  },
  {
    key: 'fuel',
    name: 'Fuel Tank',
    desc: 'Expanded overland fuel tank for long high-altitude expeditions.',
    baseCost: 120,
    costScale: 1.46,
    statText: (lvl) => `${Math.round(72 + (lvl - 1) * 11)} L`,
  },
];

export const BIOMES: BiomePalette[] = [
  {
    name: 'Golden Steppe',
    skyTop: '#1d5da3',
    skyMid: '#72b5e4',
    skyBot: '#f5dfc0',
    fogColor: '#d9d8cc',
    sunColor: '#fff2cc',
    hemiSky: '#a8d5f7',
    hemiGround: '#6b5336',
    grassTop: '#6b9e4b',
    grassSide: '#557d3b',
    dirtRoad: '#8c6643',
    rockColor: '#6f7782',
    mudColor: '#3b2619',
    pineColor: '#2d5738',
    snowPeak: '#eef5fb',
    headlight: false,
  },
  {
    name: 'Alpine Foothills',
    skyTop: '#184b86',
    skyMid: '#5ca2d6',
    skyBot: '#d3eaf7',
    fogColor: '#c3dceb',
    sunColor: '#fff9eb',
    hemiSky: '#b7dff8',
    hemiGround: '#544a42',
    grassTop: '#4e8a55',
    grassSide: '#3a6a42',
    dirtRoad: '#786254',
    rockColor: '#687380',
    mudColor: '#36261d',
    pineColor: '#234a3c',
    snowPeak: '#f8fafc',
    headlight: false,
  },
  {
    name: 'Red Rock Steppe',
    skyTop: '#823424',
    skyMid: '#d67c47',
    skyBot: '#f7ca90',
    fogColor: '#e5b283',
    sunColor: '#ffebc2',
    hemiSky: '#f5c093',
    hemiGround: '#6b3724',
    grassTop: '#b57b3d',
    grassSide: '#965d2d',
    dirtRoad: '#964b2c',
    rockColor: '#915544',
    mudColor: '#4a2518',
    pineColor: '#596333',
    snowPeak: '#e8c2a5',
    headlight: false,
  },
  {
    name: 'Glacier Pass',
    skyTop: '#122640',
    skyMid: '#31577f',
    skyBot: '#9bbbd6',
    fogColor: '#8aa7c2',
    sunColor: '#e3f1ff',
    hemiSky: '#9bc2e6',
    hemiGround: '#3d4a57',
    grassTop: '#d7e6f2',
    grassSide: '#9eb6cc',
    dirtRoad: '#5c6b7a',
    rockColor: '#596978',
    mudColor: '#2d3740',
    pineColor: '#2b4d52',
    snowPeak: '#f1f6fa',
    headlight: true,
  },
  {
    name: 'Sunset Highlands',
    skyTop: '#24224a',
    skyMid: '#8a3e58',
    skyBot: '#f09a5b',
    fogColor: '#cf856b',
    sunColor: '#ffd996',
    hemiSky: '#eba186',
    hemiGround: '#4a302b',
    grassTop: '#7a7d3e',
    grassSide: '#5b5e2e',
    dirtRoad: '#704938',
    rockColor: '#695d66',
    mudColor: '#36231c',
    pineColor: '#324234',
    snowPeak: '#ddb0b8',
    headlight: true,
  },
];

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(v)));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function defaultSave(): SaveData {
  return {
    coins: 250,
    currentLevel: 1,
    bestLevel: 1,
    raceLevel: 1,
    bestRaceLevel: 1,
    muted: false,
    selectedVehicle: 'cruiser',
    unlockedVehicles: ['cruiser', 'niva'],
    upgrades: { engine: 1, suspension: 1, tires: 1, fuel: 1 },
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw);
    const validIds = new Set<VehicleId>(VEHICLES.map((v) => v.id));
    const parsedUnlocked: VehicleId[] = Array.isArray(parsed.unlockedVehicles)
      ? parsed.unlockedVehicles.filter((id: unknown): id is VehicleId => typeof id === 'string' && validIds.has(id as VehicleId))
      : [];
    const unlockedSet = new Set<VehicleId>(['cruiser', 'niva', ...parsedUnlocked]);
    const sel: VehicleId =
      typeof parsed.selectedVehicle === 'string' && unlockedSet.has(parsed.selectedVehicle as VehicleId)
        ? (parsed.selectedVehicle as VehicleId)
        : 'cruiser';

    return {
      coins: Math.max(0, Math.floor(Number(parsed.coins) || 0)),
      currentLevel: Math.max(1, Math.floor(Number(parsed.currentLevel) || 1)),
      bestLevel: Math.max(1, Math.floor(Number(parsed.bestLevel) || 1)),
      raceLevel: Math.max(1, Math.floor(Number(parsed.raceLevel) || 1)),
      bestRaceLevel: Math.max(1, Math.floor(Number(parsed.bestRaceLevel) || 1)),
      muted: Boolean(parsed.muted),
      selectedVehicle: sel,
      unlockedVehicles: Array.from(unlockedSet),
      upgrades: {
        engine: clampInt(parsed.upgrades?.engine || 1, 1, MAX_UPGRADE_LEVEL),
        suspension: clampInt(parsed.upgrades?.suspension || 1, 1, MAX_UPGRADE_LEVEL),
        tires: clampInt(parsed.upgrades?.tires || 1, 1, MAX_UPGRADE_LEVEL),
        fuel: clampInt(parsed.upgrades?.fuel || 1, 1, MAX_UPGRADE_LEVEL),
      },
    };
  } catch {
    return defaultSave();
  }
}

export function persistSave(save: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage errors
  }
}

export function getLevelDistanceMeters(lvl: number, mode: GameMode = 'OFFROAD'): number {
  if (mode === 'RACE') {
    return 1200 + (lvl - 1) * 350;
  }
  return 1000 + (lvl - 1) * 500;
}

export function getBiomeForLevel(lvl: number): BiomePalette {
  return BIOMES[(lvl - 1) % BIOMES.length];
}

export function getUpgradeCost(def: UpgradeDef, currentLvl: number): number {
  return Math.round((def.baseCost * Math.pow(def.costScale, currentLvl - 1)) / 10) * 10;
}

export function physToWorldX(px: number): number {
  return px * WORLD_SCALE;
}

export function physToWorldY(py: number): number {
  return (BASELINE_Y - py) * WORLD_SCALE;
}
