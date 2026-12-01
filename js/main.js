// Steppe Ridge 4x4 — Main Game Controller, HUD Sync, Controls & Garage UI (Pure JavaScript)
import { SoundEngine } from './audio.js';
import {
  MAX_UPGRADE_LEVEL,
  PX_PER_METER,
  UPGRADE_DEFS,
  VEHICLES,
  WORLD_SCALE,
  clamp,
  formatOrdinal,
  getUpgradeCost,
  getVehicleById,
  loadSave,
  persistSave,
  physToWorldX,
  physToWorldY,
} from './config.js';
import { createRivals, createTruck, generateLevelWorld, stepPhysics, stepRivals } from './physics.js';
import { Scene3D } from './scene3d.js';

const el = (id) => document.getElementById(id);

// Core persistent save & game state
let save = loadSave();
let phase = 'TITLE'; // 'TITLE' | 'PLAYING' | 'PAUSED' | 'SETTINGS' | 'GAMEOVER' | 'LEVEL_COMPLETE' | 'GARAGE'
let garageReturnPhase = 'TITLE';
let settingsReturnPhase = 'TITLE';
let garageTab = 'VEHICLES';
let gameMode = 'OFFROAD'; // 'OFFROAD' | 'RACE'

let world = null;
let truck = null;
let rivals = [];
let cameraMode = 'CHASE_3D';

let runCoins = 0;
let runDistance = 0;
let raceTime = 0;
let exhaustTimer = 0;
let wheelDustTimer = 0;
let trackStampDistRear = 0;
let trackStampDistFront = 0;
let hudThrottleTimer = 0;
let simTime = 0;

// Active input state
const input = {
  gas: false,
  brake: false,
  nitro: false,
  steerLeft: false,
  steerRight: false,
  arrowLeft: false,
  arrowRight: false,
  wheelSteer: 0,
  wheelDragging: false,
  tiltSteer: 0,
  tiltRawAngle: 0,
  tiltZeroOffset: 0,
  orbitLeft: false,
  orbitRight: false,
};

// DOM References
const canvasMount = el('canvas-mount');
const hudEl = el('hud');
const toastContainer = el('toast-container');

const fuelCard = el('fuel-card');
const fuelText = el('fuel-text');
const fuelFill = el('fuel-fill');
const nitroCard = el('nitro-card');
const nitroText = el('nitro-text');
const nitroFill = el('nitro-fill');
const hudCoins = el('hud-coins');
const hudRankBadge = el('hud-rank-badge');
const hudStageLabel = el('hud-stage-label');
const hudDistLabel = el('hud-dist-label');
const hudProgressFill = el('hud-progress-fill');
const hudRivalDots = el('hud-rival-dots');
const hudSpeed = el('hud-speed');
const speedoRingArc = el('speedo-ring-arc');
const camAngleLabel = el('cam-angle-label');

// Steering controls (3 switchable modes)
const steerModeWheelEl = el('steer-mode-wheel');
const steerModeArrowsEl = el('steer-mode-arrows');
const steerModeTiltEl = el('steer-mode-tilt');
const steerWheelBtn = el('steer-wheel');
const steerSvg = el('steer-svg');
const btnSteerLeft = el('btn-steer-left');
const btnSteerRight = el('btn-steer-right');
const btnTiltCalibrate = el('btn-tilt-calibrate');
const tiltMeterDot = el('tilt-meter-dot');
const tiltStatusNote = el('tilt-status-note');

const btnNitro = el('btn-nitro');
const btnNitroLabel = el('btn-nitro-label');
const btnBrake = el('btn-brake');
const btnGas = el('btn-gas');
const btnSettingsHud = el('btn-settings-hud');
const btnMute = el('btn-mute');
const iconVolOn = el('icon-vol-on');
const iconVolOff = el('icon-vol-off');
const btnPause = el('btn-pause');

// Overlays
const overlayTitle = el('overlay-title');
const overlayPause = el('overlay-pause');
const overlaySettings = el('overlay-settings');
const overlayGameOver = el('overlay-gameover');
const overlayComplete = el('overlay-complete');
const overlayGarage = el('overlay-garage');

// Initialize 3D Engine & Web Audio Synthesizer
const scene3d = new Scene3D(canvasMount);
const audio = new SoundEngine();
audio.setMuted(save.muted);
updateMuteIcon();

/* ================= TOAST NOTIFICATIONS ================= */
function pushToast(text, color = '#fbbf24') {
  const node = document.createElement('div');
  node.className = 'toast-item';
  node.textContent = text;
  node.style.color = color;
  toastContainer.appendChild(node);
  while (toastContainer.children.length > 4) {
    toastContainer.removeChild(toastContainer.firstChild);
  }
  window.setTimeout(() => {
    if (node.parentElement) node.parentElement.removeChild(node);
  }, 1500);
}

/* ================= STAGE & WORLD LOADING ================= */
function getActiveLevelNumber(mode = gameMode) {
  return mode === 'RACE' ? save.raceLevel : save.currentLevel;
}

function loadStage(levelNum, modeOverride = gameMode) {
  gameMode = modeOverride;
  const spec = getVehicleById(save.selectedVehicle);
  world = generateLevelWorld(levelNum, gameMode);
  truck = createTruck(world, save.upgrades, spec);
  rivals = gameMode === 'RACE' ? createRivals(world, levelNum) : [];

  scene3d.setPlayerVehicle(spec, save.upgrades);
  scene3d.buildWorld(world, save.upgrades, rivals);
  scene3d.setCameraMode(cameraMode);

  runCoins = 0;
  runDistance = 0;
  raceTime = 0;
  exhaustTimer = 0;
  wheelDustTimer = 0;
  trackStampDistRear = 0;
  trackStampDistFront = 0;

  rebuildRivalProgressDots();
  syncHud(true);
  updateTitleUI();
}

function rebuildRivalProgressDots() {
  hudRivalDots.innerHTML = '';
  if (gameMode !== 'RACE' || !rivals.length) return;
  for (let i = 0; i < rivals.length; i++) {
    const dot = document.createElement('span');
    dot.className = 'rival-dot';
    dot.style.backgroundColor = rivals[i].paint;
    dot.dataset.idx = String(i);
    hudRivalDots.appendChild(dot);
  }
  const pDot = document.createElement('span');
  pDot.className = 'player-dot';
  pDot.id = 'hud-player-dot';
  hudRivalDots.appendChild(pDot);
}

function computeRaceRank() {
  if (gameMode !== 'RACE' || !truck || !rivals.length) return 1;
  let ahead = 0;
  for (let i = 0; i < rivals.length; i++) {
    if (rivals[i].x > truck.x) ahead++;
  }
  return ahead + 1;
}

function buildFinalStandings() {
  const entries = [
    {
      name: `YOU (${getVehicleById(save.selectedVehicle).name})`,
      paint: getVehicleById(save.selectedVehicle).paint,
      isPlayer: true,
      finished: true,
      finishTime: raceTime,
      x: world.finishX + 10,
    },
  ];
  for (const r of rivals) {
    entries.push({
      name: r.name,
      paint: r.paint,
      isPlayer: false,
      finished: r.finished,
      finishTime: r.finishTime,
      x: r.x,
    });
  }
  entries.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.x - a.x;
  });
  return entries;
}

/* ================= PHASE / OVERLAY MANAGEMENT ================= */
function setPhase(nextPhase) {
  phase = nextPhase;
  hudEl.classList.toggle('hidden', phase !== 'PLAYING');
  overlayTitle.classList.toggle('hidden', phase !== 'TITLE');
  overlayPause.classList.toggle('hidden', phase !== 'PAUSED');
  overlaySettings.classList.toggle('hidden', phase !== 'SETTINGS');
  overlayGameOver.classList.toggle('hidden', phase !== 'GAMEOVER');
  overlayComplete.classList.toggle('hidden', phase !== 'LEVEL_COMPLETE');
  overlayGarage.classList.toggle('hidden', phase !== 'GARAGE');

  if (phase !== 'PLAYING') {
    resetHeldControls();
    audio.updateEngine(false, 0, false, false, false);
  }
  if (phase === 'TITLE') {
    updateTitleUI();
  } else if (phase === 'GARAGE') {
    renderGarage();
  } else if (phase === 'SETTINGS') {
    applySteerModeUI();
  }
}

function resetHeldControls() {
  input.gas = false;
  input.brake = false;
  input.nitro = false;
  input.steerLeft = false;
  input.steerRight = false;
  input.arrowLeft = false;
  input.arrowRight = false;
  input.wheelSteer = 0;
  input.wheelDragging = false;
  btnGas.classList.remove('pressed');
  btnBrake.classList.remove('pressed');
  btnNitro.classList.remove('pressed');
  btnSteerLeft.classList.remove('pressed');
  btnSteerRight.classList.remove('pressed');
}

function startRun(levelNum = getActiveLevelNumber(), mode = gameMode) {
  audio.init();
  loadStage(levelNum, mode);
  setPhase('PLAYING');
  pushToast(
    mode === 'RACE' ? `RACE ${levelNum} · 10 RIVALS GO!` : `STAGE ${levelNum} · ${world.biome.name.toUpperCase()}`,
    mode === 'RACE' ? '#38bdf8' : '#fbbf24'
  );
}

function openGarage(returnTo) {
  garageReturnPhase = returnTo;
  setPhase('GARAGE');
}

function openSettings(returnTo) {
  settingsReturnPhase = returnTo;
  setPhase('SETTINGS');
}

/* ================= TITLE SCREEN UI ================= */
function updateTitleUI() {
  const veh = getVehicleById(save.selectedVehicle);
  el('mode-offroad-tag').textContent = `STAGE ${save.currentLevel} · BEST ${save.bestLevel}`;
  el('mode-race-tag').textContent = `RACE ${save.raceLevel} · 10 RIVALS`;

  const offBtn = el('mode-btn-offroad');
  const raceBtn = el('mode-btn-race');
  offBtn.classList.toggle('selected-offroad', gameMode === 'OFFROAD');
  raceBtn.classList.toggle('selected-race', gameMode === 'RACE');

  const playBtn = el('btn-play');
  if (gameMode === 'RACE') {
    playBtn.textContent = `START RALLY RACE ${save.raceLevel} (10 RIVALS)`;
    playBtn.className = 'btn btn-race';
  } else {
    playBtn.textContent = `START OFF-ROAD STAGE ${save.currentLevel}`;
    playBtn.className = 'btn btn-primary';
  }

  el('title-car-swatch').style.backgroundColor = veh.paint;
  el('title-car-name').textContent = veh.name;
  el('title-car-meta').textContent = `${save.coins.toLocaleString()} Coins · ${save.unlockedVehicles.length}/${VEHICLES.length} Cars Unlocked`;
}

/* ================= GARAGE & 6-CAR SHOWROOM UI ================= */
function renderGarage() {
  el('garage-coins').textContent = save.coins.toLocaleString();
  el('tab-vehicles').classList.toggle('active', garageTab === 'VEHICLES');
  el('tab-upgrades').classList.toggle('active', garageTab === 'UPGRADES');

  const vehPanel = el('garage-vehicles-panel');
  const upgPanel = el('garage-upgrades-panel');
  vehPanel.classList.toggle('hidden', garageTab !== 'VEHICLES');
  upgPanel.classList.toggle('hidden', garageTab !== 'UPGRADES');

  // Render 6 Vehicles Showroom
  vehPanel.innerHTML = '';
  for (const veh of VEHICLES) {
    const owned = save.unlockedVehicles.includes(veh.id);
    const selected = save.selectedVehicle === veh.id;
    const canAfford = save.coins >= veh.price;

    const card = document.createElement('div');
    card.className = `vehicle-card${selected ? ' selected' : ''}`;

    const top = document.createElement('div');
    top.className = 'veh-top';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'veh-name-wrap';
    const swatch = document.createElement('span');
    swatch.className = 'car-swatch';
    swatch.style.backgroundColor = veh.paint;
    const nameEl = document.createElement('span');
    nameEl.className = 'veh-name';
    nameEl.textContent = veh.name;
    nameWrap.append(swatch, nameEl);

    const badge = document.createElement('span');
    badge.className = `veh-badge${selected ? ' active' : ''}`;
    badge.textContent = selected ? 'EQUIPPED' : owned ? 'OWNED' : `$${veh.price}`;
    top.append(nameWrap, badge);

    const tagline = document.createElement('p');
    tagline.className = 'veh-tagline';
    tagline.textContent = veh.tagline;

    const stats = document.createElement('div');
    stats.className = 'stat-bars';
    const statList = [
      ['POWER', veh.stats.power, false],
      ['SPEED', veh.stats.speed, false],
      ['GRIP', veh.stats.grip, false],
      ['NITRO', veh.stats.nitro, true],
    ];
    for (const [label, val, isNitro] of statList) {
      const item = document.createElement('div');
      item.className = 'stat-item';
      const row = document.createElement('div');
      row.className = 'stat-row';
      const lSpan = document.createElement('span');
      lSpan.textContent = label;
      const vSpan = document.createElement('span');
      vSpan.className = 'tabular';
      vSpan.textContent = String(val);
      row.append(lSpan, vSpan);
      const track = document.createElement('div');
      track.className = 'stat-track';
      const fill = document.createElement('div');
      fill.className = `stat-fill${isNitro ? ' nitro' : ''}`;
      fill.style.width = `${val}%`;
      track.appendChild(fill);
      item.append(row, track);
      stats.appendChild(item);
    }

    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    if (selected) {
      actionBtn.className = 'btn btn-secondary btn-small';
      actionBtn.textContent = 'SELECTED';
      actionBtn.disabled = true;
    } else if (owned) {
      actionBtn.className = 'btn btn-primary btn-small';
      actionBtn.textContent = 'SELECT VEHICLE';
      actionBtn.addEventListener('click', () => {
        audio.init();
        audio.playUpgrade();
        save.selectedVehicle = veh.id;
        persistSave(save);
        scene3d.setPlayerVehicle(veh, save.upgrades);
        renderGarage();
        updateTitleUI();
      });
    } else {
      actionBtn.className = canAfford ? 'btn btn-race btn-small' : 'btn btn-secondary btn-small';
      actionBtn.textContent = `BUY · $${veh.price}`;
      actionBtn.disabled = !canAfford;
      actionBtn.addEventListener('click', () => {
        if (save.coins < veh.price) return;
        audio.init();
        audio.playUpgrade();
        save.coins -= veh.price;
        save.unlockedVehicles.push(veh.id);
        save.selectedVehicle = veh.id;
        persistSave(save);
        scene3d.setPlayerVehicle(veh, save.upgrades);
        pushToast(`UNLOCKED ${veh.name.toUpperCase()}!`, '#38bdf8');
        renderGarage();
        updateTitleUI();
      });
    }

    card.append(top, tagline, stats, actionBtn);
    vehPanel.appendChild(card);
  }

  // Render 4 Performance Upgrades
  upgPanel.innerHTML = '';
  for (const def of UPGRADE_DEFS) {
    const lvl = save.upgrades[def.key];
    const isMax = lvl >= MAX_UPGRADE_LEVEL;
    const cost = getUpgradeCost(def, lvl);
    const canAfford = !isMax && save.coins >= cost;

    const card = document.createElement('div');
    card.className = 'upgrade-card';

    const head = document.createElement('div');
    head.className = 'upg-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'upg-name';
    nameEl.textContent = def.name;
    const lvlEl = document.createElement('span');
    lvlEl.className = 'upg-lvl tabular';
    lvlEl.textContent = `LV ${lvl} / ${MAX_UPGRADE_LEVEL}`;
    head.append(nameEl, lvlEl);

    const descEl = document.createElement('p');
    descEl.className = 'upg-desc';
    descEl.textContent = def.desc;

    const pips = document.createElement('div');
    pips.className = 'upg-pips';
    for (let i = 1; i <= MAX_UPGRADE_LEVEL; i++) {
      const pip = document.createElement('div');
      pip.className = `upg-pip${i <= lvl ? ' filled' : ''}`;
      pips.appendChild(pip);
    }

    const foot = document.createElement('div');
    foot.className = 'upg-foot';
    const statEl = document.createElement('span');
    statEl.className = 'upg-stat tabular';
    statEl.textContent = def.statText(lvl);

    const buyBtn = document.createElement('button');
    buyBtn.type = 'button';
    buyBtn.className = isMax ? 'btn btn-secondary btn-small' : canAfford ? 'btn btn-primary btn-small' : 'btn btn-secondary btn-small';
    buyBtn.textContent = isMax ? 'MAXED' : `UPGRADE $${cost}`;
    buyBtn.disabled = isMax || !canAfford;
    buyBtn.addEventListener('click', () => {
      if (isMax || save.coins < cost) return;
      audio.init();
      audio.playUpgrade();
      save.coins -= cost;
      save.upgrades[def.key] = lvl + 1;
      persistSave(save);
      scene3d.applyUpgradeVisuals(save.upgrades);
      pushToast(`${def.name.toUpperCase()} LV ${lvl + 1}`, '#fbbf24');
      renderGarage();
      updateTitleUI();
    });

    foot.append(statEl, buyBtn);
    card.append(head, descEl, pips, foot);
    upgPanel.appendChild(card);
  }
}

/* ================= HUD SYNCHRONIZATION (20 Hz) ================= */
function syncHud(force = false) {
  if (!world || !truck) return;
  if (!force && phase !== 'PLAYING') return;

  // Fuel
  const fuelPct = clamp((truck.fuel / Math.max(1, truck.maxFuel)) * 100, 0, 100);
  const lowFuel = fuelPct < 24;
  fuelCard.classList.toggle('low-fuel', lowFuel);
  fuelText.textContent = `${Math.round(fuelPct)}%`;
  fuelText.className = `gauge-value tabular${lowFuel ? ' low' : ''}`;
  fuelFill.style.width = `${fuelPct.toFixed(1)}%`;
  fuelFill.className = `gauge-fill ${fuelPct < 24 ? 'fuel-fill-low' : fuelPct < 52 ? 'fuel-fill-mid' : 'fuel-fill-ok'}`;

  // Limited-use Nitro + Mandatory Cooldown
  const nitroPct = clamp((truck.nitro / Math.max(1, truck.maxNitro)) * 100, 0, 100);
  const nitroCooldown = truck.nitroCooldown;
  const nitroReady = !truck.nitroActive && nitroCooldown <= 0 && nitroPct >= 35;
  nitroCard.classList.toggle('nitro-active', truck.nitroActive);
  nitroFill.style.width = `${nitroPct.toFixed(1)}%`;

  if (truck.nitroActive) {
    nitroText.textContent = 'BOOST!';
    nitroText.className = 'gauge-value nitro-on tabular';
    nitroFill.className = 'gauge-fill nitro-fill-on';
    btnNitro.className = 'pedal-btn pedal-nitro active';
    btnNitroLabel.textContent = 'BOOST';
  } else if (nitroCooldown > 0) {
    nitroText.textContent = `COOL ${nitroCooldown.toFixed(1)}s`;
    nitroText.className = 'gauge-value nitro-cd tabular';
    nitroFill.className = 'gauge-fill nitro-fill-cd';
    btnNitro.className = 'pedal-btn pedal-nitro locked';
    btnNitroLabel.textContent = `${nitroCooldown.toFixed(1)}s`;
  } else if (nitroReady) {
    nitroText.textContent = `${Math.round(nitroPct)}% READY`;
    nitroText.className = 'gauge-value nitro-ready tabular';
    nitroFill.className = 'gauge-fill nitro-fill-ready';
    btnNitro.className = 'pedal-btn pedal-nitro';
    btnNitroLabel.textContent = 'NITRO';
  } else {
    nitroText.textContent = `${Math.round(nitroPct)}% CHG`;
    nitroText.className = 'gauge-value tabular';
    nitroFill.className = 'gauge-fill nitro-fill-low';
    btnNitro.className = 'pedal-btn pedal-nitro locked';
    btnNitroLabel.textContent = `${Math.round(nitroPct)}%`;
  }

  // Coins
  hudCoins.textContent = save.coins.toLocaleString();

  // Distance & Race Progress
  const distM = clamp(Math.floor(Math.max(0, truck.x) / PX_PER_METER), 0, world.lengthMeters);
  const progressPct = clamp((truck.x / world.finishX) * 100, 0, 100);
  hudDistLabel.textContent = `${distM} / ${world.lengthMeters}m`;
  hudProgressFill.style.width = `${progressPct.toFixed(1)}%`;
  hudProgressFill.classList.toggle('race', gameMode === 'RACE');

  if (gameMode === 'RACE') {
    const rank = computeRaceRank();
    hudRankBadge.classList.remove('hidden');
    hudRankBadge.classList.toggle('podium', rank <= 3);
    hudRankBadge.textContent = `${rank}/11`;
    hudStageLabel.textContent = `RACE ${world.level} · ${world.biome.name.toUpperCase()}`;

    const dots = hudRivalDots.querySelectorAll('.rival-dot');
    for (let i = 0; i < dots.length; i++) {
      const r = rivals[i];
      if (!r) continue;
      const rp = clamp((r.x / world.finishX) * 100, 0, 100);
      dots[i].style.left = `${rp.toFixed(1)}%`;
    }
    const pDot = el('hud-player-dot');
    if (pDot) pDot.style.left = `${progressPct.toFixed(1)}%`;
  } else {
    hudRankBadge.classList.add('hidden');
    hudStageLabel.textContent = `LVL ${world.level} · ${world.biome.name.toUpperCase()}`;
  }

  // Compact Transparent Circular Speedometer
  hudSpeed.textContent = String(truck.speedKmh);
  const speedFrac = clamp(truck.speedKmh / 145, 0, 1);
  speedoRingArc.setAttribute('stroke-dashoffset', (182.2 * (1 - speedFrac)).toFixed(1));
  speedoRingArc.setAttribute(
    'stroke',
    truck.nitroActive ? 'rgba(56, 189, 248, 0.95)' : speedFrac > 0.78 ? 'rgba(248, 113, 113, 0.95)' : 'rgba(255, 255, 255, 0.9)'
  );

  // Steering visual feedback (Wheel / Tilt meter) & 360° Camera Yaw
  const wheelDeg = truck.steer * 120;
  steerSvg.style.transform = `rotate(${wheelDeg.toFixed(1)}deg)`;
  if (tiltMeterDot) {
    const pct = 50 + clamp(truck.steer, -1, 1) * 44;
    tiltMeterDot.style.left = `${pct.toFixed(1)}%`;
  }
  camAngleLabel.textContent = `${scene3d.getYawDegrees()}°`;
}

/* ================= END-OF-RUN OVERLAYS ================= */
function triggerGameOver() {
  audio.playCrash();
  const distM = Math.max(0, Math.floor(truck.maxXReached / PX_PER_METER));
  runDistance = distM;
  persistSave(save);

  el('go-reason').textContent = truck.crashReason || 'Wrecked';
  el('go-subtitle').textContent =
    truck.crashReason === 'Out of Fuel'
      ? 'Watch for red Jerrycans along the ridge or upgrade your Fuel Tank.'
      : 'Balance throttle over crests, steer around rocks, or upgrade Suspension.';
  el('go-dist').textContent = `${distM}m`;
  el('go-coins').textContent = `+${runCoins}`;
  el('go-bank').textContent = save.coins.toLocaleString();
  setPhase('GAMEOVER');
}

function triggerStageComplete() {
  audio.playVictory();
  scene3d.spawnConfetti(truck.x, truck.y - 40);

  const standingsEl = el('comp-standings');

  if (gameMode === 'RACE') {
    const standings = buildFinalStandings();
    const playerIndex = standings.findIndex((s) => s.isPlayer);
    const rank = playerIndex >= 0 ? playerIndex + 1 : 1;
    const podiumBonus = rank === 1 ? 650 : rank === 2 ? 420 : rank === 3 ? 280 : 140;
    const totalBonus = podiumBonus + (world.level - 1) * 90;

    save.coins += totalBonus;
    if (rank <= 3) {
      save.raceLevel += 1;
      save.bestRaceLevel = Math.max(save.bestRaceLevel, save.raceLevel);
    }
    persistSave(save);

    el('comp-eyebrow').textContent = `RALLY RACE ${world.level} FINISHED`;
    el('comp-title').textContent =
      rank === 1 ? '1st Place Victory!' : rank <= 3 ? `${formatOrdinal(rank)} Place Podium!` : `Finished ${formatOrdinal(rank)} / 11`;
    el('comp-subtitle').textContent =
      rank <= 3
        ? `You beat ${11 - rank} mountain rivals in ${raceTime.toFixed(1)}s — next championship unlocked!`
        : `Finish Top 3 to unlock Race ${world.level + 1}, or upgrade your car in the Garage.`;
    el('comp-stat1-label').textContent = `${formatOrdinal(rank)} Prize`;
    el('comp-stat1-val').textContent = `+${totalBonus}`;
    el('comp-stat2-val').textContent = `+${runCoins}`;
    el('comp-stat3-val').textContent = save.coins.toLocaleString();
    el('btn-comp-next').textContent = rank <= 3 ? `NEXT RACE ${save.raceLevel}` : `RETRY RACE ${world.level}`;

    // Render 11-car leaderboard cleanly
    standingsEl.innerHTML = '';
    standingsEl.classList.remove('hidden');
    standings.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = `standing-row${entry.isPlayer ? ' is-player' : ''}`;

      const left = document.createElement('div');
      left.className = 'standing-left';
      const pos = document.createElement('span');
      pos.className = `standing-pos tabular${idx < 3 ? ' top3' : ''}`;
      pos.textContent = `#${idx + 1}`;
      const dot = document.createElement('span');
      dot.className = 'standing-dot';
      dot.style.backgroundColor = entry.paint;
      const name = document.createElement('span');
      name.textContent = entry.name;
      left.append(pos, dot, name);

      const right = document.createElement('span');
      right.className = 'tabular';
      right.textContent = entry.finished
        ? `${entry.finishTime.toFixed(1)}s`
        : `${Math.max(0, Math.round((world.finishX - entry.x) / PX_PER_METER))}m left`;
      row.append(left, right);
      standingsEl.appendChild(row);
    });
  } else {
    const stageBonus = 220 + (world.level - 1) * 110;
    save.coins += stageBonus;
    save.currentLevel += 1;
    save.bestLevel = Math.max(save.bestLevel, save.currentLevel);
    persistSave(save);

    standingsEl.classList.add('hidden');
    el('comp-eyebrow').textContent = `STAGE ${world.level} CLEARED`;
    el('comp-title').textContent = `${world.biome.name} Conquered!`;
    el('comp-subtitle').textContent = `Reached ${world.lengthMeters}m summit. Next stage features steeper trails and bigger rewards.`;
    el('comp-stat1-label').textContent = 'Stage Bonus';
    el('comp-stat1-val').textContent = `+${stageBonus}`;
    el('comp-stat2-val').textContent = `+${runCoins}`;
    el('comp-stat3-val').textContent = save.coins.toLocaleString();
    el('btn-comp-next').textContent = `NEXT STAGE ${save.currentLevel}`;
  }

  setPhase('LEVEL_COMPLETE');
}

/* ================= SIMULATION STEP (60 Hz) ================= */
function stepSimulation(dt) {
  if (!world || !truck) return;

  // Camera keyboard orbit (Q / E)
  if (input.orbitLeft) scene3d.nudgeOrbitYaw(-dt * 1.85);
  if (input.orbitRight) scene3d.nudgeOrbitYaw(dt * 1.85);

  if (phase !== 'PLAYING') {
    return;
  }

  raceTime += dt;

  // Combine keyboard steering + selected on-screen steering mode (Wheel / Arrows / Phone Tilt)
  const keySteer = (input.steerRight ? 1 : 0) - (input.steerLeft ? 1 : 0);
  let steerCmd = keySteer;
  if (keySteer === 0) {
    if (save.steerMode === 'arrows') {
      steerCmd = (input.arrowRight ? 1 : 0) - (input.arrowLeft ? 1 : 0);
    } else if (save.steerMode === 'tilt') {
      steerCmd = input.tiltSteer;
    } else {
      steerCmd = input.wheelSteer;
    }
  }

  const res = stepPhysics(
    dt,
    world,
    truck,
    {
      gas: input.gas,
      brake: input.brake,
      nitro: input.nitro,
      steer: steerCmd,
    },
    {
      onCrashPoint: (px, py) => {
        scene3d.spawnBurst(px, py, '#f97316', 18, truck.z);
      },
      onStunt: (label, bonus) => {
        runCoins += bonus;
        save.coins += bonus;
        audio.playStunt();
        pushToast(label, '#fde047');
      },
    }
  );

  if (res.nitroStarted) {
    audio.playNitroBurst();
    pushToast('NITRO OVERDRIVE!', '#38bdf8');
  }
  if (res.strongImpact > 0.25) {
    audio.playThud(res.strongImpact);
  }

  // Step 10 AI Rivals in RACE mode
  if (gameMode === 'RACE' && rivals.length > 0) {
    stepRivals(dt, world, rivals, truck, raceTime);
  }

  // Low fuel warning beep
  if (truck.fuel > 0 && truck.fuel / truck.maxFuel < 0.22) {
    truck.lowFuelBeepTimer -= dt;
    if (truck.lowFuelBeepTimer <= 0) {
      truck.lowFuelBeepTimer = 1.45;
      audio.playLowFuelBeep();
    }
  }

  // Pickup collection (Coins, Fuel Jerrycans & Blue Nitro Canisters)
  for (const p of world.pickups) {
    if (p.collected) continue;
    const dx = truck.x - p.x;
    if (Math.abs(dx) > 74) continue;
    const dy = truck.y - p.y;
    const dz = Math.abs(truck.z - p.zOffset);
    if (dx * dx + dy * dy < 68 * 68 && dz < 2.65) {
      p.collected = true;
      if (p.type === 'coin') {
        runCoins += p.value;
        save.coins += p.value;
        audio.playCoin(p.value);
        scene3d.spawnBurst(p.x, p.y, '#fbbf24', 8, p.zOffset);
      } else if (p.type === 'fuel') {
        truck.fuel = truck.maxFuel;
        audio.playFuel();
        scene3d.spawnBurst(p.x, p.y, '#ef4444', 12, p.zOffset);
        pushToast('FUEL FULL!', '#4ade80');
      } else if (p.type === 'nitro') {
        truck.nitro = Math.min(truck.maxNitro, truck.nitro + p.value);
        truck.nitroCooldown = Math.max(0, truck.nitroCooldown - 2.0);
        audio.playNitroPickup();
        scene3d.spawnBurst(p.x, p.y, '#38bdf8', 14, p.zOffset);
        pushToast('NITRO +45%', '#38bdf8');
      }
    }
  }

  // Engine Exhaust Smoke + Blue Nitro Sparks
  exhaustTimer -= dt;
  const exhaustInterval = truck.nitroActive ? 0.025 : res.gas ? 0.055 : 0.14;
  if (exhaustTimer <= 0 && res.hasFuel && !truck.crashed) {
    exhaustTimer = exhaustInterval;
    const tx = physToWorldX(truck.x);
    const ty = physToWorldY(truck.y);
    const cos3 = Math.cos(-truck.angle);
    const sin3 = Math.sin(-truck.angle);
    const exX = tx - 2.95 * cos3 - 0.12 * sin3;
    const exY = ty - 2.95 * sin3 + 0.12 * cos3;
    const col = truck.nitroActive ? '#38bdf8' : res.gas ? '#64748b' : '#cbd5e1';
    scene3d.spawnParticle(
      exX,
      exY,
      truck.z + 0.65,
      -truck.vx * WORLD_SCALE * 0.18 - (truck.nitroActive ? 5.2 : 1.4),
      0.85 + Math.random() * 0.9,
      (Math.random() - 0.5) * 0.8,
      col,
      truck.nitroActive ? 0.9 : res.gas ? 1.15 : 0.72,
      truck.nitroActive ? 0.28 : 0.65,
      -1.6,
      truck.nitroActive ? 0.6 : 1.3
    );
  }

  // Persistent 3D Tire Tread Marks & Dust/Dirt/Mud Spray
  const stepDist = Math.abs(truck.vx) * dt * WORLD_SCALE;
  if (truck.wheels[0].grounded) trackStampDistRear += stepDist;
  if (truck.wheels[1].grounded) trackStampDistFront += stepDist;

  if (trackStampDistRear >= 0.92) {
    trackStampDistRear = 0;
    const w = truck.wheels[0];
    const col = w.inMud ? '#26170e' : '#3d2c1e';
    const cx = physToWorldX(w.contactX);
    const cy = physToWorldY(w.contactY);
    scene3d.stampTireTrack(cx, cy, truck.z - 1.42, w.nx, w.ny, truck.yaw, col, 1.08);
    scene3d.stampTireTrack(cx, cy, truck.z + 1.42, w.nx, w.ny, truck.yaw, col, 1.08);
  }
  if (trackStampDistFront >= 0.96) {
    trackStampDistFront = 0;
    const w = truck.wheels[1];
    const col = w.inMud ? '#26170e' : '#4a3726';
    const cx = physToWorldX(w.contactX);
    const cy = physToWorldY(w.contactY);
    scene3d.stampTireTrack(cx, cy, truck.z - 1.42, w.nx, w.ny, truck.yaw - truck.steer * 0.4, col, 0.96);
    scene3d.stampTireTrack(cx, cy, truck.z + 1.42, w.nx, w.ny, truck.yaw - truck.steer * 0.4, col, 0.96);
  }

  wheelDustTimer -= dt;
  if (wheelDustTimer <= 0 && Math.abs(truck.vx) > 45) {
    wheelDustTimer = 0.045;
    for (let wi = 0; wi < 2; wi++) {
      const w = truck.wheels[wi];
      if (!w.grounded) continue;
      const cx = physToWorldX(w.contactX);
      const cy = physToWorldY(w.contactY) + 0.16;
      const dir = truck.vx >= 0 ? -1 : 1;
      const sprayCol = w.inMud ? '#3d2515' : world.biome.dirtRoad;
      const count = w.inMud ? 2 : 1;
      for (let s = 0; s < count; s++) {
        const zSide = s === 0 ? -1.42 : 1.42;
        scene3d.spawnParticle(
          cx,
          cy,
          truck.z + zSide,
          dir * (1.8 + Math.random() * 3.4),
          1.4 + Math.random() * (w.inMud ? 3.8 : 2.1),
          (Math.random() - 0.5) * 1.9,
          sprayCol,
          w.inMud ? 0.85 : 0.68,
          w.inMud ? 0.52 : 0.42,
          w.inMud ? 15 : 8,
          w.inMud ? 0.1 : 0.85
        );
      }
    }
  }

  // Update Procedural Web Audio Engine
  audio.updateEngine(true, truck.rpm, res.gas, res.hasFuel, truck.nitroActive);

  // Check Finish or Crash
  if (truck.crashed) {
    triggerGameOver();
  } else if (truck.x >= world.finishX) {
    triggerStageComplete();
  }
}

/* ================= MAIN ANIMATION LOOP (WITH SOFTWARE-GL SYNC GUARD) ================= */
let lastFrameTime = performance.now();
let accumulator = 0;
let pendingFence = null;
const FIXED_DT = 1 / 60;

function animate(now) {
  requestAnimationFrame(animate);

  const gl = scene3d.renderer.getContext();
  if (scene3d.isSoftwareGl && pendingFence && gl instanceof WebGL2RenderingContext) {
    const status = gl.clientWaitSync(pendingFence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) {
      lastFrameTime = now;
      return;
    }
    gl.deleteSync(pendingFence);
    pendingFence = null;
  }

  const frameDt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  simTime += frameDt;
  accumulator += frameDt;

  let steps = 0;
  while (accumulator >= FIXED_DT && steps < 4) {
    stepSimulation(FIXED_DT);
    accumulator -= FIXED_DT;
    steps++;
  }

  if (world && truck) {
    scene3d.syncAndRender(frameDt, simTime, world, truck, phase === 'PLAYING', rivals);
    if (scene3d.isSoftwareGl && gl instanceof WebGL2RenderingContext) {
      pendingFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    }
  }

  hudThrottleTimer += frameDt;
  if (hudThrottleTimer >= 0.05) {
    hudThrottleTimer = 0;
    syncHud(false);
  }
}

/* ================= INPUT & UI EVENT WIRING ================= */
function updateMuteIcon() {
  iconVolOn.classList.toggle('hidden', save.muted);
  iconVolOff.classList.toggle('hidden', !save.muted);
}

function setCameraPreset(mode) {
  cameraMode = mode;
  scene3d.setCameraMode(mode);
  document.querySelectorAll('.cam-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === mode);
  });
}

function cycleCamera() {
  const order = ['CHASE_3D', 'SIDE_3D', 'ORBIT_3D'];
  const next = cameraMode === 'CHASE_3D' ? 'SIDE_3D' : cameraMode === 'SIDE_3D' ? 'ORBIT_360' : 'CHASE_3D';
  setCameraPreset(next);
  pushToast(`CAMERA: ${next.replace('_', ' ')}`, '#cbd5e1');
  return order;
}

// Keyboard bindings (↑/W Gas, ↓/S Brake, ←/A & →/D Steer, Space/Shift Nitro, Q/E 360° Orbit)
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    input.gas = true;
    btnGas.classList.add('pressed');
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    input.brake = true;
    btnBrake.classList.add('pressed');
  } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    input.steerLeft = true;
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    input.steerRight = true;
  } else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    input.nitro = true;
    btnNitro.classList.add('pressed');
  } else if (e.code === 'KeyQ') {
    input.orbitLeft = true;
  } else if (e.code === 'KeyE') {
    input.orbitRight = true;
  } else if (e.code === 'KeyC' && phase === 'PLAYING') {
    cycleCamera();
  } else if (e.code === 'Escape' || e.code === 'KeyP') {
    if (phase === 'PLAYING') setPhase('PAUSED');
    else if (phase === 'PAUSED') setPhase('PLAYING');
  } else if (e.code === 'KeyR' && (phase === 'PLAYING' || phase === 'PAUSED' || phase === 'GAMEOVER')) {
    startRun(getActiveLevelNumber(), gameMode);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    input.gas = false;
    btnGas.classList.remove('pressed');
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    input.brake = false;
    btnBrake.classList.remove('pressed');
  } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    input.steerLeft = false;
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    input.steerRight = false;
  } else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    input.nitro = false;
    btnNitro.classList.remove('pressed');
  } else if (e.code === 'KeyQ') {
    input.orbitLeft = false;
  } else if (e.code === 'KeyE') {
    input.orbitRight = false;
  }
});

window.addEventListener('blur', () => {
  resetHeldControls();
});

// Multi-touch pointer pedal helper
function bindHoldPedal(button, onChange) {
  const activeIds = new Set();
  const update = () => {
    const down = activeIds.size > 0;
    button.classList.toggle('pressed', down);
    onChange(down);
  };
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    audio.init();
    activeIds.add(e.pointerId);
    button.setPointerCapture?.(e.pointerId);
    update();
  });
  const release = (e) => {
    if (!activeIds.has(e.pointerId)) return;
    activeIds.delete(e.pointerId);
    update();
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
}

bindHoldPedal(btnGas, (down) => {
  input.gas = down;
});
bindHoldPedal(btnBrake, (down) => {
  input.brake = down;
});
bindHoldPedal(btnNitro, (down) => {
  input.nitro = down;
});
bindHoldPedal(btnSteerLeft, (down) => {
  input.arrowLeft = down;
});
bindHoldPedal(btnSteerRight, (down) => {
  input.arrowRight = down;
});

/* ================= 3 STEERING MODES (WHEEL / ARROWS / PHONE TILT) ================= */
function applySteerModeUI() {
  const mode = save.steerMode || 'wheel';
  steerModeWheelEl.classList.toggle('hidden', mode !== 'wheel');
  steerModeArrowsEl.classList.toggle('hidden', mode !== 'arrows');
  steerModeTiltEl.classList.toggle('hidden', mode !== 'tilt');
  document.querySelectorAll('.steer-option-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.steer === mode);
  });
  if (tiltStatusNote) {
    tiltStatusNote.classList.toggle('hidden', mode !== 'tilt');
  }
}

let tiltListenerAttached = false;
function handleDeviceOrientation(e) {
  if (save.steerMode !== 'tilt') return;
  const screenAngle =
    typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : typeof window.orientation === 'number'
        ? window.orientation
        : 0;

  let rawDeg = 0;
  if (screenAngle === 90) {
    rawDeg = Number(e.beta) || 0;
  } else if (screenAngle === -90 || screenAngle === 270) {
    rawDeg = -(Number(e.beta) || 0);
  } else {
    rawDeg = Number(e.gamma) || 0;
  }

  input.tiltRawAngle = rawDeg;
  const adjusted = rawDeg - input.tiltZeroOffset;
  // Subtle deadzone of 3 deg for steady straight-line driving, full steer at ~26 deg tilt
  const dead = 3.0;
  const effective = Math.abs(adjusted) <= dead ? 0 : Math.sign(adjusted) * (Math.abs(adjusted) - dead);
  const target = clamp(effective / 24, -1, 1);
  input.tiltSteer = input.tiltSteer + (target - input.tiltSteer) * 0.35;
}

async function enablePhoneTiltSensor() {
  if (typeof window.DeviceOrientationEvent === 'undefined') {
    if (tiltStatusNote) {
      tiltStatusNote.textContent = 'Phone tilt sensor is not available on this device — arrow keys still work.';
    }
    return;
  }
  if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const perm = await window.DeviceOrientationEvent.requestPermission();
      if (perm !== 'granted') {
        if (tiltStatusNote) {
          tiltStatusNote.textContent = 'Motion sensor permission denied. Allow motion access or choose Wheel / Arrows.';
        }
        return;
      }
    } catch {
      // Ignore permission rejection
    }
  }
  if (!tiltListenerAttached) {
    window.addEventListener('deviceorientation', handleDeviceOrientation, true);
    tiltListenerAttached = true;
  }
  input.tiltZeroOffset = input.tiltRawAngle;
  if (tiltStatusNote) {
    tiltStatusNote.textContent = 'Phone Tilt active! Tilt your phone left/right to steer. Tap TILT to re-center.';
  }
}

function selectSteerMode(mode) {
  save.steerMode = mode;
  persistSave(save);
  input.wheelSteer = 0;
  input.arrowLeft = false;
  input.arrowRight = false;
  input.tiltSteer = 0;
  applySteerModeUI();
  if (mode === 'tilt') {
    enablePhoneTiltSensor();
  }
}

document.querySelectorAll('.steer-option-card').forEach((card) => {
  card.addEventListener('click', () => {
    audio.init();
    selectSteerMode(card.dataset.steer);
  });
});

btnTiltCalibrate.addEventListener('click', (e) => {
  e.stopPropagation();
  input.tiltZeroOffset = input.tiltRawAngle;
  input.tiltSteer = 0;
  pushToast('TILT CENTERED', '#38bdf8');
});

// Interactive On-Screen Steering Wheel Pointer Drag
let steerPointerId = null;
function updateWheelFromPointer(clientX, clientY) {
  const rect = steerWheelBtn.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const dx = clientX - cx;
  const dy = clientY - cy;
  const angleFromTop = Math.atan2(dx, -dy);
  input.wheelSteer = clamp(angleFromTop / 1.35, -1, 1);
}

steerWheelBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  audio.init();
  steerPointerId = e.pointerId;
  input.wheelDragging = true;
  steerWheelBtn.setPointerCapture?.(e.pointerId);
  updateWheelFromPointer(e.clientX, e.clientY);
});

steerWheelBtn.addEventListener('pointermove', (e) => {
  if (steerPointerId !== e.pointerId) return;
  updateWheelFromPointer(e.clientX, e.clientY);
});

const releaseSteer = (e) => {
  if (steerPointerId !== e.pointerId) return;
  steerPointerId = null;
  input.wheelDragging = false;
  input.wheelSteer = 0;
};
steerWheelBtn.addEventListener('pointerup', releaseSteer);
steerWheelBtn.addEventListener('pointercancel', releaseSteer);

// Camera Switcher Buttons
document.querySelectorAll('.cam-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setCameraPreset(btn.dataset.cam);
  });
});

// Top-Right Settings, Audio & Pause
btnSettingsHud.addEventListener('click', () => {
  if (phase === 'PLAYING') {
    openSettings('PLAYING');
  }
});

btnMute.addEventListener('click', () => {
  audio.init();
  save.muted = !save.muted;
  audio.setMuted(save.muted);
  persistSave(save);
  updateMuteIcon();
});

btnPause.addEventListener('click', () => {
  if (phase === 'PLAYING') {
    el('pause-heading').textContent = gameMode === 'RACE' ? `Rally Race ${world.level}` : `Stage ${world.level}`;
    setPhase('PAUSED');
  }
});

// Title Overlay Buttons
el('mode-btn-offroad').addEventListener('click', () => {
  gameMode = 'OFFROAD';
  loadStage(save.currentLevel, 'OFFROAD');
});

el('mode-btn-race').addEventListener('click', () => {
  gameMode = 'RACE';
  loadStage(save.raceLevel, 'RACE');
});

el('btn-play').addEventListener('click', () => {
  startRun(getActiveLevelNumber(), gameMode);
});

el('btn-title-garage').addEventListener('click', () => {
  audio.init();
  openGarage('TITLE');
});

el('btn-title-settings').addEventListener('click', () => {
  audio.init();
  openSettings('TITLE');
});

// Pause Overlay Buttons
el('btn-resume').addEventListener('click', () => setPhase('PLAYING'));
el('btn-pause-restart').addEventListener('click', () => startRun(getActiveLevelNumber(), gameMode));
el('btn-pause-settings').addEventListener('click', () => openSettings('PAUSED'));
el('btn-pause-garage').addEventListener('click', () => openGarage('PAUSED'));
el('btn-pause-title').addEventListener('click', () => {
  loadStage(getActiveLevelNumber(), gameMode);
  setPhase('TITLE');
});

// Settings Overlay Done Button
el('btn-settings-done').addEventListener('click', () => {
  setPhase(settingsReturnPhase);
});

// Game Over Overlay Buttons
el('btn-go-retry').addEventListener('click', () => startRun(getActiveLevelNumber(), gameMode));
el('btn-go-garage').addEventListener('click', () => openGarage('GAMEOVER'));
el('btn-go-title').addEventListener('click', () => {
  loadStage(getActiveLevelNumber(), gameMode);
  setPhase('TITLE');
});

// Level Complete Overlay Buttons
el('btn-comp-next').addEventListener('click', () => startRun(getActiveLevelNumber(), gameMode));
el('btn-comp-garage').addEventListener('click', () => openGarage('LEVEL_COMPLETE'));
el('btn-comp-title').addEventListener('click', () => {
  loadStage(getActiveLevelNumber(), gameMode);
  setPhase('TITLE');
});

// Garage Tabs & Buttons
el('tab-vehicles').addEventListener('click', () => {
  garageTab = 'VEHICLES';
  renderGarage();
});
el('tab-upgrades').addEventListener('click', () => {
  garageTab = 'UPGRADES';
  renderGarage();
});
el('btn-garage-drive').addEventListener('click', () => {
  startRun(getActiveLevelNumber(), gameMode);
});
el('btn-garage-back').addEventListener('click', () => {
  setPhase(garageReturnPhase);
});

// Window Resize
window.addEventListener('resize', () => {
  scene3d.resize();
});

// Boot World & Start Loop
applySteerModeUI();
if (save.steerMode === 'tilt' && typeof window.DeviceOrientationEvent !== 'undefined' && typeof window.DeviceOrientationEvent.requestPermission !== 'function') {
  window.addEventListener('deviceorientation', handleDeviceOrientation, true);
  tiltListenerAttached = true;
}
loadStage(save.currentLevel, 'OFFROAD');
setPhase('TITLE');
requestAnimationFrame(animate);
