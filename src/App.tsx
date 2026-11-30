import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Camera,
  Orbit,
  Flame,
  Trophy,
  Mountain,
  Flag,
  Lock,
  Check,
} from 'lucide-react';
import { SoundEngine } from './game/audio';
import { createRivals, createTruck, generateLevelWorld, stepPhysics, stepRivals } from './game/physics';
import { Scene3D } from './game/scene3d';
import {
  CameraMode,
  GameMode,
  GameState,
  HudSnapshot,
  LevelWorld,
  MAX_UPGRADE_LEVEL,
  PX_PER_METER,
  RivalCar,
  SaveData,
  TruckState,
  UPGRADE_DEFS,
  VEHICLES,
  VehicleId,
  WORLD_SCALE,
  clamp,
  defaultSave,
  getLevelDistanceMeters,
  getUpgradeCost,
  getVehicleById,
  loadSave,
  persistSave,
  physToWorldX,
  physToWorldY,
} from './game/types';

interface ToastItem {
  id: number;
  text: string;
  danger: boolean;
}

interface LeaderboardEntry {
  name: string;
  isPlayer: boolean;
  progressPct: number;
  paint: string;
  finished: boolean;
  finishTime: number;
}

interface SummaryInfo {
  mode: GameMode;
  reason: string;
  distReached: number;
  lengthMeters: number;
  runCoins: number;
  stuntCoins: number;
  clearBonus: number;
  fuelBonus: number;
  clearedLevel: number;
  raceRank: number;
  raceTime: number;
  leaderboard: LeaderboardEntry[];
}

function formatOrdinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<Scene3D | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);

  const [save, setSave] = useState<SaveData>(() => loadSave());
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;

  const [gameMode, setGameMode] = useState<GameMode>('OFFROAD');
  const gameModeRef = useRef<GameMode>('OFFROAD');
  gameModeRef.current = gameMode;

  const [gameState, setGameState] = useState<GameState>('TITLE');
  const gameStateRef = useRef<GameState>('TITLE');
  gameStateRef.current = gameState;

  const [garageReturnState, setGarageReturnState] = useState<GameState>('TITLE');
  const [garageTab, setGarageTab] = useState<'CARS' | 'UPGRADES'>('CARS');
  const [cameraMode, setCameraMode] = useState<CameraMode>('CHASE_3D');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pedalPressed, setPedalPressed] = useState({ gas: false, brake: false, nitro: false });
  const [wheelAngleDeg, setWheelAngleDeg] = useState(0);
  const wheelElRef = useRef<HTMLDivElement | null>(null);
  const wheelPointerIdRef = useRef<number | null>(null);
  const wheelStartAngleRef = useRef(0);
  const wheelBaseDegRef = useRef(0);
  const [summary, setSummary] = useState<SummaryInfo>({
    mode: 'OFFROAD',
    reason: 'Driver Down',
    distReached: 0,
    lengthMeters: 1000,
    runCoins: 0,
    stuntCoins: 0,
    clearBonus: 0,
    fuelBonus: 0,
    clearedLevel: 1,
    raceRank: 1,
    raceTime: 0,
    leaderboard: [],
  });

  const [hud, setHud] = useState<HudSnapshot>({
    mode: 'OFFROAD',
    fuelPct: 100,
    fuelFrac: 1,
    nitroPct: 100,
    nitroActive: false,
    nitroCooldown: 0,
    coins: save.coins,
    runCoins: 0,
    level: save.currentLevel,
    biomeName: 'Golden Steppe',
    distMeters: 0,
    lengthMeters: getLevelDistanceMeters(save.currentLevel, 'OFFROAD'),
    speedKmh: 0,
    rpm: 0.15,
    racePosition: 1,
    totalRacers: 11,
    rivalProgress: [],
  });

  // Mutable simulation refs (never recreate WebGL on React renders)
  const worldRef = useRef<LevelWorld | null>(null);
  const truckRef = useRef<TruckState | null>(null);
  const rivalsRef = useRef<RivalCar[]>([]);
  const raceTimeRef = useRef(0);
  const runCoinsRef = useRef(0);
  const runStuntCoinsRef = useRef(0);
  const crashDelayRef = useRef(0);
  const victoryDelayRef = useRef(0);
  const exhaustTimerRef = useRef(0);
  const lastTrackPosRef = useRef<Array<{ x: number; z: number }>>([
    { x: -999, z: 0 },
    { x: -999, z: 0 },
  ]);
  const toastIdRef = useRef(0);

  const inputRef = useRef({
    keyGas: false,
    keyBrake: false,
    keyNitro: false,
    touchGas: false,
    touchBrake: false,
    touchNitro: false,
    keySteerLeft: false,
    keySteerRight: false,
    wheelSteer: 0, // -1 (left) to +1 (right)
    orbitLeft: false,
    orbitRight: false,
  });

  const gasPointersRef = useRef<Set<number>>(new Set());
  const brakePointersRef = useRef<Set<number>>(new Set());
  const nitroPointersRef = useRef<Set<number>>(new Set());

  const pushToast = useCallback((text: string, danger = false) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, danger }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 1450);
  }, []);

  const syncPedalVisuals = useCallback(() => {
    const inp = inputRef.current;
    setPedalPressed({
      gas: inp.keyGas || inp.touchGas,
      brake: inp.keyBrake || inp.touchBrake,
      nitro: inp.keyNitro || inp.touchNitro,
    });
  }, []);

  const clearInputs = useCallback(() => {
    inputRef.current.keyGas = false;
    inputRef.current.keyBrake = false;
    inputRef.current.keyNitro = false;
    inputRef.current.touchGas = false;
    inputRef.current.touchBrake = false;
    inputRef.current.touchNitro = false;
    inputRef.current.keySteerLeft = false;
    inputRef.current.keySteerRight = false;
    inputRef.current.wheelSteer = 0;
    inputRef.current.orbitLeft = false;
    inputRef.current.orbitRight = false;
    wheelPointerIdRef.current = null;
    gasPointersRef.current.clear();
    brakePointersRef.current.clear();
    nitroPointersRef.current.clear();
    setPedalPressed({ gas: false, brake: false, nitro: false });
    setWheelAngleDeg(0);
  }, []);

  const updateSaveData = useCallback((updater: (prev: SaveData) => SaveData) => {
    setSave((prev) => {
      const next = updater(prev);
      saveRef.current = next;
      persistSave(next);
      return next;
    });
  }, []);

  const loadStage = useCallback((levelNum: number, modeOverride?: GameMode) => {
    const mode = modeOverride ?? gameModeRef.current;
    const vehicle = getVehicleById(saveRef.current.selectedVehicle);
    const w = generateLevelWorld(levelNum, mode);
    const t = createTruck(w, saveRef.current.upgrades, vehicle);
    const rivals = mode === 'RACE' ? createRivals(w, levelNum) : [];

    worldRef.current = w;
    truckRef.current = t;
    rivalsRef.current = rivals;
    raceTimeRef.current = 0;
    runCoinsRef.current = 0;
    runStuntCoinsRef.current = 0;
    crashDelayRef.current = 0;
    victoryDelayRef.current = 0;
    exhaustTimerRef.current = 0;
    lastTrackPosRef.current = [
      { x: -999, z: 0 },
      { x: -999, z: 0 },
    ];

    sceneRef.current?.setPlayerVehicle(vehicle, saveRef.current.upgrades);
    sceneRef.current?.buildWorld(w, saveRef.current.upgrades, rivals);

    setHud({
      mode,
      fuelPct: 100,
      fuelFrac: 1,
      nitroPct: 100,
      nitroActive: false,
      nitroCooldown: 0,
      coins: saveRef.current.coins,
      runCoins: 0,
      level: w.level,
      biomeName: w.biome.name,
      distMeters: 0,
      lengthMeters: w.lengthMeters,
      speedKmh: 0,
      rpm: 0.15,
      racePosition: mode === 'RACE' ? 11 : 1,
      totalRacers: mode === 'RACE' ? rivals.length + 1 : 1,
      rivalProgress: rivals.map((r) => clamp((r.x - 90) / Math.max(1, w.finishX - 90), 0, 1)),
    });
  }, []);

  const transitionToState = useCallback(
    (nextState: GameState) => {
      gameStateRef.current = nextState;
      setGameState(nextState);
      if (nextState !== 'PLAYING') {
        clearInputs();
        soundRef.current?.updateEngine(false, 0, false, false);
      }
    },
    [clearInputs]
  );

  const handleSetCameraMode = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    sceneRef.current?.setCameraMode(mode);
  }, []);

  // Main WebGL mount + fixed-step physics + render loop (runs once)
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const sound = new SoundEngine();
    sound.setMuted(saveRef.current.muted);
    soundRef.current = sound;

    const scene3d = new Scene3D(mountEl);
    sceneRef.current = scene3d;

    loadStage(saveRef.current.currentLevel);

    const onResize = () => scene3d.resize();
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let accumulator = 0;
    let elapsedTotal = 0;
    let hudTimer = 0;
    const FIXED_DT = 1 / 60;

    const afterDraw = (cb: () => void) => {
      const gl = scene3d.renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tickPhysics = (dt: number) => {
      elapsedTotal += dt;
      const world = worldRef.current;
      const truck = truckRef.current;
      if (!world || !truck) return;

      const inp = inputRef.current;
      if (inp.orbitLeft) scene3d.nudgeOrbitYaw(-2.2 * dt);
      if (inp.orbitRight) scene3d.nudgeOrbitYaw(2.2 * dt);

      if (gameStateRef.current !== 'PLAYING') return;

      const prevCrashed = truck.crashed;
      const gas = inp.keyGas || inp.touchGas;
      const brake = inp.keyBrake || inp.touchBrake;
      const nitro = inp.keyNitro || inp.touchNitro;
      const keySteer = (inp.keySteerRight ? 1 : 0) - (inp.keySteerLeft ? 1 : 0);
      const steer = wheelPointerIdRef.current !== null ? inp.wheelSteer : keySteer !== 0 ? keySteer : inp.wheelSteer;

      // Auto-center virtual wheel smoothly when not dragging
      if (wheelPointerIdRef.current === null && keySteer === 0 && Math.abs(inp.wheelSteer) > 0.005) {
        inp.wheelSteer *= Math.pow(0.008, dt);
        if (Math.abs(inp.wheelSteer) < 0.01) inp.wheelSteer = 0;
      }

      const stepRes = stepPhysics(
        dt,
        world,
        truck,
        { gas, brake, steer, nitro },
        {
          onCrashPoint: (px, py) => {
            scene3d.spawnBurst(px, py, '#f87171', 18);
            scene3d.spawnBurst(px, py, '#fde047', 10);
          },
          onStunt: (label, bonus) => {
            runStuntCoinsRef.current += bonus;
            updateSaveData((prev) => ({ ...prev, coins: prev.coins + bonus }));
            sound.playStunt();
            pushToast(label, false);
          },
        }
      );

      if (stepRes.nitroStarted) {
        sound.playNitroBurst();
        pushToast('NITRO BOOST!');
      }

      // Advance 10 Strong AI Rivals in RACE mode + spawn rival trail dust
      if (world.mode === 'RACE' && rivalsRef.current.length > 0) {
        raceTimeRef.current += dt;
        stepRivals(dt, world, rivalsRef.current, truck, raceTimeRef.current);

        for (const r of rivalsRef.current) {
          if (Math.abs(r.x - truck.x) < 620 && r.vx > 80 && Math.random() < 0.14) {
            scene3d.spawnParticle(
              physToWorldX(r.x - 44),
              physToWorldY(r.y) - 1.35,
              r.z + (Math.random() - 0.5) * 2.2,
              r.vx * WORLD_SCALE * 0.12 - 1.8,
              1.1 + Math.random() * 1.2,
              (Math.random() - 0.5) * 1.4,
              r.nitroActive ? '#38bdf8' : '#c4aa84',
              r.nitroActive ? 0.85 : 0.72,
              r.nitroActive ? 0.28 : 0.55,
              r.nitroActive ? 0 : -0.6,
              r.nitroActive ? 0.5 : 1.8
            );
          }
        }
      }

      if (stepRes.strongImpact > 0.22 && !truck.crashed) {
        sound.playThud(stepRes.strongImpact);
      }

      if (!prevCrashed && truck.crashed) {
        sound.playCrash();
        pushToast(truck.crashReason.toUpperCase(), true);
      }

      // Low fuel periodic warning beep
      const fuelFrac = truck.fuel / truck.maxFuel;
      if (!truck.crashed && fuelFrac > 0 && fuelFrac < 0.22) {
        truck.lowFuelBeepTimer -= dt;
        if (truck.lowFuelBeepTimer <= 0) {
          truck.lowFuelBeepTimer = 1.25;
          sound.playLowFuelBeep();
        }
      }

      // Check coin, fuel & Nitro pickups (Z-aware across the wider 3D road!)
      const pickupRadius = 52;
      for (const item of world.pickups) {
        if (item.collected) continue;
        if (Math.abs(truck.z - item.zOffset) > 2.55) continue;
        const dC = Math.hypot(truck.x - item.x, truck.y - item.y);
        const d0 = Math.hypot(truck.wheels[0].wx - item.x, truck.wheels[0].wy - item.y);
        const d1 = Math.hypot(truck.wheels[1].wx - item.x, truck.wheels[1].wy - item.y);
        if (Math.min(dC, d0, d1) < pickupRadius) {
          item.collected = true;
          if (item.type === 'fuel') {
            truck.fuel = truck.maxFuel;
            truck.outOfFuelTimer = 0;
            sound.playFuel();
            scene3d.spawnBurst(item.x, item.y, '#34d399', 14, item.zOffset);
            pushToast('FUEL FULL');
          } else if (item.type === 'nitro') {
            truck.nitro = Math.min(truck.maxNitro, truck.nitro + 45);
            truck.nitroCooldown = Math.max(0, truck.nitroCooldown - 2.0);
            sound.playNitroPickup();
            scene3d.spawnBurst(item.x, item.y, '#38bdf8', 16, item.zOffset);
            pushToast('NITRO +45%');
          } else {
            runCoinsRef.current += item.value;
            updateSaveData((prev) => ({ ...prev, coins: prev.coins + item.value }));
            sound.playCoin(item.value);
            scene3d.spawnBurst(item.x, item.y, '#fde047', 10, item.zOffset);
          }
        }
      }

      // Rich Engine Exhaust Smoke (аз мотор дуд барояд) + Electric-Blue Nitro Exhaust Sparks
      exhaustTimerRef.current -= dt;
      if (stepRes.hasFuel && !truck.crashed && exhaustTimerRef.current <= 0) {
        const revBoost = stepRes.nitroActive ? 1.4 : stepRes.gas ? 1.0 : truck.rpm > 0.4 ? 0.55 : 0.25;
        exhaustTimerRef.current = stepRes.nitroActive ? 0.022 : stepRes.gas ? 0.036 : 0.11;
        const cos3 = Math.cos(-truck.angle);
        const sin3 = Math.sin(-truck.angle);
        const tx = physToWorldX(truck.x);
        const ty = physToWorldY(truck.y);
        const ex = tx + -3.55 * cos3 - -0.45 * sin3;
        const ey = ty + -3.55 * sin3 + -0.45 * cos3;
        const dualPipes = saveRef.current.upgrades.engine >= 5 || stepRes.nitroActive ? [0.64, -0.64] : [0.64];

        for (const pipeZ of dualPipes) {
          if (stepRes.nitroActive) {
            scene3d.spawnParticle(
              ex - cos3 * 0.65,
              ey - sin3 * 0.65,
              truck.z + pipeZ,
              truck.vx * WORLD_SCALE * 0.08 - cos3 * 11.5 + (Math.random() - 0.5) * 1.4,
              -truck.vy * WORLD_SCALE * 0.08 - sin3 * 11.5 + (Math.random() - 0.5) * 1.2,
              (Math.random() - 0.5) * 1.3,
              Math.random() < 0.55 ? '#38bdf8' : '#e0f2fe',
              1.0 + Math.random() * 0.45,
              0.24,
              0,
              0.9
            );
          } else {
            scene3d.spawnParticle(
              ex,
              ey,
              truck.z + pipeZ,
              truck.vx * WORLD_SCALE * 0.16 - cos3 * (stepRes.gas ? 4.4 : 1.5) + (Math.random() - 0.5) * 0.6,
              -truck.vy * WORLD_SCALE * 0.16 - sin3 * (stepRes.gas ? 4.4 : 1.5) + 1.35 + Math.random() * 0.7,
              (Math.random() - 0.5) * 0.9,
              stepRes.gas ? (Math.random() < 0.45 ? '#4b5563' : '#94a3b8') : '#cbd5e1',
              stepRes.gas ? 1.15 + Math.random() * 0.45 : 0.75,
              stepRes.gas ? 0.85 : 0.62,
              -2.4,
              2.1 + revBoost
            );
          }
        }

        // Extra warm diesel engine-bay puff near hood vents under heavy throttle / uphill pull
        if (stepRes.gas && truck.rpm > 0.58 && Math.random() < 0.32) {
          const hx = tx + 2.35 * cos3 - 0.65 * sin3;
          const hy = ty + 2.35 * sin3 + 0.65 * cos3;
          scene3d.spawnParticle(
            hx,
            hy,
            truck.z + (Math.random() - 0.5) * 1.1,
            truck.vx * WORLD_SCALE * 0.35 + (Math.random() - 0.5) * 0.9,
            1.8 + Math.random() * 1.1,
            (Math.random() - 0.5) * 0.8,
            '#cbd5e1',
            0.65,
            0.55,
            -1.9,
            1.6
          );
        }
      }

      // Persistent 3D Tire Tracks (изи чархҳо) + Dust, Dirt & Mud Spray (пошидани чангу хок ва лой аз чархҳо)
      const speed = Math.hypot(truck.vx, truck.vy);
      const steerMag = Math.abs(truck.steer);
      const onBridgeNow = world.bridges.some((b) => truck.x >= b.x1 - 24 && truck.x <= b.x2 + 24);
      const wheelTrackHalfZ = 1.44;

      for (let wi = 0; wi < 2; wi++) {
        const w = truck.wheels[wi];
        if (!w.grounded) continue;

        const cwx = physToWorldX(w.contactX);
        const cwy = physToWorldY(w.contactY);
        const lastPos = lastTrackPosRef.current[wi];
        const moveDist = Math.hypot(cwx - lastPos.x, truck.z - lastPos.z);

        // Stamp crisp twin 3D tire tread marks behind left & right wheels on terrain
        if (!onBridgeNow && moveDist >= 0.56) {
          const headingYaw =
            moveDist > 0.05 ? Math.atan2(-(truck.z - lastPos.z), Math.max(0.05, Math.abs(cwx - lastPos.x))) : truck.yaw;
          const trackColor = w.inMud ? '#26170d' : w.mudCoat > 0.25 ? '#3b2617' : '#4a3522';
          const stampLen = clamp(moveDist * 1.15, 0.85, 1.55);
          scene3d.stampTireTrack(cwx, cwy, truck.z - wheelTrackHalfZ, w.nx, w.ny, headingYaw, trackColor, stampLen);
          scene3d.stampTireTrack(cwx, cwy, truck.z + wheelTrackHalfZ, w.nx, w.ny, headingYaw, trackColor, stampLen);
          lastPos.x = cwx;
          lastPos.z = truck.z;
        }

        // 1. Thick Mud Splashes flying from wheels inside mud pits
        if (w.inMud && speed > 18) {
          const splashCount = stepRes.gas || speed > 110 ? 2 : 1;
          for (let s = 0; s < splashCount; s++) {
            if (Math.random() < 0.88) {
              const kickDir = w.omega >= 0 ? -1 : 1;
              const sideZ = truck.z + (Math.random() < 0.5 ? -wheelTrackHalfZ : wheelTrackHalfZ);
              scene3d.spawnParticle(
                cwx,
                cwy + 0.16,
                sideZ + (Math.random() - 0.5) * 0.45,
                kickDir * (3.2 + Math.random() * 5.4) + truck.vx * WORLD_SCALE * 0.24,
                2.8 + Math.random() * 4.8,
                (Math.random() - 0.5) * 3.4,
                Math.random() < 0.5 ? world.biome.mudColor : '#3a2314',
                0.85 + Math.random() * 0.55,
                0.5 + Math.random() * 0.25,
                17
              );
            }
          }
        } else if (!onBridgeNow && speed > 45) {
          // 2. Billowing Dust Plumes (чангу хок) drifting behind rolling/turning tires on dry steppe dirt
          const dustChance = clamp((speed / 280) * 0.45 + steerMag * 0.35 + (stepRes.gas ? 0.2 : 0), 0.14, 0.85);
          if (Math.random() < dustChance) {
            const kickDir = w.omega >= 0 ? -1 : 1;
            const sideZ = truck.z + (Math.random() < 0.5 ? -wheelTrackHalfZ : wheelTrackHalfZ);
            scene3d.spawnParticle(
              cwx - kickDir * 0.2,
              cwy + 0.22,
              sideZ + (Math.random() - 0.5) * 0.5,
              kickDir * (1.2 + Math.random() * 2.6) + truck.vx * WORLD_SCALE * 0.14,
              0.9 + Math.random() * 1.6,
              (Math.random() - 0.5) * 2.2 - truck.steer * 1.4,
              Math.random() < 0.55 ? '#c4aa84' : world.biome.dirtRoad,
              0.75 + Math.random() * 0.55,
              0.68 + Math.random() * 0.35,
              -0.8,
              2.2
            );
          }

          // 3. Flying Dirt & Gravel Clods (хокпошӣ) kicking up on gas, hard steering, or braking
          const clodActive = (stepRes.gas && speed > 65) || steerMag > 0.28 || (stepRes.brake && speed > 90) || w.slip > 0.15;
          if (clodActive && Math.random() < (wi === 0 ? 0.58 : 0.34)) {
            const kickDir = w.omega >= 0 ? -1 : 1;
            const sideZ = truck.z + (Math.random() < 0.5 ? -wheelTrackHalfZ : wheelTrackHalfZ);
            scene3d.spawnParticle(
              cwx,
              cwy + 0.14,
              sideZ + (Math.random() - 0.5) * 0.4,
              kickDir * (2.6 + Math.random() * 4.4) + truck.vx * WORLD_SCALE * 0.22,
              2.2 + Math.random() * 3.6,
              (Math.random() - 0.5) * 2.6 - truck.steer * 1.6,
              Math.random() < 0.5 ? world.biome.dirtRoad : '#6b4c32',
              0.55 + Math.random() * 0.4,
              0.42 + Math.random() * 0.2,
              16.5
            );
          }
        }
      }

      sound.updateEngine(
        victoryDelayRef.current === 0 && !truck.crashed,
        truck.rpm,
        stepRes.gas,
        stepRes.hasFuel,
        stepRes.nitroActive
      );

      // Finish line victory check
      if (!truck.crashed && victoryDelayRef.current === 0 && truck.x >= world.finishX) {
        victoryDelayRef.current = 0.001;
        sound.playVictory();
        scene3d.spawnConfetti(world.finishX, truck.y - 25);
        if (world.mode === 'RACE') {
          const finishedAhead = rivalsRef.current.filter((r) => r.finished).length;
          pushToast(`FINISHED ${formatOrdinal(finishedAhead + 1).toUpperCase()}!`);
        } else {
          pushToast(`LEVEL ${world.level} CLEARED!`);
        }
      }

      if (victoryDelayRef.current > 0) {
        victoryDelayRef.current += dt;
        if (victoryDelayRef.current >= 1.35) {
          const playerTime = raceTimeRef.current;
          const vehicle = getVehicleById(saveRef.current.selectedVehicle);
          let raceRank = 1;
          let leaderboard: LeaderboardEntry[] = [];
          let clearBonus = 500 + (world.level - 1) * 250;
          const fuelBonus = Math.round(((truck.fuel / truck.maxFuel) * 200) / 10) * 10;

          if (world.mode === 'RACE') {
            const entries: LeaderboardEntry[] = [
              {
                name: `You (${vehicle.name})`,
                isPlayer: true,
                progressPct: 100,
                paint: vehicle.paint,
                finished: true,
                finishTime: playerTime,
              },
              ...rivalsRef.current.map((r) => ({
                name: r.name,
                isPlayer: false,
                progressPct: Math.round(clamp((r.x - 90) / Math.max(1, world.finishX - 90), 0, 1) * 100),
                paint: r.paint,
                finished: r.finished,
                finishTime: r.finished ? r.finishTime : 99999 - r.x * 0.01,
              })),
            ];
            entries.sort((a, b) => {
              if (a.finished && b.finished) return a.finishTime - b.finishTime;
              if (a.finished) return -1;
              if (b.finished) return 1;
              return b.progressPct - a.progressPct;
            });
            leaderboard = entries;
            raceRank = Math.max(1, entries.findIndex((e) => e.isPlayer) + 1);
            const podiumPrizes = [1200, 800, 550, 400, 320, 260, 220, 200, 180, 160, 150];
            clearBonus = (podiumPrizes[raceRank - 1] ?? 150) + (world.level - 1) * 150;
            const wonPodium = raceRank <= 3;
            const nextRaceLvl = wonPodium ? world.level + 1 : world.level;
            updateSaveData((prev) => ({
              ...prev,
              coins: prev.coins + clearBonus + fuelBonus,
              raceLevel: nextRaceLvl,
              bestRaceLevel: Math.max(prev.bestRaceLevel, nextRaceLvl),
            }));
          } else {
            const nextLvl = world.level + 1;
            updateSaveData((prev) => ({
              ...prev,
              coins: prev.coins + clearBonus + fuelBonus,
              currentLevel: nextLvl,
              bestLevel: Math.max(prev.bestLevel, nextLvl),
            }));
          }

          setSummary({
            mode: world.mode,
            reason: world.mode === 'RACE' ? `${formatOrdinal(raceRank)} Place` : 'Stage Cleared',
            distReached: world.lengthMeters,
            lengthMeters: world.lengthMeters,
            runCoins: runCoinsRef.current,
            stuntCoins: runStuntCoinsRef.current,
            clearBonus,
            fuelBonus,
            clearedLevel: world.level,
            raceRank,
            raceTime: playerTime,
            leaderboard,
          });
          transitionToState('LEVEL_COMPLETE');
          return;
        }
      }

      if (truck.crashed) {
        crashDelayRef.current += dt;
        if (crashDelayRef.current >= 1.25) {
          const distReached = Math.max(
            0,
            Math.min(world.lengthMeters, Math.floor((truck.maxXReached - 90) / PX_PER_METER))
          );
          setSummary({
            mode: world.mode,
            reason: truck.crashReason || 'Driver Down',
            distReached,
            lengthMeters: world.lengthMeters,
            runCoins: runCoinsRef.current,
            stuntCoins: runStuntCoinsRef.current,
            clearBonus: 0,
            fuelBonus: 0,
            clearedLevel: world.level,
            raceRank: 11,
            raceTime: raceTimeRef.current,
            leaderboard: [],
          });
          transitionToState('GAME_OVER');
          return;
        }
      }
    };

    const loop = () => {
      if (disposed) return;
      const now = performance.now();
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      accumulator += rawDt;

      while (accumulator >= FIXED_DT) {
        tickPhysics(FIXED_DT);
        accumulator -= FIXED_DT;
      }

      const world = worldRef.current;
      const truck = truckRef.current;
      if (world && truck) {
        scene3d.syncAndRender(
          rawDt,
          elapsedTotal,
          world,
          truck,
          gameStateRef.current === 'PLAYING',
          rivalsRef.current
        );

        // Throttled HUD updates (~20 Hz) for ultra-smooth 60 FPS WebGL
        hudTimer += rawDt;
        if (hudTimer >= 0.05 && gameStateRef.current === 'PLAYING') {
          hudTimer = 0;
          const fuelFrac = clamp(truck.fuel / truck.maxFuel, 0, 1);
          const nitroFrac = clamp(truck.nitro / truck.maxNitro, 0, 1);
          const distMeters = Math.max(0, Math.min(world.lengthMeters, Math.floor((truck.x - 90) / PX_PER_METER)));
          const rivals = rivalsRef.current;
          let racePosition = 1;
          let rivalProgress: number[] = [];
          if (world.mode === 'RACE' && rivals.length > 0) {
            let ahead = 0;
            rivalProgress = rivals.map((r) => {
              if (r.x > truck.x) ahead++;
              return clamp((r.x - 90) / Math.max(1, world.finishX - 90), 0, 1);
            });
            racePosition = ahead + 1;
          }
          setHud({
            mode: world.mode,
            fuelPct: Math.ceil(fuelFrac * 100),
            fuelFrac,
            nitroPct: Math.round(nitroFrac * 100),
            nitroActive: truck.nitroActive,
            nitroCooldown: truck.nitroCooldown,
            coins: saveRef.current.coins,
            runCoins: runCoinsRef.current + runStuntCoinsRef.current,
            level: world.level,
            biomeName: world.biome.name,
            distMeters,
            lengthMeters: world.lengthMeters,
            speedKmh: truck.speedKmh,
            rpm: truck.rpm,
            racePosition,
            totalRacers: world.mode === 'RACE' ? rivals.length + 1 : 1,
            rivalProgress,
          });
          setWheelAngleDeg(Math.round(truck.steer * 115));
        }
      }

      if (scene3d.isSoftwareGl) {
        afterDraw(loop);
      } else {
        frameId = requestAnimationFrame(loop);
      }
    };

    if (scene3d.isSoftwareGl) {
      frameId = window.setTimeout(loop, 16);
    } else {
      frameId = requestAnimationFrame(loop);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      sound.dispose();
      scene3d.dispose();
      sceneRef.current = null;
      soundRef.current = null;
    };
  }, [loadStage, pushToast, transitionToState, updateSaveData]);

  // Keyboard controls (Up/W = Gas, Down/S = Brake/Reverse, Left/A & Right/D = Steer, Space/Shift = Nitro, Q/E = Orbit 360°, C = Camera Preset, Esc/P = Pause, R = Restart)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        inputRef.current.keyGas = true;
        syncPedalVisuals();
        if (gameStateRef.current === 'PLAYING') e.preventDefault();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        inputRef.current.keyBrake = true;
        syncPedalVisuals();
        if (gameStateRef.current === 'PLAYING') e.preventDefault();
      } else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        inputRef.current.keyNitro = true;
        syncPedalVisuals();
        if (gameStateRef.current === 'PLAYING') e.preventDefault();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        inputRef.current.keySteerLeft = true;
        if (gameStateRef.current === 'PLAYING') e.preventDefault();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        inputRef.current.keySteerRight = true;
        if (gameStateRef.current === 'PLAYING') e.preventDefault();
      } else if (e.code === 'KeyQ') {
        inputRef.current.orbitLeft = true;
      } else if (e.code === 'KeyE') {
        inputRef.current.orbitRight = true;
      } else if (e.code === 'KeyC' && gameStateRef.current === 'PLAYING') {
        setCameraMode((prev) => {
          const order: CameraMode[] = ['CHASE_3D', 'SIDE_3D', 'ORBIT_360'];
          const next = order[(order.indexOf(prev) + 1) % order.length];
          sceneRef.current?.setCameraMode(next);
          return next;
        });
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        if (gameStateRef.current === 'PLAYING') transitionToState('PAUSED');
        else if (gameStateRef.current === 'PAUSED') transitionToState('PLAYING');
      } else if (e.code === 'KeyR' && (gameStateRef.current === 'PLAYING' || gameStateRef.current === 'GAME_OVER')) {
        soundRef.current?.init();
        if (worldRef.current) loadStage(worldRef.current.level, worldRef.current.mode);
        transitionToState('PLAYING');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        inputRef.current.keyGas = false;
        syncPedalVisuals();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        inputRef.current.keyBrake = false;
        syncPedalVisuals();
      } else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        inputRef.current.keyNitro = false;
        syncPedalVisuals();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        inputRef.current.keySteerLeft = false;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        inputRef.current.keySteerRight = false;
      } else if (e.code === 'KeyQ') {
        inputRef.current.orbitLeft = false;
      } else if (e.code === 'KeyE') {
        inputRef.current.orbitRight = false;
      }
    };

    const onBlur = () => clearInputs();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [clearInputs, loadStage, syncPedalVisuals, transitionToState]);

  // Multi-touch pointer handlers for Gas, Brake & Nitro pedals
  const handlePedalDown = (type: 'gas' | 'brake' | 'nitro') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    soundRef.current?.init();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    const set =
      type === 'gas' ? gasPointersRef.current : type === 'brake' ? brakePointersRef.current : nitroPointersRef.current;
    set.add(e.pointerId);
    if (type === 'gas') inputRef.current.touchGas = true;
    else if (type === 'brake') inputRef.current.touchBrake = true;
    else inputRef.current.touchNitro = true;
    syncPedalVisuals();
  };

  const handlePedalUp = (type: 'gas' | 'brake' | 'nitro') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const set =
      type === 'gas' ? gasPointersRef.current : type === 'brake' ? brakePointersRef.current : nitroPointersRef.current;
    set.delete(e.pointerId);
    if (set.size === 0) {
      if (type === 'gas') inputRef.current.touchGas = false;
      else if (type === 'brake') inputRef.current.touchBrake = false;
      else inputRef.current.touchNitro = false;
      syncPedalVisuals();
    }
  };

  // Interactive On-Screen Steering Wheel Drag Handlers (multi-touch safe)
  const getWheelPointerAngle = (clientX: number, clientY: number): number => {
    const el = wheelElRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
  };

  const handleWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    soundRef.current?.init();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    wheelPointerIdRef.current = e.pointerId;
    wheelStartAngleRef.current = getWheelPointerAngle(e.clientX, e.clientY);
    wheelBaseDegRef.current = inputRef.current.wheelSteer * 115;
  };

  const handleWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const curAng = getWheelPointerAngle(e.clientX, e.clientY);
    let delta = curAng - wheelStartAngleRef.current;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    const nextDeg = clamp(wheelBaseDegRef.current + delta, -115, 115);
    wheelBaseDegRef.current = nextDeg;
    wheelStartAngleRef.current = curAng;
    inputRef.current.wheelSteer = nextDeg / 115;
    setWheelAngleDeg(Math.round(nextDeg));
  };

  const handleWheelUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    wheelPointerIdRef.current = null;
  };

  const toggleMute = () => {
    soundRef.current?.init();
    const nextMuted = !save.muted;
    soundRef.current?.setMuted(nextMuted);
    updateSaveData((prev) => ({ ...prev, muted: nextMuted }));
  };

  const handleSelectMode = (nextMode: GameMode) => {
    setGameMode(nextMode);
    gameModeRef.current = nextMode;
    const targetLvl = nextMode === 'RACE' ? saveRef.current.raceLevel : saveRef.current.currentLevel;
    loadStage(targetLvl, nextMode);
  };

  const handleSelectOrBuyVehicle = (vehicleId: VehicleId) => {
    soundRef.current?.init();
    const spec = getVehicleById(vehicleId);
    const unlocked = save.unlockedVehicles.includes(vehicleId);
    if (unlocked) {
      updateSaveData((prev) => ({ ...prev, selectedVehicle: vehicleId }));
      soundRef.current?.playUpgrade();
      window.setTimeout(() => {
        const lvl = gameModeRef.current === 'RACE' ? saveRef.current.raceLevel : saveRef.current.currentLevel;
        loadStage(lvl, gameModeRef.current);
      }, 0);
      return;
    }
    if (save.coins < spec.price) return;
    updateSaveData((prev) => ({
      ...prev,
      coins: prev.coins - spec.price,
      selectedVehicle: vehicleId,
      unlockedVehicles: [...prev.unlockedVehicles, vehicleId],
    }));
    soundRef.current?.playUpgrade();
    pushToast(`${spec.name.toUpperCase()} UNLOCKED!`);
    window.setTimeout(() => {
      const lvl = gameModeRef.current === 'RACE' ? saveRef.current.raceLevel : saveRef.current.currentLevel;
      loadStage(lvl, gameModeRef.current);
    }, 0);
  };

  const handleBuyUpgrade = (key: keyof SaveData['upgrades'], cost: number) => {
    soundRef.current?.init();
    if (save.upgrades[key] >= MAX_UPGRADE_LEVEL || save.coins < cost) return;
    updateSaveData((prev) => ({
      ...prev,
      coins: prev.coins - cost,
      upgrades: { ...prev.upgrades, [key]: prev.upgrades[key] + 1 },
    }));
    soundRef.current?.playUpgrade();
    // Apply upgrades immediately to the 3D truck preview
    window.setTimeout(() => {
      const lvl = gameModeRef.current === 'RACE' ? saveRef.current.raceLevel : saveRef.current.currentLevel;
      loadStage(lvl, gameModeRef.current);
    }, 0);
  };

  const handleResetSave = () => {
    const fresh = defaultSave();
    saveRef.current = fresh;
    persistSave(fresh);
    setSave(fresh);
    soundRef.current?.setMuted(false);
    loadStage(1, gameModeRef.current);
    pushToast('PROGRESS RESET');
  };

  const activeVehicle = getVehicleById(save.selectedVehicle);
  const activeStageLevel = gameMode === 'RACE' ? save.raceLevel : save.currentLevel;
  const nitroReady = hud.nitroCooldown <= 0 && (hud.nitroActive || hud.nitroPct >= 35);
  const progPct = clamp((hud.distMeters / Math.max(1, hud.lengthMeters)) * 100, 0, 100);
  const fuelBarColor =
    hud.fuelFrac <= 0.22 ? 'bg-red-500' : hud.fuelFrac <= 0.45 ? 'bg-amber-500' : 'bg-emerald-500';
  const nitroBarColor = hud.nitroActive
    ? 'bg-cyan-300'
    : hud.nitroCooldown > 0
      ? 'bg-slate-500'
      : hud.nitroPct >= 35
        ? 'bg-sky-400'
        : 'bg-sky-700/80';
  const speedNorm = clamp(hud.speedKmh / 160, 0, 1);
  const needleAng = Math.PI + speedNorm * Math.PI;
  const needleX = (50 + Math.cos(needleAng) * 30).toFixed(1);
  const needleY = (56 + Math.sin(needleAng) * 30).toFixed(1);
  const litRpm = Math.round(hud.rpm * 10);

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden bg-[#0c1117]">
      {/* Dedicated Isolated WebGL Mount Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Active 3D Gameplay HUD (Zero backdrop-filter over WebGL for peak performance) */}
      {gameState === 'PLAYING' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
          {/* Top Bar: Fuel/Coins | Stage Progress | Audio & Pause */}
          <div className="w-full max-w-[1440px] mx-auto grid grid-cols-[1fr_auto] md:grid-cols-[minmax(190px,260px)_minmax(240px,440px)_auto] items-start gap-2.5 sm:gap-3">
            {/* Fuel, Nitro & Coins */}
            <div className="bg-[#0c1117]/88 border border-white/12 rounded-xl px-3.5 py-2.5 flex flex-col gap-2">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                  <div className="flex items-center gap-2">
                    <span>Fuel</span>
                    <span className="font-mono-num text-slate-50">{hud.fuelPct}%</span>
                  </div>
                  {hud.fuelFrac <= 0.24 && (
                    <span className="font-mono-num text-[11px] font-bold text-red-400 tracking-wide">
                      {hud.fuelFrac <= 0 ? 'EMPTY' : 'LOW FUEL'}
                    </span>
                  )}
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden mt-1">
                  <div
                    className={`h-full rounded-full origin-left transition-colors duration-150 ${fuelBarColor}`}
                    style={{ transform: `scaleX(${hud.fuelFrac})` }}
                  />
                </div>
              </div>

              {/* Limited-Use Nitro Charge + Cooldown Bar */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <Flame className={`w-3.5 h-3.5 ${hud.nitroActive ? 'text-cyan-300' : 'text-sky-400'}`} />
                    <span>Nitro</span>
                    <span className="font-mono-num text-slate-100">{hud.nitroPct}%</span>
                  </div>
                  <span
                    className={`font-mono-num text-[10px] font-bold tracking-wide ${
                      hud.nitroActive
                        ? 'text-cyan-300'
                        : hud.nitroCooldown > 0
                          ? 'text-amber-300'
                          : hud.nitroPct >= 35
                            ? 'text-sky-300'
                            : 'text-slate-400'
                    }`}
                  >
                    {hud.nitroActive
                      ? 'BOOSTING'
                      : hud.nitroCooldown > 0
                        ? `COOL ${hud.nitroCooldown.toFixed(1)}s`
                        : hud.nitroPct >= 35
                          ? 'READY'
                          : 'CHARGING'}
                  </span>
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden mt-1">
                  <div
                    className={`h-full rounded-full origin-left transition-colors duration-150 ${nitroBarColor}`}
                    style={{ transform: `scaleX(${hud.nitroPct / 100})` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                <div className="flex items-center gap-1.5 font-mono-num text-sm font-bold text-amber-300">
                  <span className="inline-block w-3.5 h-3.5 rounded-full bg-amber-400 border border-amber-200" />
                  <span>{hud.coins.toLocaleString()}</span>
                </div>
                <span className="font-mono-num text-[11px] text-slate-400">+{hud.runCoins.toLocaleString()} run</span>
              </div>
            </div>

            {/* Stage / Race Distance Progress + Live 10-Rival Tracker */}
            <div className="col-span-2 md:col-span-1 order-3 md:order-2 justify-self-stretch md:justify-self-center w-full bg-[#0c1117]/88 border border-white/12 rounded-xl px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2.5 truncate">
                  {hud.mode === 'RACE' && (
                    <div className="flex items-baseline gap-0.5 bg-sky-500/20 border border-sky-400/40 rounded-lg px-2 py-0.5 shrink-0">
                      <span className="font-display text-xl font-extrabold text-sky-300 leading-none">
                        {hud.racePosition}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-300">/{hud.totalRacers}</span>
                    </div>
                  )}
                  <div className="truncate">
                    <span className="font-display text-xl font-bold tracking-wide text-slate-50">
                      {hud.mode === 'RACE' ? `Rally Cup ${hud.level}` : `Level ${hud.level}`}
                    </span>
                    <span className="text-xs text-slate-400 ml-2">{hud.biomeName}</span>
                  </div>
                </div>
                <span className="font-mono-num text-xs font-bold text-slate-200 shrink-0">
                  {hud.distMeters}m / {hud.lengthMeters}m
                </span>
              </div>
              <div className="relative w-full h-2.5 bg-white/12 rounded-full">
                <div
                  className={`h-full rounded-full ${
                    hud.mode === 'RACE'
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-300'
                      : 'bg-gradient-to-r from-amber-500 to-yellow-300'
                  }`}
                  style={{ width: `${progPct}%` }}
                />
                {/* 10 Rival Dots on the Race Track Bar */}
                {hud.mode === 'RACE' &&
                  hud.rivalProgress.map((rp, idx) => (
                    <div
                      key={idx}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-rose-400 border border-slate-950"
                      style={{ left: `${clamp(rp * 100, 0, 100)}%` }}
                    />
                  ))}
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-amber-500 z-10"
                  style={{ left: `${progPct}%` }}
                />
              </div>
            </div>

            {/* Sound & Pause Buttons */}
            <div className="order-2 md:order-3 flex items-center gap-2 pointer-events-auto justify-self-end">
              <button
                type="button"
                onClick={toggleMute}
                aria-label="Toggle Sound"
                title="Toggle Sound"
                className="w-11 h-11 rounded-xl bg-[#0c1117]/88 border border-white/14 hover:bg-slate-800 text-slate-100 flex items-center justify-center cursor-pointer transition-colors"
              >
                {save.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => transitionToState('PAUSED')}
                aria-label="Pause Game"
                title="Pause Game"
                className="w-11 h-11 rounded-xl bg-[#0c1117]/88 border border-white/14 hover:bg-slate-800 text-slate-100 flex items-center justify-center cursor-pointer transition-colors"
              >
                <Pause className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Bottom Dock: Interactive Steering Wheel (Left) | Speedometer & 360° Camera (Center) | Brake + Gas Pedals (Right) */}
          <div className="w-full max-w-[1440px] mx-auto flex items-end justify-between gap-2 sm:gap-3">
            {/* Interactive Rotatable Steering Wheel (Руль) */}
            <div className="pointer-events-auto flex flex-col items-center gap-1">
              <div
                ref={wheelElRef}
                role="slider"
                aria-label="Steering Wheel"
                aria-valuemin={-115}
                aria-valuemax={115}
                aria-valuenow={wheelAngleDeg}
                onPointerDown={handleWheelDown}
                onPointerMove={handleWheelMove}
                onPointerUp={handleWheelUp}
                onPointerCancel={handleWheelUp}
                className="w-[116px] h-[116px] sm:w-[138px] sm:h-[138px] rounded-full bg-[#0c1117]/75 border border-white/15 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none shadow-[0_6px_18px_rgba(0,0,0,0.5)]"
              >
                <svg
                  viewBox="0 0 120 120"
                  className="w-[104px] h-[104px] sm:w-[126px] sm:h-[126px] pointer-events-none"
                  style={{ transform: `rotate(${wheelAngleDeg}deg)` }}
                >
                  {/* Outer grippy steering wheel rim */}
                  <circle cx="60" cy="60" r="47" fill="none" stroke="#1f2937" strokeWidth="14" />
                  <circle cx="60" cy="60" r="47" fill="none" stroke="#334155" strokeWidth="10" />
                  {/* Top center amber rally alignment stripe */}
                  <rect x="55" y="7" width="10" height="12" rx="2.5" fill="#f59e0b" />
                  {/* Grip notches at 9 and 3 o'clock */}
                  <rect x="7" y="54" width="12" height="12" rx="3" fill="#0f172a" />
                  <rect x="101" y="54" width="12" height="12" rx="3" fill="#0f172a" />
                  {/* 3 Brushed Aluminum Spokes */}
                  <path d="M 18 60 L 48 60" stroke="#94a3b8" strokeWidth="9" strokeLinecap="round" />
                  <path d="M 72 60 L 102 60" stroke="#94a3b8" strokeWidth="9" strokeLinecap="round" />
                  <path d="M 60 72 L 60 101" stroke="#94a3b8" strokeWidth="10" strokeLinecap="round" />
                  {/* Center Horn Cap */}
                  <circle cx="60" cy="60" r="15" fill="#0f172a" stroke="#64748b" strokeWidth="2.5" />
                  <circle cx="60" cy="60" r="7" fill="#f59e0b" />
                  <text
                    x="60"
                    y="62.5"
                    textAnchor="middle"
                    fill="#0c1117"
                    fontSize="7"
                    fontWeight="800"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    4x4
                  </text>
                </svg>
              </div>
              <span className="font-mono-num text-[10px] text-slate-300 bg-[#0c1117]/80 border border-white/10 rounded px-2 py-0.5">
                STEER · ← / → · A / D
              </span>
            </div>

            {/* Center Telemetry & 360° Camera Control Dock */}
            <div className="pointer-events-auto flex flex-col items-center gap-1.5">
              {/* 360° Camera Switcher */}
              <div className="flex items-center gap-1 bg-[#0c1117]/90 border border-white/12 rounded-lg p-1">
                <button
                  type="button"
                  onClick={() => handleSetCameraMode('CHASE_3D')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    cameraMode === 'CHASE_3D' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Chase 3D
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCameraMode('SIDE_3D')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    cameraMode === 'SIDE_3D' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Side 3D
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCameraMode('ORBIT_360')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer flex items-center gap-1 transition-colors ${
                    cameraMode === 'ORBIT_360' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Orbit className="w-3.5 h-3.5" />
                  360°
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCameraMode('CHASE_3D');
                    sceneRef.current?.resetCamera();
                  }}
                  title="Reset 360° Camera"
                  aria-label="Reset 360 Camera"
                  className="px-2 py-1 rounded-md text-slate-300 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Speedometer & RPM Cluster */}
              <div className="hidden sm:flex items-center gap-3 bg-[#0c1117]/90 border border-white/12 rounded-xl px-3.5 py-2">
                <div className="flex items-center gap-2.5">
                  <svg className="w-[74px] h-[48px]" viewBox="0 0 100 66">
                    <path
                      d="M 12 56 A 40 40 0 0 1 88 56"
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="7"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 73 22 A 40 40 0 0 1 88 56"
                      fill="none"
                      stroke="rgba(239,68,68,0.55)"
                      strokeWidth="7"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 12 56 A 40 40 0 0 1 88 56"
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray="126"
                      strokeDashoffset={String(126 * (1 - speedNorm))}
                    />
                    <line
                      x1="50"
                      y1="56"
                      x2={needleX}
                      y2={needleY}
                      stroke="#f8fafc"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                    <circle cx="50" cy="56" r="4.5" fill="#f59e0b" />
                  </svg>
                  <div className="flex flex-col min-w-[54px]">
                    <span className="font-mono-num text-2xl font-bold leading-none text-white">
                      {hud.speedKmh}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 mt-0.5">KM/H</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1 min-w-[90px]">
                  <div className="flex justify-between font-mono-num text-[10px] text-slate-400">
                    <span>RPM</span>
                    <span>{(1.0 + hud.rpm * 6.5).toFixed(1)}k</span>
                  </div>
                  <div className="grid grid-cols-10 gap-0.5 h-2.5">
                    {Array.from({ length: 10 }).map((_, i) => {
                      const cls =
                        i < litRpm
                          ? i >= 8
                            ? 'bg-red-500'
                            : i >= 5
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          : 'bg-white/12';
                      return <div key={i} className={`rounded-[2px] ${cls}`} />;
                    })}
                  </div>
                  <span className="text-[10px] text-slate-400 text-center mt-0.5">
                    Drag screen or Q/E to rotate 360°
                  </span>
                </div>
              </div>
            </div>

            {/* Right Foot Pedals: Nitro (Super Gas) + Brake + Gas */}
            <div className="pointer-events-auto flex items-end gap-2">
              <button
                type="button"
                onPointerDown={handlePedalDown('nitro')}
                onPointerUp={handlePedalUp('nitro')}
                onPointerCancel={handlePedalUp('nitro')}
                aria-label="Nitro Super Gas"
                className={`relative overflow-hidden w-[72px] sm:w-[92px] h-[74px] sm:h-[90px] rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-transform duration-75 ${
                  hud.nitroActive
                    ? 'translate-y-1 bg-sky-600/95 border-cyan-200 shadow-[0_0_20px_rgba(56,189,248,0.65)]'
                    : nitroReady
                      ? pedalPressed.nitro
                        ? 'translate-y-1 bg-sky-800/95 border-sky-300 shadow-none'
                        : 'bg-[#0f172a]/92 border-sky-400/75 shadow-[0_5px_0_#070b10]'
                      : 'bg-[#111827]/85 border-slate-600/60 opacity-75 shadow-[0_3px_0_#070b10]'
                }`}
              >
                <div
                  className="absolute inset-x-0 bottom-0 bg-sky-400/20 pointer-events-none"
                  style={{ height: `${hud.nitroPct}%` }}
                />
                <Flame
                  className={`w-4 h-4 relative z-10 ${
                    hud.nitroActive ? 'text-white' : nitroReady ? 'text-sky-300' : 'text-slate-400'
                  }`}
                />
                <span className="font-display text-lg sm:text-xl font-extrabold tracking-wider text-white relative z-10 leading-none">
                  NITRO
                </span>
                <span className="font-mono-num text-[9px] text-slate-200 relative z-10">
                  {hud.nitroCooldown > 0
                    ? `${hud.nitroCooldown.toFixed(1)}s`
                    : hud.nitroPct < 35 && !hud.nitroActive
                      ? 'LOW'
                      : 'SPACE'}
                </span>
              </button>

              <button
                type="button"
                onPointerDown={handlePedalDown('brake')}
                onPointerUp={handlePedalUp('brake')}
                onPointerCancel={handlePedalUp('brake')}
                aria-label="Brake or Reverse"
                className={`w-[72px] sm:w-[92px] h-[78px] sm:h-[96px] rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-transform duration-75 ${
                  pedalPressed.brake
                    ? 'translate-y-1 bg-red-800/95 border-red-300 shadow-none'
                    : 'bg-[#111827]/92 border-red-500/55 shadow-[0_5px_0_#070b10]'
                }`}
              >
                <span className="font-display text-xl sm:text-2xl font-extrabold tracking-wider text-white">
                  BRAKE
                </span>
                <span className="font-mono-num text-[10px] text-slate-300">S / ↓</span>
              </button>

              <button
                type="button"
                onPointerDown={handlePedalDown('gas')}
                onPointerUp={handlePedalUp('gas')}
                onPointerCancel={handlePedalUp('gas')}
                aria-label="Gas Accelerate"
                className={`w-[76px] sm:w-[102px] h-[88px] sm:h-[110px] rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-transform duration-75 ${
                  pedalPressed.gas
                    ? 'translate-y-1 bg-emerald-700/95 border-emerald-300 shadow-none'
                    : 'bg-[#111827]/92 border-emerald-500/55 shadow-[0_5px_0_#070b10]'
                }`}
              >
                <span className="font-display text-2xl sm:text-[26px] font-extrabold tracking-wider text-white">
                  GAS
                </span>
                <span className="font-mono-num text-[10px] text-slate-300">W / ↑</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stunt & Event Floating Toasts */}
      <div className="fixed top-24 left-1/2 -translate-x-1/2 z-20 pointer-events-none flex flex-col items-center gap-1">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-pop font-display text-2xl sm:text-3xl font-extrabold tracking-wider whitespace-nowrap drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] ${
              t.danger ? 'text-red-300' : 'text-yellow-200'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* ================= TITLE OVERLAY ================= */}
      {gameState === 'TITLE' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-5 bg-[#090d13]/72">
          <div className="w-full max-w-[720px] max-h-[calc(100dvh-32px)] overflow-y-auto bg-[#141b24] border border-white/18 rounded-2xl p-5 sm:p-7 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-amber-400">
                3D Realistic Off-Road &amp; Rally Championship · 360° Camera
              </span>
              <span className="font-mono-num text-xs text-amber-300 font-bold">
                {save.coins.toLocaleString()} coins
              </span>
            </div>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold leading-none text-white mb-2.5 text-balance">
              Steppe Ridge 4x4
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed mb-4 max-w-[60ch]">
              Choose your game mode and drive 6 realistic 4x4 machines across alpine pine valleys, rocky ridges, and
              wide rally tracks with limited-use Nitro boost.
            </p>

            {/* 2-Part Game Mode Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <button
                type="button"
                onClick={() => handleSelectMode('OFFROAD')}
                className={`text-left rounded-xl p-4 border-2 cursor-pointer transition-colors ${
                  gameMode === 'OFFROAD'
                    ? 'bg-amber-500/14 border-amber-400'
                    : 'bg-[#1b2430] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 font-display text-2xl font-extrabold text-white">
                    <Mountain className="w-5 h-5 text-amber-400 shrink-0" />
                    <span>Off-Road Climb</span>
                  </div>
                  <span className="font-mono-num text-[11px] font-bold text-amber-300">
                    Lv {save.currentLevel}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Rugged expedition: steep hills, swaying wooden log bridges, deep mud pits, chasms &amp; fuel survival.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMode('RACE')}
                className={`text-left rounded-xl p-4 border-2 cursor-pointer transition-colors ${
                  gameMode === 'RACE'
                    ? 'bg-sky-500/14 border-sky-400'
                    : 'bg-[#1b2430] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 font-display text-2xl font-extrabold text-white">
                    <Flag className="w-5 h-5 text-sky-400 shrink-0" />
                    <span>Rally Race · 10 Rivals</span>
                  </div>
                  <span className="font-mono-num text-[11px] font-bold text-sky-300">
                    Cup {save.raceLevel}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  High-speed mountain championship against 10 strong AI rivals. Overtake, dodge rocks &amp; time your
                  Nitro!
                </p>
              </button>
            </div>

            {/* Active Vehicle & Stage Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-slate-300 bg-[#1a2330] border border-white/10 rounded-xl px-3.5 py-2.5 mb-4">
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-block w-4 h-4 rounded-full border border-white/40 shrink-0"
                  style={{ backgroundColor: activeVehicle.paint }}
                />
                <span>
                  Vehicle: <strong className="text-white">{activeVehicle.name}</strong>
                </span>
              </div>
              <span className="font-mono-num text-xs text-slate-300">
                Stage {activeStageLevel} · {getLevelDistanceMeters(activeStageLevel, gameMode)}m
              </span>
            </div>

            {/* Controls Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-5">
              <div className="bg-[#1e2835] border border-white/10 rounded-xl p-3">
                <div className="font-mono-num text-xs font-bold text-amber-400 mb-1">↑ / ↓ · ← / →</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Up/W Gas, Down/S Brake, Left/Right (A/D or Wheel) to steer across the wide 3D road.
                </p>
              </div>
              <div className="bg-[#1e2835] border border-white/10 rounded-xl p-3">
                <div className="font-mono-num text-xs font-bold text-sky-400 mb-1 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5" /> SPACE / SHIFT · NITRO
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Super Gas boost with cooldown lockout — save it for climbs and overtaking rivals!
                </p>
              </div>
              <div className="bg-[#1e2835] border border-white/10 rounded-xl p-3">
                <div className="font-mono-num text-xs font-bold text-amber-400 mb-1 flex items-center gap-1">
                  <Camera className="w-3.5 h-3.5" /> 360° Drag / Q E
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Drag to orbit 360° around your car, scroll to zoom, press C to switch camera view.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  loadStage(activeStageLevel, gameMode);
                  transitionToState('PLAYING');
                }}
                className={`min-h-[44px] px-6 py-2.5 rounded-xl font-bold text-sm cursor-pointer transition-colors whitespace-nowrap ${
                  gameMode === 'RACE'
                    ? 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                {gameMode === 'RACE' ? `Start 11-Car Race (Cup ${save.raceLevel})` : `Start Off-Road (Lv ${save.currentLevel})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  setGarageTab('CARS');
                  setGarageReturnState('TITLE');
                  transitionToState('GARAGE');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/18 text-white font-semibold text-sm cursor-pointer transition-colors whitespace-nowrap"
              >
                Cars &amp; Garage ({VEHICLES.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= PAUSE OVERLAY ================= */}
      {gameState === 'PAUSED' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-5 bg-[#090d13]/72">
          <div className="w-full max-w-[480px] bg-[#141b24] border border-white/18 rounded-2xl p-6 sm:p-7 shadow-2xl">
            <div className="text-xs font-semibold text-amber-400 mb-1">
              {hud.mode === 'RACE' ? 'Rally Race Paused' : 'Expedition Paused'}
            </div>
            <h2 className="font-display text-4xl font-extrabold text-white mb-3">Take a Breather</h2>
            <div className="flex items-center gap-2 text-xs text-slate-400 pb-4 mb-5 border-b border-white/10 font-mono-num">
              <span>
                {hud.mode === 'RACE' ? `Cup ${hud.level} · Pos ${hud.racePosition}/${hud.totalRacers}` : `Level ${hud.level}`} ·{' '}
                {hud.biomeName}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {hud.distMeters}m / {hud.lengthMeters}m
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  transitionToState('PLAYING');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  if (worldRef.current) loadStage(worldRef.current.level, worldRef.current.mode);
                  transitionToState('PLAYING');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/16 text-white font-semibold text-sm cursor-pointer"
              >
                Restart
              </button>
              <button
                type="button"
                onClick={() => {
                  setGarageReturnState('PAUSED');
                  transitionToState('GARAGE');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/16 text-white font-semibold text-sm cursor-pointer"
              >
                Cars &amp; Garage
              </button>
              <button
                type="button"
                onClick={() => transitionToState('TITLE')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/12 hover:bg-white/6 text-slate-300 font-semibold text-sm cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= GAME OVER OVERLAY ================= */}
      {gameState === 'GAME_OVER' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-5 bg-[#090d13]/72">
          <div className="w-full max-w-[480px] bg-[#141b24] border border-white/18 rounded-2xl p-6 sm:p-7 shadow-2xl">
            <div className="text-xs font-semibold text-red-400 mb-1">{summary.reason}</div>
            <h2 className="font-display text-4xl font-extrabold text-white mb-2">
              {summary.reason === 'Out of Fuel'
                ? 'Ran Out of Fuel'
                : summary.reason === 'Fell into Chasm'
                  ? 'Lost in the Canyon'
                  : 'Wrecked on the Ridge'}
            </h2>
            <p className="text-sm text-slate-300 mb-5">
              {summary.reason === 'Out of Fuel'
                ? 'Upgrade your Fuel Tank or collect red jerrycans along the road.'
                : 'Balance Gas and Brake over steep crests so all four tires land smoothly.'}
            </p>

            <div className="border-t border-white/10 mb-5">
              <div className="flex justify-between py-2.5 border-b border-white/10 text-sm">
                <span className="text-slate-300">Distance Reached</span>
                <span className="font-mono-num font-bold text-white">
                  {summary.distReached}m / {summary.lengthMeters}m
                </span>
              </div>
              <div className="flex justify-between py-2.5 border-b border-white/10 text-sm">
                <span className="text-slate-300">Coins Collected</span>
                <span className="font-mono-num font-bold text-amber-300">+{summary.runCoins.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-2.5 border-b border-white/10 text-sm">
                <span className="text-slate-300">Stunt Bonus</span>
                <span className="font-mono-num font-bold text-amber-300">+{summary.stuntCoins.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-2.5 border-b border-white/10 text-sm">
                <span className="text-slate-300">Total Wallet</span>
                <span className="font-mono-num font-bold text-amber-300">{save.coins.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  if (worldRef.current) loadStage(worldRef.current.level, worldRef.current.mode);
                  transitionToState('PLAYING');
                }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => {
                  setGarageReturnState('GAME_OVER');
                  transitionToState('GARAGE');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/16 text-white font-semibold text-sm cursor-pointer"
              >
                Cars &amp; Upgrades
              </button>
              <button
                type="button"
                onClick={() => transitionToState('TITLE')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/12 hover:bg-white/6 text-slate-300 font-semibold text-sm cursor-pointer"
              >
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= LEVEL COMPLETE / RACE PODIUM OVERLAY ================= */}
      {gameState === 'LEVEL_COMPLETE' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-5 bg-[#090d13]/72">
          <div className="w-full max-w-[540px] max-h-[calc(100dvh-32px)] overflow-y-auto bg-[#141b24] border border-white/18 rounded-2xl p-6 sm:p-7 shadow-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 mb-1">
              {summary.mode === 'RACE' ? <Trophy className="w-4 h-4 text-amber-400" /> : null}
              <span>
                {summary.mode === 'RACE'
                  ? summary.raceRank <= 3
                    ? 'Podium Finish · Next Rally Cup Unlocked!'
                    : 'Race Complete · Reach Top 3 to Advance'
                  : 'Stage Cleared'}
              </span>
            </div>
            <h2 className="font-display text-4xl font-extrabold text-white mb-2">
              {summary.mode === 'RACE'
                ? `${formatOrdinal(summary.raceRank)} Place · Cup ${summary.clearedLevel}`
                : `Level ${summary.clearedLevel} Complete`}
            </h2>
            <p className="text-sm text-slate-300 mb-4">
              {summary.mode === 'RACE'
                ? `Finished ${summary.lengthMeters}m rally in ${summary.raceTime.toFixed(1)}s against 10 rivals.`
                : 'Finish arch crossed. Unlock faster 4x4 cars or upgrade your rig before the next ridge.'}
            </p>

            {/* Top Standings Table in RACE Mode */}
            {summary.mode === 'RACE' && summary.leaderboard.length > 0 && (
              <div className="bg-[#1b2430] border border-white/10 rounded-xl p-3 mb-4 max-h-[195px] overflow-y-auto">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Race Standings (11 Cars)
                </div>
                <div className="flex flex-col gap-1">
                  {summary.leaderboard.map((entry, idx) => (
                    <div
                      key={`${entry.name}-${idx}`}
                      className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg ${
                        entry.isPlayer ? 'bg-sky-500/22 border border-sky-400/50 text-white font-bold' : 'text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="font-mono-num w-6 text-slate-400">{idx + 1}.</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.paint }}
                        />
                        <span className="truncate">{entry.name}</span>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                        {entry.finished ? `${entry.finishTime.toFixed(1)}s` : `${entry.progressPct}%`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-white/10 mb-5">
              <div className="flex justify-between py-2 border-b border-white/10 text-sm">
                <span className="text-slate-300">Run &amp; Stunt Coins</span>
                <span className="font-mono-num font-bold text-amber-300">
                  +{(summary.runCoins + summary.stuntCoins).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/10 text-sm">
                <span className="text-slate-300">
                  {summary.mode === 'RACE' ? `${formatOrdinal(summary.raceRank)} Place Prize` : 'Stage Clear Bonus'}
                </span>
                <span className="font-mono-num font-bold text-amber-300">+{summary.clearBonus.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/10 text-sm">
                <span className="text-slate-300">Fuel Reserve Bonus</span>
                <span className="font-mono-num font-bold text-amber-300">+{summary.fuelBonus.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/10 text-sm">
                <span className="text-slate-300">Total Wallet</span>
                <span className="font-mono-num font-bold text-amber-300">{save.coins.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  soundRef.current?.init();
                  const nextTarget = summary.mode === 'RACE' ? save.raceLevel : save.currentLevel;
                  loadStage(nextTarget, summary.mode);
                  transitionToState('PLAYING');
                }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                {summary.mode === 'RACE'
                  ? summary.raceRank <= 3
                    ? `Race Cup ${save.raceLevel}`
                    : `Rematch Cup ${save.raceLevel}`
                  : `Drive Level ${save.currentLevel}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setGarageReturnState('LEVEL_COMPLETE');
                  transitionToState('GARAGE');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/16 text-white font-semibold text-sm cursor-pointer"
              >
                Cars &amp; Garage
              </button>
              <button
                type="button"
                onClick={() => transitionToState('TITLE')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/12 hover:bg-white/6 text-slate-300 font-semibold text-sm cursor-pointer"
              >
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= GARAGE & 6-CAR SHOWROOM OVERLAY ================= */}
      {gameState === 'GARAGE' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-5 bg-[#090d13]/72">
          <div className="w-full max-w-[760px] max-h-[calc(100dvh-32px)] overflow-y-auto bg-[#141b24] border border-white/18 rounded-2xl p-5 sm:p-7 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-white/10">
              <div>
                <div className="text-xs font-semibold text-amber-400 mb-0.5">4x4 Showroom &amp; Workshop</div>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
                  Vehicles &amp; Upgrades
                </h2>
              </div>
              <div className="flex items-center gap-2 font-mono-num text-xl font-bold text-amber-300">
                <span className="inline-block w-4 h-4 rounded-full bg-amber-400 border border-amber-200" />
                <span>{save.coins.toLocaleString()}</span>
              </div>
            </div>

            {/* Garage Tabs: 6 Realistic Cars vs 4 Performance Upgrades */}
            <div className="flex items-center gap-2 mb-5">
              <button
                type="button"
                onClick={() => setGarageTab('CARS')}
                className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                  garageTab === 'CARS'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#1e2835] text-slate-300 hover:text-white border border-white/10'
                }`}
              >
                Vehicles ({VEHICLES.length})
              </button>
              <button
                type="button"
                onClick={() => setGarageTab('UPGRADES')}
                className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                  garageTab === 'UPGRADES'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#1e2835] text-slate-300 hover:text-white border border-white/10'
                }`}
              >
                Performance Upgrades
              </button>
            </div>

            {garageTab === 'CARS' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-6">
                {VEHICLES.map((veh) => {
                  const unlocked = save.unlockedVehicles.includes(veh.id);
                  const selected = save.selectedVehicle === veh.id;
                  const canBuy = !unlocked && save.coins >= veh.price;

                  return (
                    <div
                      key={veh.id}
                      className={`rounded-xl p-4 border-2 flex flex-col justify-between gap-3 transition-colors ${
                        selected
                          ? 'bg-amber-500/12 border-amber-400'
                          : 'bg-[#1e2835] border-white/10 hover:border-white/20'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-block w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                                style={{ backgroundColor: veh.paint }}
                              />
                              <span className="font-display text-2xl font-bold text-white leading-none">
                                {veh.name}
                              </span>
                            </div>
                          </div>
                          {selected && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/35 rounded-md px-2 py-0.5">
                              <Check className="w-3 h-3" /> Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{veh.tagline}</p>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {[
                          { label: 'Power', pct: veh.stats.power, col: 'bg-amber-400' },
                          { label: 'Speed', pct: veh.stats.speed, col: 'bg-emerald-400' },
                          { label: 'Grip', pct: veh.stats.grip, col: 'bg-orange-400' },
                          { label: 'Nitro', pct: veh.stats.nitro, col: 'bg-sky-400' },
                        ].map((st) => (
                          <div key={st.label} className="grid grid-cols-[44px_1fr] items-center gap-2">
                            <span className="font-mono-num text-[10px] text-slate-400">{st.label}</span>
                            <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${st.col}`} style={{ width: `${st.pct}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-end pt-1">
                        <button
                          type="button"
                          disabled={!unlocked && !canBuy}
                          onClick={() => handleSelectOrBuyVehicle(veh.id)}
                          className={`min-h-[38px] px-4 py-1.5 rounded-lg font-mono-num font-bold text-xs cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                            selected
                              ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                              : unlocked
                                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                : canBuy
                                  ? 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                                  : 'bg-white/10 text-slate-400 opacity-55 cursor-not-allowed'
                          }`}
                        >
                          {selected ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Selected
                            </>
                          ) : unlocked ? (
                            'Drive This Car'
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" /> {veh.price.toLocaleString()} coins
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-6">
                {UPGRADE_DEFS.map((def) => {
                  const lvl = save.upgrades[def.key];
                  const isMax = lvl >= MAX_UPGRADE_LEVEL;
                  const cost = getUpgradeCost(def, lvl);
                  const canAfford = !isMax && save.coins >= cost;

                  return (
                    <div
                      key={def.key}
                      className="bg-[#1e2835] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="font-display text-2xl font-bold text-white">{def.name}</div>
                          <div className="font-mono-num text-xs font-bold text-slate-400">
                            Lv {lvl} / {MAX_UPGRADE_LEVEL}
                          </div>
                        </div>
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{def.desc}</p>
                      </div>
                      <div>
                        <div className="grid grid-cols-10 gap-1 h-1.5 mb-3">
                          {Array.from({ length: MAX_UPGRADE_LEVEL }).map((_, idx) => (
                            <div
                              key={idx}
                              className={`rounded-sm ${idx < lvl ? 'bg-amber-500' : 'bg-white/12'}`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num text-xs text-slate-400">{def.statText(lvl)}</span>
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => handleBuyUpgrade(def.key, cost)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-mono-num font-bold text-xs cursor-pointer transition-colors whitespace-nowrap"
                          >
                            {isMax ? 'MAXED' : `${cost.toLocaleString()} coins`}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    soundRef.current?.init();
                    loadStage(activeStageLevel, gameMode);
                    transitionToState('PLAYING');
                  }}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
                >
                  {gameMode === 'RACE' ? `Race Cup ${save.raceLevel}` : `Drive Level ${save.currentLevel}`}
                </button>
                <button
                  type="button"
                  onClick={() => transitionToState(garageReturnState)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1e2835] hover:bg-[#2a3748] border border-white/16 text-white font-semibold text-sm cursor-pointer"
                >
                  Back
                </button>
              </div>
              <button
                type="button"
                onClick={handleResetSave}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-white/12 hover:bg-white/6 text-slate-400 hover:text-white text-xs font-medium cursor-pointer"
              >
                Reset Progress
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
