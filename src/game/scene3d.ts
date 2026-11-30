import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BiomePalette,
  CameraMode,
  LevelWorld,
  RivalCar,
  TruckState,
  Upgrades,
  VEHICLES,
  VehicleSpec,
  WORLD_SCALE,
  clamp,
  getVehicleById,
  lerp,
  physToWorldX,
  physToWorldY,
} from './types';
import { buildVehicleBody, createRealisticWheel } from './vehicleBuilder';

// Pre-allocated math helpers (zero per-frame GC)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();
const _col2 = new THREE.Color();

interface Particle3D {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  life: number;
  maxLife: number;
  gravity: number;
  color: THREE.Color;
}

interface BridgeVisual {
  planks: THREE.Mesh[];
  ropeLeft: THREE.Line;
  ropeRight: THREE.Line;
}

interface PickupVisual {
  id: number;
  type: 'coin' | 'fuel' | 'nitro';
  mesh: THREE.Object3D;
}

interface RivalVisual {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  nitroFlames: THREE.Group;
  shadow: THREE.Mesh;
}

export class Scene3D {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;

  private container: HTMLElement;
  private envMap: THREE.Texture | null = null;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private sunDisc: THREE.Mesh;
  private cloudGroup: THREE.Group;

  // Dynamic level group (disposed cleanly on level rebuild)
  private worldGroup: THREE.Group;
  private bridgeVisuals: BridgeVisual[] = [];
  private boulderMeshes: THREE.Mesh[] = [];
  private pickupVisuals: PickupVisual[] = [];
  private rivalVisuals: RivalVisual[] = [];
  private finishBanner: THREE.Mesh | null = null;

  // 4x4 Truck composite rig (hot-swappable across 6 realistic vehicles!)
  private currentVehicleSpec: VehicleSpec = VEHICLES[0];
  private truckGroup: THREE.Group;
  private chassisGroup: THREE.Group;
  private bodyMeshRoot: THREE.Group;
  private driverHead: THREE.Group;
  private cabSteeringWheel: THREE.Group;
  private wheelGroups: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // RL, RR, FL, FR
  private springMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private shockMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private contactShadow: THREE.Mesh;
  private headlightBeams: THREE.Group;
  private spareCanMesh: THREE.Group;
  private dualExhaustMesh: THREE.Mesh;
  private nitroFlames: THREE.Group;
  private brakeLightsMat: THREE.MeshStandardMaterial;
  private springMat: THREE.MeshStandardMaterial;
  private rimMat: THREE.MeshStandardMaterial;
  private tireMat: THREE.MeshStandardMaterial;

  // 3D Instanced Particle Pool (Exhaust Smoke + Dust + Dirt + Mud)
  private readonly maxParticles = 420;
  private particles: Particle3D[] = [];
  private particleInstanced: THREE.InstancedMesh;

  // 3D Persistent Tire Tread Tracks Pool (изи чархҳо)
  private readonly maxTireTracks = 420;
  private tireTrackCursor = 0;
  private tireTrackInstanced: THREE.InstancedMesh;
  private tireTrackTex: THREE.CanvasTexture;

  // 360-Degree Orbit Camera State (defaults to elevated 3D Chase view for intuitive Left/Right steering!)
  public cameraMode: CameraMode = 'CHASE_3D';
  private camYaw = -Math.PI * 0.48; // radians: 0 = side view (+Z), -PI/2 = behind chase cam, full 360° orbit!
  private camYawTarget = -Math.PI * 0.48;
  private camPitch = 0.28; // radians above horizon
  private camPitchTarget = 0.28;
  private camDist = 14.8;
  private camDistTarget = 14.8;
  private camTargetPos = new THREE.Vector3(6, 2, 0);
  private autoOrbitSpin = false;

  // Pointer drag state for 360° camera rotation
  private dragPointerId: number | null = null;
  private dragLastX = 0;
  private dragLastY = 0;
  private pinchDist = 0;
  private activeTouches = new Map<number, { x: number; y: number }>();

  // Procedural reusable textures
  private roadTex: THREE.CanvasTexture;
  private checkerTex: THREE.CanvasTexture;
  private shadowTex: THREE.CanvasTexture;

  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(container: HTMLElement) {
    this.container = container;

    // Detect software WebGL (SwiftShader / llvmpipe / WARP)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    // Full crisp High-DPI rendering on mobile & desktop GPUs
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.5));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#d9d8cc', 0.0055);

    this.camera = new THREE.PerspectiveCamera(
      48,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.3,
      520
    );

    // Procedural Studio Environment Map for metallic rims, coins, & clearcoat paint
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    pmrem.dispose();

    // Balanced Outdoor 3-Point Rig
    this.hemiLight = new THREE.HemisphereLight('#a8d5f7', '#6b5336', 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2cc', 2.05);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.camera.left = -28;
    this.sunLight.shadow.camera.right = 28;
    this.sunLight.shadow.camera.top = 24;
    this.sunLight.shadow.camera.bottom = -24;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.022;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#b7dcff', 0.55);
    this.rimLight.position.set(-18, 16, -24);
    this.scene.add(this.rimLight);

    // Procedural Textures
    this.roadTex = this.createNoiseTexture();
    this.checkerTex = this.createCheckerTexture();
    this.shadowTex = this.createContactShadowTexture();
    this.tireTrackTex = this.createTireTrackTexture();

    // Sky Dome + Sun + Clouds
    const skyBuild = this.createSkyRig();
    this.skyDome = skyBuild.dome;
    this.sunDisc = skyBuild.sun;
    this.cloudGroup = skyBuild.clouds;
    this.scene.add(this.skyDome);
    this.scene.add(this.sunDisc);
    this.scene.add(this.cloudGroup);

    // Level World Group
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    // Composite Realistic 4x4 Vehicle Rig
    const truckRig = this.buildTruckRig(this.currentVehicleSpec);
    this.truckGroup = truckRig.root;
    this.chassisGroup = truckRig.chassis;
    this.bodyMeshRoot = truckRig.bodyMeshRoot;
    this.driverHead = truckRig.driverHead;
    this.cabSteeringWheel = truckRig.cabSteeringWheel;
    this.wheelGroups = truckRig.wheels;
    this.springMeshes = truckRig.springs;
    this.shockMeshes = truckRig.shocks;
    this.contactShadow = truckRig.contactShadow;
    this.headlightBeams = truckRig.headlightBeams;
    this.spareCanMesh = truckRig.spareCan;
    this.dualExhaustMesh = truckRig.dualExhaust;
    this.nitroFlames = truckRig.nitroFlames;
    this.brakeLightsMat = truckRig.brakeLightsMat;
    this.springMat = truckRig.springMat;
    this.rimMat = truckRig.rimMat;
    this.tireMat = truckRig.tireMat;
    this.scene.add(this.truckGroup);
    this.scene.add(this.contactShadow);

    // Persistent 3D Tire Tread Marks Pool
    const trackGeo = new THREE.PlaneGeometry(1.05, 0.56);
    trackGeo.rotateX(-Math.PI / 2);
    const trackMat = new THREE.MeshBasicMaterial({
      map: this.tireTrackTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.tireTrackInstanced = new THREE.InstancedMesh(trackGeo, trackMat, this.maxTireTracks);
    this.tireTrackInstanced.frustumCulled = false;
    this.tireTrackInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxTireTracks; i++) {
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.tireTrackInstanced.setMatrixAt(i, _dummy.matrix);
      this.tireTrackInstanced.setColorAt(i, _col.set('#3d2c1e'));
    }
    this.tireTrackInstanced.instanceMatrix.needsUpdate = true;
    if (this.tireTrackInstanced.instanceColor) this.tireTrackInstanced.instanceColor.needsUpdate = true;
    this.scene.add(this.tireTrackInstanced);

    // Instanced 3D Particle Pool
    const pGeo = new THREE.DodecahedronGeometry(0.18, 0);
    const pMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
    this.particleInstanced = new THREE.InstancedMesh(pGeo, pMat, this.maxParticles);
    this.particleInstanced.frustumCulled = false;
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 1,
        grow: 0,
        life: 0,
        maxLife: 1,
        gravity: 9.8,
        color: new THREE.Color('#8c6643'),
      });
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleInstanced.setMatrixAt(i, _dummy.matrix);
      this.particleInstanced.setColorAt(i, _col.set('#ffffff'));
    }
    this.particleInstanced.instanceMatrix.needsUpdate = true;
    if (this.particleInstanced.instanceColor) this.particleInstanced.instanceColor.needsUpdate = true;
    this.scene.add(this.particleInstanced);

    // 360-degree camera drag + zoom bindings directly on the canvas
    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);
    this.boundPointerUp = this.onPointerUp.bind(this);
    this.boundWheel = this.onWheel.bind(this);
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
    };
    this.boundContextRestored = () => {
      this.resize();
    };

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    dom.addEventListener('wheel', this.boundWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.boundContextLost);
    dom.addEventListener('webglcontextrestored', this.boundContextRestored);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  /* ================= 360° CAMERA CONTROLS ================= */
  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.autoOrbitSpin = mode === 'ORBIT_360';
    if (mode === 'SIDE_3D') {
      this.camYawTarget = 0.14; // Rich 3/4 side perspective showing full 3D depth
      this.camPitchTarget = 0.24;
      this.camDistTarget = 17.5;
    } else if (mode === 'CHASE_3D') {
      this.camYawTarget = -Math.PI * 0.48; // Elevated rear-rally chase camera for crisp wide-road steering
      this.camPitchTarget = 0.28;
      this.camDistTarget = 14.8;
    } else if (mode === 'ORBIT_360') {
      this.camPitchTarget = 0.34;
      this.camDistTarget = 16.5;
    }
  }

  public nudgeOrbitYaw(deltaRad: number): void {
    this.autoOrbitSpin = false;
    this.camYawTarget += deltaRad;
  }

  public resetCamera(): void {
    this.setCameraMode('CHASE_3D');
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activeTouches.size === 1) {
      this.dragPointerId = e.pointerId;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
    } else if (this.activeTouches.size === 2) {
      const pts = Array.from(this.activeTouches.values());
      this.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.activeTouches.has(e.pointerId)) return;
    this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activeTouches.size === 2) {
      const pts = Array.from(this.activeTouches.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.pinchDist > 0) {
        const delta = this.pinchDist - dist;
        this.camDistTarget = clamp(this.camDistTarget + delta * 0.045, 9.5, 29);
      }
      this.pinchDist = dist;
      return;
    }

    if (this.dragPointerId !== e.pointerId) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;

    if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
      this.autoOrbitSpin = false;
      this.camYawTarget -= dx * 0.0085;
      this.camPitchTarget = clamp(this.camPitchTarget + dy * 0.0065, 0.08, 1.16);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    this.activeTouches.delete(e.pointerId);
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
    }
    if (this.activeTouches.size < 2) {
      this.pinchDist = 0;
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.camDistTarget = clamp(this.camDistTarget + e.deltaY * 0.012, 9.5, 29);
  }

  /* ================= HD 512px PROCEDURAL TEXTURES ================= */
  private createNoiseTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#dcdcdc';
    g.fillRect(0, 0, 512, 512);

    // Rich organic soil/grass micro-grain
    for (let i = 0; i < 11000; i++) {
      const v = 175 + Math.floor(Math.random() * 68);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(Math.random() * 512, Math.random() * 512, 1.5 + Math.random() * 3, 1.5 + Math.random() * 3);
    }

    // Fine scattered dirt pebbles for crisp ground motion cues
    for (let i = 0; i < 420; i++) {
      const shade = Math.random() < 0.5 ? 145 : 235;
      g.fillStyle = `rgba(${shade},${shade},${shade},0.48)`;
      g.beginPath();
      g.ellipse(
        Math.random() * 512,
        Math.random() * 512,
        2 + Math.random() * 4,
        1.4 + Math.random() * 2.5,
        Math.random() * Math.PI,
        0,
        Math.PI * 2
      );
      g.fill();
    }

    // Crisp dual off-road tire ruts along the trail center
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(0, 184, 512, 40);
    g.fillRect(0, 290, 512, 40);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(96, 12);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  private createCheckerTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    const sq = 16;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 16; x++) {
        g.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#0f172a';
        g.fillRect(x * sq, y * sq, sq, sq);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createTireTrackTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 128, 64);

    g.fillStyle = 'rgba(255,255,255,0.44)';
    g.fillRect(4, 6, 120, 52);

    // Crisp off-road 4x4 knobby chevron lugs
    g.fillStyle = 'rgba(255,255,255,0.92)';
    for (let x = 8; x < 118; x += 22) {
      g.fillRect(x, 6, 11, 20);
      g.fillRect(x + 8, 38, 11, 20);
      g.fillRect(x + 4, 24, 9, 16);
    }

    const edgeGrad = g.createLinearGradient(0, 0, 128, 0);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,1)');
    edgeGrad.addColorStop(0.16, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(0.84, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = edgeGrad;
    g.fillRect(0, 0, 128, 64);
    g.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  /* ================= REALISTIC SKY DOME, SUN CORONA & VOLUMETRIC CLOUDS ================= */
  private createSkyRig() {
    const geo = new THREE.SphereGeometry(340, 32, 20);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const dome = new THREE.Mesh(geo, mat);

    const sunGeo = new THREE.SphereGeometry(13, 18, 18);
    const sunMat = new THREE.MeshBasicMaterial({ color: '#fff5d6', fog: false });
    const sun = new THREE.Mesh(sunGeo, sunMat);
    // Soft glowing atmospheric corona halo around the sun
    const haloGeo = new THREE.SphereGeometry(26, 16, 16);
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    sun.add(new THREE.Mesh(haloGeo, haloMat));

    const clouds = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.96,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
      fog: false,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < 28; i++) {
      const cluster = new THREE.Group();
      const angle = (i / 28) * Math.PI * 2;
      const rad = 115 + (i % 5) * 34;
      cluster.position.set(Math.cos(angle) * rad, 44 + (i % 5) * 14, Math.sin(angle) * rad);
      for (let p = 0; p < 5; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const offset = p - 2;
        m.position.set(offset * 5.8, (2 - Math.abs(offset)) * 1.45, Math.sin(p * 1.7 + i) * 3.4);
        m.scale.set(7.5 + (2 - Math.abs(offset)) * 2.4, 3.6 + (2 - Math.abs(offset)) * 1.3, 6.2);
        cluster.add(m);
      }
      clouds.add(cluster);
    }

    return { dome, sun, clouds };
  }

  private updateSkyBiome(biome: BiomePalette): void {
    const geo = this.skyDome.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position;
    const colAttr = geo.attributes.color as THREE.BufferAttribute;
    const cTop = new THREE.Color(biome.skyTop);
    const cMid = new THREE.Color(biome.skyMid);
    const cBot = new THREE.Color(biome.skyBot);

    for (let i = 0; i < pos.count; i++) {
      const yNorm = clamp(pos.getY(i) / 340, -1, 1);
      if (yNorm >= 0) {
        if (yNorm < 0.35) {
          _col.copy(cBot).lerp(cMid, yNorm / 0.35);
        } else {
          _col.copy(cMid).lerp(cTop, (yNorm - 0.35) / 0.65);
        }
      } else {
        _col.copy(cBot);
      }
      colAttr.setXYZ(i, _col.r, _col.g, _col.b);
    }
    colAttr.needsUpdate = true;

    (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(biome.sunColor);
    this.sunLight.color.set(biome.sunColor);
    this.hemiLight.color.set(biome.hemiSky);
    this.hemiLight.groundColor.set(biome.hemiGround);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(biome.fogColor);
    }
    this.headlightBeams.visible = biome.headlight;
  }

  /* ================= REALISTIC COMPOSITE 3D 4x4 VEHICLE RIG ================= */
  private buildTruckRig(spec: VehicleSpec) {
    const root = new THREE.Group();
    const chassis = new THREE.Group();
    root.add(chassis);

    const chromeMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.18, metalness: 0.92 });
    const springMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.32, metalness: 0.55 });
    const rimMat = new THREE.MeshStandardMaterial({ color: spec.rimColor, roughness: 0.22, metalness: 0.88 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#1b212a', roughness: 0.92, metalness: 0.04 });

    const parts = buildVehicleBody(spec, undefined, undefined, true);
    chassis.add(parts.bodyGroup);

    const wheels: [THREE.Group, THREE.Group, THREE.Group, THREE.Group] = [
      createRealisticWheel(tireMat, rimMat, '#dc2626', true),
      createRealisticWheel(tireMat, rimMat, '#dc2626', true),
      createRealisticWheel(tireMat, rimMat, '#dc2626', true),
      createRealisticWheel(tireMat, rimMat, '#dc2626', true),
    ];
    wheels.forEach((w) => root.add(w));

    // Four Visible 3D Helical Coil Springs + Hydraulic Shock Absorbers
    const helixPts: THREE.Vector3[] = [];
    const turns = 5.5;
    const segs = 44;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const a = t * turns * Math.PI * 2;
      helixPts.push(new THREE.Vector3(Math.cos(a) * 0.22, t - 0.5, Math.sin(a) * 0.22));
    }
    const coilCurve = new THREE.CatmullRomCurve3(helixPts);
    const coilGeo = new THREE.TubeGeometry(coilCurve, 44, 0.055, 6, false);
    const shockGeo = new THREE.CylinderGeometry(0.075, 0.075, 1, 8);

    const springs: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh] = [
      new THREE.Mesh(coilGeo, springMat),
      new THREE.Mesh(coilGeo, springMat),
      new THREE.Mesh(coilGeo, springMat),
      new THREE.Mesh(coilGeo, springMat),
    ];
    const shocks: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh] = [
      new THREE.Mesh(shockGeo, chromeMat),
      new THREE.Mesh(shockGeo, chromeMat),
      new THREE.Mesh(shockGeo, chromeMat),
      new THREE.Mesh(shockGeo, chromeMat),
    ];
    springs.forEach((s) => root.add(s));
    shocks.forEach((s) => root.add(s));

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 4.4),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.56,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;

    return {
      root,
      chassis,
      bodyMeshRoot: parts.bodyGroup,
      driverHead: parts.driverHead,
      cabSteeringWheel: parts.cabSteeringWheel,
      wheels,
      springs,
      shocks,
      contactShadow,
      headlightBeams: parts.headlightBeams,
      spareCan: parts.spareCan,
      dualExhaust: parts.dualExhaust,
      nitroFlames: parts.nitroFlames,
      brakeLightsMat: parts.brakeLightsMat,
      springMat,
      rimMat,
      tireMat,
    };
  }

  public setPlayerVehicle(spec: VehicleSpec, upgrades: Upgrades): void {
    this.currentVehicleSpec = spec;
    // Dispose old body shell cleanly
    this.chassisGroup.remove(this.bodyMeshRoot);
    this.bodyMeshRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });

    const parts = buildVehicleBody(spec, undefined, undefined, true);
    this.bodyMeshRoot = parts.bodyGroup;
    this.driverHead = parts.driverHead;
    this.cabSteeringWheel = parts.cabSteeringWheel;
    this.headlightBeams = parts.headlightBeams;
    this.spareCanMesh = parts.spareCan;
    this.dualExhaustMesh = parts.dualExhaust;
    this.nitroFlames = parts.nitroFlames;
    this.brakeLightsMat = parts.brakeLightsMat;
    this.chassisGroup.add(this.bodyMeshRoot);
    this.applyUpgradeVisuals(upgrades);
  }

  private buildNitroCanisterMesh(): THREE.Group {
    const g = new THREE.Group();
    const tankMat = new THREE.MeshPhysicalMaterial({
      color: '#0284c7',
      emissive: '#0369a1',
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.72,
      clearcoat: 1.0,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.3,
      roughness: 0.15,
    });
    const valveMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.25, metalness: 0.9 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.15, 14), tankMat);
    body.castShadow = true;
    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), tankMat);
    capTop.position.y = 0.57;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 14), glowMat);
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.28, 8), valveMat);
    valve.position.y = 0.98;
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.1), valveMat);
    nozzle.position.y = 1.08;

    g.add(body, capTop, band, valve, nozzle);
    g.rotation.z = -0.18;
    return g;
  }

  private buildJerrycanMesh(scale = 1): THREE.Group {
    const g = new THREE.Group();
    const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.28 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3, metalness: 0.4 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#fef2f2', roughness: 0.4 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.08, 0.48), redMat);
    body.castShadow = true;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.22), redMat);
    handle.position.set(-0.14, 0.62, 0);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), capMat);
    spout.position.set(0.24, 0.62, 0);
    const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.52), stripeMat);
    cross1.rotation.z = Math.PI / 4;
    const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.52), stripeMat);
    cross2.rotation.z = -Math.PI / 4;

    g.add(body, handle, spout, cross1, cross2);
    g.scale.setScalar(scale);
    return g;
  }

  /* ================= WIDE 3D PANORAMIC TERRAIN & WORLD BUILDER ================= */
  public buildWorld(world: LevelWorld, upgrades: Upgrades, rivals?: RivalCar[]): void {
    // Cleanly dispose previous world resources
    this.clearWorldGroup();
    this.bridgeVisuals = [];
    this.boulderMeshes = [];
    this.pickupVisuals = [];
    this.rivalVisuals = [];
    this.finishBanner = null;
    this.resetParticles();
    this.resetTireTracks();

    const biome = world.biome;
    this.updateSkyBiome(biome);
    this.applyUpgradeVisuals(upgrades);

    // 1. Wide Sculpted 3D Mountain Valley Terrain Mesh (12.8m wide playable road for active steering!)
    const zSlices = [-86, -56, -32, -18, -10.5, -6.4, -3.2, 0, 3.2, 6.4, 10.5, 18, 32, 56, 86];
    const pts = world.points;
    const rows = pts.length;
    const cols = zSlices.length;

    const positions = new Float32Array(rows * cols * 3);
    const colors = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);

    const cRoad = new THREE.Color(biome.dirtRoad);
    const cGrass = new THREE.Color(biome.grassTop);
    const cGrassSide = new THREE.Color(biome.grassSide);
    const cRock = new THREE.Color(biome.rockColor);
    const cMud = new THREE.Color(biome.mudColor);
    const cSnow = new THREE.Color(biome.snowPeak);
    const cChasm = new THREE.Color('#20262e');

    const valleyHeightOffset = (wx: number, z: number, surface: string): number => {
      const az = Math.abs(z);
      if (az <= 6.45) {
        // Wide playable road corridor — exact collision height (subtle mud ruts)
        const rut = surface === 'mud' ? -0.14 * Math.exp(-Math.pow((az - 2.2) * 1.1, 2)) : 0;
        return rut;
      }
      if (surface === 'chasm') {
        return -Math.min(10, (az - 6.45) * 0.22) + Math.sin(wx * 0.08 + z * 0.1) * 1.5;
      }
      const distOut = az - 6.45;
      const sideSign = z < 0 ? 1 : 0.72;
      const ridge1 = Math.sin(wx * 0.025 + z * 0.045) * 4.2;
      const ridge2 = Math.cos(wx * 0.062 - z * 0.08) * 2.1;
      const macroRise = Math.pow(distOut / 24, 1.38) * 12.5 * sideSign;
      return macroRise + (ridge1 + ridge2) * clamp(distOut / 12, 0.15, 2.2);
    };

    let vi = 0;
    let ui = 0;
    for (let r = 0; r < rows; r++) {
      const pt = pts[r];
      const wx = physToWorldX(pt.x);
      const wy = physToWorldY(pt.y);

      for (let c = 0; c < cols; c++) {
        const z = zSlices[c];
        const yOff = valleyHeightOffset(wx, z, pt.surface);
        const fy = wy + yOff;

        positions[vi] = wx;
        positions[vi + 1] = fy;
        positions[vi + 2] = z;

        // Vertex color shading by road surface & mountain altitude
        const az = Math.abs(z);
        if (az <= 4.9) {
          if (pt.surface === 'mud') _col.copy(cMud);
          else if (pt.surface === 'rock') _col.copy(cRock);
          else if (pt.surface === 'chasm') _col.copy(cChasm);
          else _col.copy(cRoad);
        } else if (az <= 7.6) {
          if (pt.surface === 'mud') _col.copy(cMud).lerp(cGrassSide, 0.45);
          else if (pt.surface === 'rock') _col.copy(cRock);
          else if (pt.surface === 'chasm') _col.copy(cChasm);
          else _col.copy(cGrass);
        } else {
          if (yOff > 20) {
            _col.copy(cRock).lerp(cSnow, clamp((yOff - 20) / 14, 0, 1));
          } else if (yOff > 9) {
            _col.copy(cGrassSide).lerp(cRock, clamp((yOff - 9) / 11, 0, 1));
          } else {
            _col.copy(cGrass).lerp(cGrassSide, clamp(az / 28, 0, 1));
          }
        }

        // Subtle organic color variation
        const nVar = (Math.sin(wx * 0.21 + z * 0.37) * 0.04);
        colors[vi] = clamp(_col.r + nVar, 0, 1);
        colors[vi + 1] = clamp(_col.g + nVar, 0, 1);
        colors[vi + 2] = clamp(_col.b + nVar, 0, 1);

        uvs[ui] = wx * 0.035;
        uvs[ui + 1] = (z + 82) / 164;

        vi += 3;
        ui += 2;
      }
    }

    const indices = new Uint32Array((rows - 1) * (cols - 1) * 6);
    let ii = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        indices[ii++] = a;
        indices[ii++] = b;
        indices[ii++] = d;
        indices[ii++] = b;
        indices[ii++] = e;
        indices[ii++] = d;
      }
    }

    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    terrainGeo.setIndex(new THREE.BufferAttribute(indices, 1));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.roadTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.worldGroup.add(terrainMesh);

    // 2. Glistening 3D Mud Pit Surfaces
    const mudMat = new THREE.MeshStandardMaterial({
      color: biome.mudColor,
      roughness: 0.16,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (const mz of world.mudZones) {
      const len = physToWorldX(mz.x2 - mz.x1);
      const midX = (mz.x1 + mz.x2) * 0.5;
      const midY = physToWorldY(world.sampleGround(midX).y) + 0.06;
      const mudPlane = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.94, 8.8), mudMat);
      mudPlane.rotation.x = -Math.PI / 2;
      mudPlane.position.set(physToWorldX(midX), midY, 0);
      mudPlane.receiveShadow = true;
      this.worldGroup.add(mudPlane);
    }

    // 3. Wide 3D Wooden Log Suspension Bridges
    const woodMat = new THREE.MeshStandardMaterial({ color: '#82522d', roughness: 0.84, metalness: 0.04 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#54331b', roughness: 0.9 });
    const ropeMat = new THREE.LineBasicMaterial({ color: '#b58d63' });

    for (const b of world.bridges) {
      const planks: THREE.Mesh[] = [];
      const x1w = physToWorldX(b.x1);
      const x2w = physToWorldX(b.x2);
      const y1w = physToWorldY(b.leftY);
      const y2w = physToWorldY(b.rightY);

      // Four timber anchor posts along widened bridge deck
      const postGeo = new THREE.CylinderGeometry(0.18, 0.22, 2.6, 8);
      for (const [px, py] of [
        [x1w, y1w],
        [x2w, y2w],
      ]) {
        for (const pz of [-3.8, 3.8]) {
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(px, py + 0.65, pz);
          post.castShadow = true;
          this.worldGroup.add(post);
        }
      }

      // Individual articulated wide wooden log planks
      for (let i = 0; i < b.nodes.length - 1; i++) {
        const nA = b.nodes[i];
        const nB = b.nodes[i + 1];
        const segLen = Math.hypot(nB.x - nA.x, nB.y - nA.y) * WORLD_SCALE;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(segLen * 0.95, 0.3, 7.4), woodMat);
        plank.castShadow = true;
        plank.receiveShadow = true;
        this.worldGroup.add(plank);
        planks.push(plank);
      }

      // Left & right suspension rope cables
      const makeRope = (zSide: number) => {
        const rGeo = new THREE.BufferGeometry();
        const rPos = new Float32Array(b.nodes.length * 3);
        for (let i = 0; i < b.nodes.length; i++) {
          rPos[i * 3] = physToWorldX(b.nodes[i].x);
          rPos[i * 3 + 1] = physToWorldY(b.nodes[i].y) + 1.3;
          rPos[i * 3 + 2] = zSide;
        }
        rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
        const line = new THREE.Line(rGeo, ropeMat);
        this.worldGroup.add(line);
        return line;
      };

      this.bridgeVisuals.push({
        planks,
        ropeLeft: makeRope(-3.75),
        ropeRight: makeRope(3.75),
      });
    }

    // 4. Smaller Dynamic 3D Trail Rocks (requested smaller rocks!)
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: biome.rockColor,
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
    });
    for (const rock of world.boulders) {
      const m = new THREE.Mesh(rockGeo, rockMat);
      const r3 = rock.r * WORLD_SCALE;
      m.scale.set(r3 * 1.12, r3 * 0.92, r3 * 1.2);
      m.position.set(physToWorldX(rock.x), physToWorldY(rock.y), rock.zOffset);
      m.castShadow = true;
      m.receiveShadow = true;
      this.worldGroup.add(m);
      this.boulderMeshes.push(m);
    }

    // 5. 3D Gold Coins & Red Fuel Jerrycans
    const coinGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.16, 18);
    coinGeo.rotateX(Math.PI / 2);
    const coinMatStd = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      roughness: 0.2,
      metalness: 0.88,
      emissive: '#92400e',
      emissiveIntensity: 0.18,
    });
    const coinMatBig = new THREE.MeshStandardMaterial({
      color: '#fde047',
      roughness: 0.16,
      metalness: 0.94,
      emissive: '#b45309',
      emissiveIntensity: 0.25,
    });

    for (const item of world.pickups) {
      let mesh: THREE.Object3D;
      if (item.type === 'fuel') {
        mesh = this.buildJerrycanMesh(1.18);
      } else if (item.type === 'nitro') {
        mesh = this.buildNitroCanisterMesh();
      } else {
        const s = item.value >= 100 ? 1.25 : item.value >= 25 ? 1.05 : 0.88;
        mesh = new THREE.Mesh(coinGeo, item.value >= 100 ? coinMatBig : coinMatStd);
        mesh.scale.setScalar(s);
        mesh.castShadow = true;
      }
      mesh.position.set(physToWorldX(item.x), physToWorldY(item.y), item.zOffset);
      this.worldGroup.add(mesh);
      this.pickupVisuals.push({ id: item.id, type: item.type, mesh });
    }

    // 6. Realistic 3D Mountain Nature — Multi-Tier Alpine Pines + Broadleaf Trees
    const pinePlacements: Array<{ x: number; y: number; z: number; s: number; tint: number; lean: number }> = [];
    const oakPlacements: Array<{ x: number; y: number; z: number; s: number; tint: number }> = [];
    const maxTrees = 320;
    const stepX = (world.finishX + 960) / maxTrees;
    for (let i = 0; i < maxTrees; i++) {
      const txPx = -240 + i * stepX + Math.sin(i * 19.7) * stepX * 0.38;
      const g = world.sampleGround(txPx);
      if (g.surface === 'chasm') continue;
      const wx = physToWorldX(txPx);
      const wy = physToWorldY(g.y);
      const side = i % 3 === 0 ? 1 : -1;
      const zDist = side < 0 ? 10.6 + ((i * 13) % 38) : 14.5 + ((i * 11) % 32);
      const z = side * zDist;
      const yGround = wy + valleyHeightOffset(wx, z, g.surface);
      const tint = ((i * 37) % 100) / 100;
      const s = 0.85 + ((i * 29) % 100) / 125;

      // Mix 68% multi-tier alpine pines and 32% broadleaf mountain trees near lower slopes
      if (i % 3 === 1 && zDist < 28) {
        oakPlacements.push({ x: wx, y: yGround, z, s: s * 0.95, tint });
      } else {
        pinePlacements.push({ x: wx, y: yGround, z, s, tint, lean: (tint - 0.5) * 0.08 });
      }
    }

    if (pinePlacements.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 2.3, 7);
      trunkGeo.translate(0, 1.15, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d3321', roughness: 0.94 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pinePlacements.length);
      trunks.frustumCulled = false;

      // 3-tier realistic conifer silhouette (wide lower boughs, mid boughs, sharp crown)
      const tier1Geo = new THREE.ConeGeometry(2.05, 2.55, 8);
      tier1Geo.translate(0, 2.75, 0);
      const tier2Geo = new THREE.ConeGeometry(1.55, 2.35, 8);
      tier2Geo.translate(0, 4.25, 0);
      const tier3Geo = new THREE.ConeGeometry(1.0, 2.05, 8);
      tier3Geo.translate(0, 5.55, 0);

      const foliageMat1 = new THREE.MeshStandardMaterial({ color: biome.pineColor, roughness: 0.86, flatShading: true });
      const foliageMat2 = new THREE.MeshStandardMaterial({ color: biome.pineColor, roughness: 0.84, flatShading: true });
      const foliageMat3 = new THREE.MeshStandardMaterial({ color: biome.pineColor, roughness: 0.82, flatShading: true });

      const t1 = new THREE.InstancedMesh(tier1Geo, foliageMat1, pinePlacements.length);
      const t2 = new THREE.InstancedMesh(tier2Geo, foliageMat2, pinePlacements.length);
      const t3 = new THREE.InstancedMesh(tier3Geo, foliageMat3, pinePlacements.length);
      t1.frustumCulled = false;
      t2.frustumCulled = false;
      t3.frustumCulled = false;

      const basePine = new THREE.Color(biome.pineColor);
      pinePlacements.forEach((tp, idx) => {
        _dummy.position.set(tp.x, tp.y - 0.22, tp.z);
        _dummy.rotation.set(tp.lean, tp.tint * Math.PI * 2, tp.lean * 0.7);
        _dummy.scale.set(tp.s, tp.s * (0.94 + tp.tint * 0.2), tp.s);
        _dummy.updateMatrix();
        trunks.setMatrixAt(idx, _dummy.matrix);
        t1.setMatrixAt(idx, _dummy.matrix);
        t2.setMatrixAt(idx, _dummy.matrix);
        t3.setMatrixAt(idx, _dummy.matrix);

        _col.copy(basePine).offsetHSL((tp.tint - 0.5) * 0.03, 0.04, (tp.tint - 0.5) * 0.09 - 0.03);
        t1.setColorAt(idx, _col);
        _col2.copy(_col).offsetHSL(0.006, 0.02, 0.035);
        t2.setColorAt(idx, _col2);
        _col2.offsetHSL(0.008, 0.02, 0.04);
        t3.setColorAt(idx, _col2);
      });
      trunks.instanceMatrix.needsUpdate = true;
      t1.instanceMatrix.needsUpdate = true;
      t2.instanceMatrix.needsUpdate = true;
      t3.instanceMatrix.needsUpdate = true;
      if (t1.instanceColor) t1.instanceColor.needsUpdate = true;
      if (t2.instanceColor) t2.instanceColor.needsUpdate = true;
      if (t3.instanceColor) t3.instanceColor.needsUpdate = true;
      this.worldGroup.add(trunks, t1, t2, t3);
    }

    if (oakPlacements.length > 0) {
      const oakTrunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 2.8, 7);
      oakTrunkGeo.translate(0, 1.4, 0);
      const oakTrunkMat = new THREE.MeshStandardMaterial({ color: '#5c402c', roughness: 0.94 });
      const oakTrunks = new THREE.InstancedMesh(oakTrunkGeo, oakTrunkMat, oakPlacements.length);
      oakTrunks.frustumCulled = false;

      const crownA = new THREE.DodecahedronGeometry(1.75, 1);
      crownA.translate(0, 3.85, 0);
      const crownB = new THREE.DodecahedronGeometry(1.25, 1);
      crownB.translate(0.95, 3.35, 0.55);
      const crownC = new THREE.DodecahedronGeometry(1.18, 1);
      crownC.translate(-0.85, 3.45, -0.5);

      const leafMat = new THREE.MeshStandardMaterial({ color: biome.grassTop, roughness: 0.85, flatShading: true });
      const cA = new THREE.InstancedMesh(crownA, leafMat, oakPlacements.length);
      const cB = new THREE.InstancedMesh(crownB, leafMat, oakPlacements.length);
      const cC = new THREE.InstancedMesh(crownC, leafMat, oakPlacements.length);
      cA.frustumCulled = false;
      cB.frustumCulled = false;
      cC.frustumCulled = false;

      const baseLeaf = new THREE.Color(biome.grassTop).lerp(new THREE.Color('#3f7a38'), 0.45);
      oakPlacements.forEach((op, idx) => {
        _dummy.position.set(op.x, op.y - 0.2, op.z);
        _dummy.rotation.set(0, op.tint * Math.PI * 2, 0);
        _dummy.scale.set(op.s, op.s * (0.9 + op.tint * 0.22), op.s);
        _dummy.updateMatrix();
        oakTrunks.setMatrixAt(idx, _dummy.matrix);
        cA.setMatrixAt(idx, _dummy.matrix);
        cB.setMatrixAt(idx, _dummy.matrix);
        cC.setMatrixAt(idx, _dummy.matrix);

        // Natural sunlight + autumn/olive variation on broadleaf crowns
        _col.copy(baseLeaf).offsetHSL((op.tint - 0.4) * 0.07, 0.05, (op.tint - 0.5) * 0.11);
        cA.setColorAt(idx, _col);
        _col2.copy(_col).offsetHSL(0.015, 0.02, 0.03);
        cB.setColorAt(idx, _col2);
        _col2.offsetHSL(-0.012, 0, -0.02);
        cC.setColorAt(idx, _col2);
      });
      oakTrunks.instanceMatrix.needsUpdate = true;
      cA.instanceMatrix.needsUpdate = true;
      cB.instanceMatrix.needsUpdate = true;
      cC.instanceMatrix.needsUpdate = true;
      if (cA.instanceColor) cA.instanceColor.needsUpdate = true;
      if (cB.instanceColor) cB.instanceColor.needsUpdate = true;
      if (cC.instanceColor) cC.instanceColor.needsUpdate = true;
      this.worldGroup.add(oakTrunks, cA, cB, cC);
    }

    // 6b. Lush Roadside Shrubs, Steppe Grass Tufts & Wildflowers
    const bushCount = 340;
    const bushGeo = new THREE.DodecahedronGeometry(0.68, 1);
    const bushMat = new THREE.MeshStandardMaterial({ color: biome.grassTop, roughness: 0.88, flatShading: true });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    bushes.frustumCulled = false;

    const flowerCount = 180;
    const flowerGeo = new THREE.OctahedronGeometry(0.2, 0);
    const flowerMat = new THREE.MeshStandardMaterial({ color: '#fde047', roughness: 0.65 });
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    flowers.frustumCulled = false;

    const bushStep = (world.finishX + 700) / bushCount;
    const baseBushCol = new THREE.Color(biome.grassTop);
    const flowerPalette = ['#fde047', '#f97316', '#f8fafc', '#a78bfa', '#fb7185'];
    for (let i = 0; i < bushCount; i++) {
      const bx = -140 + i * bushStep + Math.sin(i * 13.9) * bushStep * 0.4;
      const g = world.sampleGround(bx);
      if (g.surface === 'chasm') {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.01);
      } else {
        const side = i % 2 === 0 ? 1 : -1;
        const z = side * (6.75 + ((i * 23) % 100) / 14);
        const wx = physToWorldX(bx);
        const wy = physToWorldY(g.y) + valleyHeightOffset(wx, z, g.surface);
        const sc = 0.65 + ((i * 19) % 100) / 90;
        _dummy.position.set(wx, wy + 0.22 * sc, z);
        _dummy.rotation.set(0, i * 1.4, 0);
        _dummy.scale.set(sc * 1.35, sc * 0.72, sc * 1.2);
        _col.copy(baseBushCol).offsetHSL(((i * 17) % 100) / 1000 - 0.04, 0.06, ((i * 31) % 100) / 600 - 0.08);
        bushes.setColorAt(i, _col);
      }
      _dummy.updateMatrix();
      bushes.setMatrixAt(i, _dummy.matrix);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;

    const flowerStep = (world.finishX + 500) / flowerCount;
    for (let i = 0; i < flowerCount; i++) {
      const fxPx = -80 + i * flowerStep + Math.cos(i * 9.7) * flowerStep * 0.35;
      const g = world.sampleGround(fxPx);
      if (g.surface === 'chasm' || g.surface === 'mud') {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.01);
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        const z = side * (6.8 + ((i * 37) % 100) / 22);
        const wx = physToWorldX(fxPx);
        const wy = physToWorldY(g.y) + valleyHeightOffset(wx, z, g.surface);
        _dummy.position.set(wx, wy + 0.32, z);
        _dummy.rotation.set(i * 0.4, i * 1.1, 0);
        _dummy.scale.setScalar(0.75 + ((i * 13) % 100) / 160);
        flowers.setColorAt(i, _col.set(flowerPalette[i % flowerPalette.length]));
      }
      _dummy.updateMatrix();
      flowers.setMatrixAt(i, _dummy.matrix);
    }
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    this.worldGroup.add(bushes, flowers);

    // 6c. Weathered Granite Valley Outcrops & Snow-Capped Alpine Horizon Peaks
    const cliffCount = 95;
    const cliffGeo = new THREE.DodecahedronGeometry(3.2, 1);
    const cliffMat = new THREE.MeshStandardMaterial({
      color: biome.rockColor,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const cliffs = new THREE.InstancedMesh(cliffGeo, cliffMat, cliffCount);
    cliffs.frustumCulled = false;
    const cliffStep = (world.finishX + 1000) / cliffCount;
    const baseRock = new THREE.Color(biome.rockColor);
    for (let i = 0; i < cliffCount; i++) {
      const cxPx = -260 + i * cliffStep + Math.sin(i * 7.3) * cliffStep * 0.3;
      const g = world.sampleGround(cxPx);
      const wx = physToWorldX(cxPx);
      const wy = physToWorldY(g.y);
      const side = i % 3 === 0 ? 1 : -1;
      const z = side * (22 + ((i * 29) % 34));
      const yGround = wy + valleyHeightOffset(wx, z, g.surface);
      const sc = 0.85 + ((i * 41) % 100) / 60;
      _dummy.position.set(wx, yGround + sc * 0.8, z);
      _dummy.rotation.set(i * 0.3, i * 1.7, i * 0.2);
      _dummy.scale.set(sc * 1.5, sc * 0.95, sc * 1.25);
      _dummy.updateMatrix();
      cliffs.setMatrixAt(i, _dummy.matrix);
      _col.copy(baseRock).offsetHSL(0, -0.02, ((i * 19) % 100) / 500 - 0.09);
      cliffs.setColorAt(i, _col);
    }
    cliffs.instanceMatrix.needsUpdate = true;
    if (cliffs.instanceColor) cliffs.instanceColor.needsUpdate = true;

    // Towering Snow-Capped Mountain Peaks framing the far background valley
    const peakCount = 34;
    const peakBodyGeo = new THREE.ConeGeometry(28, 56, 7);
    peakBodyGeo.translate(0, 26, 0);
    const peakCapGeo = new THREE.ConeGeometry(11.5, 22, 7);
    peakCapGeo.translate(0, 44.5, 0);
    const peakBodyMat = new THREE.MeshStandardMaterial({
      color: biome.rockColor,
      roughness: 0.95,
      flatShading: true,
    });
    const peakCapMat = new THREE.MeshStandardMaterial({
      color: biome.snowPeak,
      roughness: 0.62,
      flatShading: true,
    });
    const peakBodies = new THREE.InstancedMesh(peakBodyGeo, peakBodyMat, peakCount);
    const peakCaps = new THREE.InstancedMesh(peakCapGeo, peakCapMat, peakCount);
    peakBodies.frustumCulled = false;
    peakCaps.frustumCulled = false;

    const peakStep = (world.finishX + 2400) / peakCount;
    for (let i = 0; i < peakCount; i++) {
      const pxPx = -650 + i * peakStep;
      const g = world.sampleGround(clamp(pxPx, 0, world.finishX));
      const wx = physToWorldX(pxPx);
      const wy = physToWorldY(g.y);
      const side = i % 4 === 0 ? 1 : -1;
      const z = side * (88 + ((i * 17) % 28));
      const sc = 0.85 + ((i * 31) % 100) / 110;
      _dummy.position.set(wx, wy - 4, z);
      _dummy.rotation.set(0, i * 0.9, 0);
      _dummy.scale.set(sc * 1.25, sc * (0.9 + ((i * 13) % 50) / 100), sc);
      _dummy.updateMatrix();
      peakBodies.setMatrixAt(i, _dummy.matrix);
      peakCaps.setMatrixAt(i, _dummy.matrix);
    }
    peakBodies.instanceMatrix.needsUpdate = true;
    peakCaps.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(cliffs, peakBodies, peakCaps);

    // 6d. Instanced Roadside Pebbles & Small Steppe Stones Outside Wide Road Verges
    const pebbleCount = 320;
    const pebbleGeo = new THREE.DodecahedronGeometry(0.22, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: biome.rockColor,
      roughness: 0.92,
      flatShading: true,
    });
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
    pebbles.frustumCulled = false;
    const pebbleStep = (world.finishX + 600) / pebbleCount;
    for (let i = 0; i < pebbleCount; i++) {
      const px = -120 + i * pebbleStep + Math.sin(i * 11.3) * pebbleStep * 0.4;
      const g = world.sampleGround(px);
      if (g.surface === 'chasm') {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.01);
      } else {
        const side = i % 2 === 0 ? 1 : -1;
        const z = side * (5.9 + ((i * 17) % 100) / 34);
        const wx = physToWorldX(px);
        const wy = physToWorldY(g.y) + valleyHeightOffset(wx, z, g.surface);
        _dummy.position.set(wx, wy + 0.08, z);
        _dummy.rotation.set(i * 0.7, i * 1.1, i * 0.4);
        const sc = 0.6 + ((i * 23) % 100) / 95;
        _dummy.scale.set(sc * 1.2, sc * 0.7, sc);
      }
      _dummy.updateMatrix();
      pebbles.setMatrixAt(i, _dummy.matrix);
    }
    pebbles.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(pebbles);

    // 7. Roadside 100m Distance Posts along Wide Road Edge
    const signPostMat = new THREE.MeshStandardMaterial({ color: '#6b492c', roughness: 0.9 });
    const signBoardMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 });
    for (const s of world.signs) {
      const sx = physToWorldX(s.x);
      const sy = physToWorldY(s.y);
      const sg = new THREE.Group();
      sg.position.set(sx, sy, -6.25);
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), signPostMat);
      pole.position.y = 1.05;
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.58, 0.12), signBoardMat);
      board.position.y = 2.05;
      sg.add(pole, board);
      this.worldGroup.add(sg);
    }

    // 7b. Rally Race Start Line & Starting Grid Strip in RACE mode
    if (world.mode === 'RACE') {
      const startX = physToWorldX(90);
      const startY = physToWorldY(world.sampleGround(90).y);
      const startStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(1.8, 12.2),
        new THREE.MeshStandardMaterial({ map: this.checkerTex, roughness: 0.55 })
      );
      startStrip.rotation.x = -Math.PI / 2;
      startStrip.position.set(startX + 4.8, startY + 0.05, 0);
      this.worldGroup.add(startStrip);

      const startArch = new THREE.Group();
      startArch.position.set(startX + 4.8, startY, 0);
      const gPillarMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.6 });
      const gBannerMat = new THREE.MeshStandardMaterial({
        color: '#0284c7',
        emissive: '#0369a1',
        emissiveIntensity: 0.35,
        roughness: 0.35,
      });
      for (const pz of [-6.0, 6.0]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 7.6, 8), gPillarMat);
        p.position.set(0, 3.8, pz);
        startArch.add(p);
      }
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.15, 12.4), gBannerMat);
      topBar.position.set(0, 7.0, 0);
      startArch.add(topBar);
      this.worldGroup.add(startArch);
    }

    // 8. Wide 3D Checkered Finish Line Arch Across the Trail
    const fx = physToWorldX(world.finishX);
    const fy = physToWorldY(world.sampleGround(world.finishX).y);
    const archGroup = new THREE.Group();
    archGroup.position.set(fx, fy, 0);

    const pillarGeo = new THREE.CylinderGeometry(0.26, 0.3, 8.2, 10);
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.45 });
    const accentBandMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
    for (const pz of [-5.8, 5.8]) {
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(0, 3.9, pz);
      pillar.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 1.1, 10), accentBandMat);
      band.position.set(0, 5.5, pz);
      archGroup.add(pillar, band);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 1.65, 12.1),
      new THREE.MeshStandardMaterial({ map: this.checkerTex, roughness: 0.45 })
    );
    banner.position.set(0, 7.25, 0);
    banner.castShadow = true;
    archGroup.add(banner);
    this.finishBanner = banner;
    this.worldGroup.add(archGroup);

    // 9. Build 10 Realistic 3D Rival Vehicles for RACE Mode
    if (rivals && rivals.length > 0) {
      this.buildRivals(rivals);
    }
  }

  private buildRivals(rivals: RivalCar[]): void {
    const rivalTireMat = new THREE.MeshStandardMaterial({ color: '#1b222c', roughness: 0.88, metalness: 0.08 });
    const shadowGeo = new THREE.PlaneGeometry(7.2, 4.1);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    for (const r of rivals) {
      const spec = getVehicleById(r.vehicleId);
      const rimMat = new THREE.MeshStandardMaterial({
        color: spec.rimColor,
        roughness: 0.26,
        metalness: 0.84,
      });

      const root = new THREE.Group();
      const chassis = new THREE.Group();
      const built = buildVehicleBody(spec, r.paint, r.accent, false);
      chassis.add(built.bodyGroup);
      root.add(chassis);

      const wheels: [THREE.Group, THREE.Group, THREE.Group, THREE.Group] = [
        createRealisticWheel(rivalTireMat, rimMat, r.accent, false),
        createRealisticWheel(rivalTireMat, rimMat, r.accent, false),
        createRealisticWheel(rivalTireMat, rimMat, r.accent, false),
        createRealisticWheel(rivalTireMat, rimMat, r.accent, false),
      ];
      for (const wg of wheels) {
        root.add(wg);
      }

      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      root.add(shadow);

      this.worldGroup.add(root);
      this.rivalVisuals.push({
        root,
        chassis,
        wheels,
        nitroFlames: built.nitroFlames,
        shadow,
      });
    }
  }

  private syncRivals(rivals: RivalCar[], time: number): void {
    const zTrack = 1.4;
    const rearLocalX = -1.96;
    const frontLocalX = 2.04;
    const wheelLocalY = -0.92;

    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      const vis = this.rivalVisuals[i];
      if (!vis) continue;

      const rx = physToWorldX(r.x);
      const ry = physToWorldY(r.y);
      const pitch3D = -r.angle;

      vis.chassis.position.set(rx, ry, r.z);
      vis.chassis.rotation.order = 'YXZ';
      vis.chassis.rotation.set(r.roll, r.yaw, pitch3D);

      // Flickering blue Nitro flame jets when rival triggers Nitro boost!
      vis.nitroFlames.visible = r.nitroActive;
      if (r.nitroActive) {
        const pulse = 0.92 + Math.sin(time * 52 + i * 2.1) * 0.24;
        vis.nitroFlames.scale.set(pulse * 1.15, 0.95 + pulse * 0.1, 0.95 + pulse * 0.1);
      }

      // Position & spin all 4 rival wheels (front wheels steer cleanly too)
      const cos3 = Math.cos(pitch3D);
      const sin3 = Math.sin(pitch3D);
      const frontSteerYaw = -r.steer * 0.45;

      const axles = [rearLocalX, frontLocalX];
      for (let ai = 0; ai < 2; ai++) {
        const lx = axles[ai];
        const wx = rx + lx * cos3 - wheelLocalY * sin3;
        const wy = ry + lx * sin3 + wheelLocalY * cos3;
        const wyaw = ai === 1 ? r.yaw + frontSteerYaw : r.yaw;
        for (let si = 0; si < 2; si++) {
          const wg = vis.wheels[ai * 2 + si];
          wg.position.set(wx, wy, r.z + (si === 0 ? -zTrack : zTrack));
          wg.rotation.order = 'YXZ';
          wg.rotation.set(0, wyaw, -r.wheelAngle);
        }
      }

      vis.shadow.position.set(rx, ry - 1.72, r.z);
      vis.shadow.rotation.z = r.yaw;
    }
  }

  public applyUpgradeVisuals(upgrades: Upgrades): void {
    this.springMat.color.set(upgrades.suspension >= 5 ? '#f59e0b' : '#ef4444');
    this.rimMat.color.set(upgrades.tires >= 6 ? '#f59e0b' : this.currentVehicleSpec.rimColor);
    this.dualExhaustMesh.visible = upgrades.engine >= 5;
    this.spareCanMesh.visible = upgrades.fuel >= 4;
  }

  /* ================= 3D TIRE TRACKS & PARTICLE SYSTEM ================= */
  public resetTireTracks(): void {
    this.tireTrackCursor = 0;
    for (let i = 0; i < this.maxTireTracks; i++) {
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.tireTrackInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.tireTrackInstanced.instanceMatrix.needsUpdate = true;
  }

  public stampTireTrack(
    wx: number,
    wy: number,
    wz: number,
    nxPhys: number,
    nyPhys: number,
    headingYaw: number,
    colorHex: string,
    lengthScale = 1
  ): void {
    const idx = this.tireTrackCursor;
    this.tireTrackCursor = (this.tireTrackCursor + 1) % this.maxTireTracks;

    // Physics normal (nxPhys, nyPhys where -Y is up) -> Three.js normal (+Y is up)
    _v1.set(nxPhys, -nyPhys, 0).normalize();
    _q1.setFromUnitVectors(_up, _v1);
    _q2.setFromAxisAngle(_up, headingYaw);

    _dummy.position.set(wx + _v1.x * 0.05, wy + _v1.y * 0.05, wz);
    _dummy.quaternion.copy(_q1).multiply(_q2);
    _dummy.scale.set(lengthScale, 1, 1);
    _dummy.updateMatrix();

    this.tireTrackInstanced.setMatrixAt(idx, _dummy.matrix);
    this.tireTrackInstanced.setColorAt(idx, _col.set(colorHex));
    this.tireTrackInstanced.instanceMatrix.needsUpdate = true;
    if (this.tireTrackInstanced.instanceColor) {
      this.tireTrackInstanced.instanceColor.needsUpdate = true;
    }
  }

  public resetParticles(): void {
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles[i].active = false;
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.particleInstanced.instanceMatrix.needsUpdate = true;
  }

  public spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: string,
    size = 0.85,
    life = 0.55,
    gravity = 14,
    grow = 0
  ): void {
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.size = size;
        p.grow = grow;
        p.life = life;
        p.maxLife = life;
        p.gravity = gravity;
        p.color.set(colorHex);
        return;
      }
    }
  }

  public spawnBurst(px: number, py: number, colorHex: string, count = 12, pz = 0): void {
    const wx = physToWorldX(px);
    const wy = physToWorldY(py);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 5.5;
      this.spawnParticle(
        wx,
        wy,
        pz + (Math.random() - 0.5) * 1.4,
        Math.cos(a) * spd,
        Math.sin(a) * spd + 3.2,
        (Math.random() - 0.5) * 4.5,
        colorHex,
        0.7 + Math.random() * 0.7,
        0.45 + Math.random() * 0.3,
        12
      );
    }
  }

  public spawnConfetti(px: number, py: number): void {
    const wx = physToWorldX(px);
    const wy = physToWorldY(py);
    const palette = ['#f59e0b', '#10b981', '#38bdf8', '#f43f5e', '#fde047'];
    for (let i = 0; i < 42; i++) {
      this.spawnParticle(
        wx + (Math.random() - 0.5) * 2.5,
        wy + 1.5,
        (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 9,
        5 + Math.random() * 9,
        (Math.random() - 0.5) * 8,
        palette[i % palette.length],
        1.1,
        1.6 + Math.random() * 0.8,
        9.5
      );
    }
  }

  /* ================= SYNC PHYSICS -> 3D SCENE & RENDER ================= */
  public syncAndRender(
    dt: number,
    time: number,
    world: LevelWorld,
    truck: TruckState,
    isPlaying: boolean,
    rivals?: RivalCar[]
  ): void {
    // 1. Sync 4x4 Chassis Transform (including 3D lateral lane Z, yaw, roll & spinning cab steering wheel)
    const tx = physToWorldX(truck.x);
    const ty = physToWorldY(truck.y);
    const tz = truck.z;
    const pitch3D = -truck.angle;

    this.chassisGroup.position.set(tx, ty, tz);
    this.chassisGroup.rotation.order = 'YXZ';
    this.chassisGroup.rotation.set(truck.roll, truck.yaw, pitch3D);
    this.driverHead.position.x = clamp(truck.headBob * 0.04, -0.22, 0.22);
    this.driverHead.rotation.y = -truck.steer * 0.26;
    this.cabSteeringWheel.rotation.x = truck.steer * 2.1;

    // Twin Electric-Blue Nitro Afterburner Flames & Dynamic Brake Tail-Lights
    this.nitroFlames.visible = truck.nitroActive;
    if (truck.nitroActive) {
      const pulse = 1.0 + Math.sin(time * 54) * 0.24;
      this.nitroFlames.scale.set(pulse * 1.25, 0.92 + pulse * 0.14, 0.92 + pulse * 0.14);
    }
    this.brakeLightsMat.emissiveIntensity = truck.brakeSmooth > 0.15 ? 2.8 : 0.72;

    // 2. Sync 4 Independent 3D Wheels + Steering Pivot on Front Wheels + 4 Helical Coil Springs
    const cos3 = Math.cos(pitch3D);
    const sin3 = Math.sin(pitch3D);
    const wheelScale = truck.wheelRadius / 22;
    const zTrack = 1.44;
    const frontSteerYaw = -truck.steer * 0.52;

    for (let wi = 0; wi < 2; wi++) {
      const w = truck.wheels[wi];
      const wx = physToWorldX(w.wx);
      const wy = physToWorldY(w.wy);

      const localMountX = w.localX * WORLD_SCALE;
      const localMountY = -(w.localY - 14) * WORLD_SCALE;
      const mx = tx + localMountX * cos3 - localMountY * sin3;
      const my = ty + localMountX * sin3 + localMountY * cos3;

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const idx = wi * 2 + sideIdx;
        const wz = tz + (sideIdx === 0 ? -zTrack : zTrack);

        const wg = this.wheelGroups[idx];
        wg.position.set(wx, wy, wz);
        wg.rotation.order = 'YXZ';
        // Front axle (wi === 1) visibly turns left/right with the steering wheel!
        const wheelYaw = wi === 1 ? truck.yaw + frontSteerYaw : truck.yaw;
        wg.rotation.set(0, wheelYaw, -w.angle);
        wg.scale.setScalar(wheelScale);

        const sz = tz + (sideIdx === 0 ? -1.04 : 1.04);
        _v1.set(mx, my, sz);
        _v2.set(wx, wy, sz);
        _v3.subVectors(_v2, _v1);
        const len = Math.max(0.25, _v3.length());

        const spring = this.springMeshes[idx];
        spring.position.copy(_v1).add(_v2).multiplyScalar(0.5);
        spring.quaternion.setFromUnitVectors(_up, _v3.clone().normalize());
        spring.scale.set(1, len, 1);

        const shock = this.shockMeshes[idx];
        shock.position.copy(spring.position);
        shock.quaternion.copy(spring.quaternion);
        shock.scale.set(1, len, 1);
      }
    }

    // Mud tint on tires
    const avgMud = (truck.wheels[0].mudCoat + truck.wheels[1].mudCoat) * 0.5;
    _col.set('#1d242e').lerp(_col2.set('#4a3121'), avgMud * 0.78);
    this.tireMat.color.copy(_col);

    // Ground Contact Shadow directly beneath truck
    const groundBelow = world.sampleGround(truck.x);
    const groundY3 = physToWorldY(groundBelow.y);
    const heightAboveGround = Math.max(0, ty - groundY3);
    this.contactShadow.position.set(tx, groundY3 + 0.06, tz);
    this.contactShadow.rotation.z = truck.yaw;
    const shadowScale = clamp(1 - heightAboveGround * 0.08, 0.35, 1.15);
    this.contactShadow.scale.set(shadowScale, shadowScale, 1);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = clamp(0.55 - heightAboveGround * 0.06, 0.06, 0.55);

    // 3. Sync Dynamic Wooden Log Bridges
    for (let bi = 0; bi < world.bridges.length; bi++) {
      const b = world.bridges[bi];
      const vis = this.bridgeVisuals[bi];
      if (!vis) continue;
      if (Math.abs(truck.x - (b.x1 + b.x2) * 0.5) > 1300) continue;

      const nodes = b.nodes;
      for (let i = 0; i < vis.planks.length; i++) {
        const nA = nodes[i];
        const nB = nodes[i + 1];
        const ax = physToWorldX(nA.x);
        const ay = physToWorldY(nA.y);
        const bx = physToWorldX(nB.x);
        const by = physToWorldY(nB.y);
        const plank = vis.planks[i];
        plank.position.set((ax + bx) * 0.5, (ay + by) * 0.5 - 0.14, 0);
        plank.rotation.z = Math.atan2(by - ay, bx - ax);
      }

      const posL = vis.ropeLeft.geometry.attributes.position as THREE.BufferAttribute;
      const posR = vis.ropeRight.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < nodes.length; i++) {
        const rx = physToWorldX(nodes[i].x);
        const ry = physToWorldY(nodes[i].y) + 1.25;
        posL.setXYZ(i, rx, ry, -3.75);
        posR.setXYZ(i, rx, ry, 3.75);
      }
      posL.needsUpdate = true;
      posR.needsUpdate = true;
    }

    // 4. Sync Dynamic Smaller 3D Road Rocks
    for (let i = 0; i < world.boulders.length; i++) {
      const rock = world.boulders[i];
      const m = this.boulderMeshes[i];
      if (!m) continue;
      m.position.set(physToWorldX(rock.x), physToWorldY(rock.y), rock.zOffset);
      m.rotation.set(rock.angle * 0.35, 0, -rock.angle);
    }

    // 5. Sync Spinning Coins & Bobbing Jerrycans
    for (let i = 0; i < world.pickups.length; i++) {
      const p = world.pickups[i];
      const vis = this.pickupVisuals[i];
      if (!vis) continue;
      vis.mesh.visible = !p.collected;
      if (p.collected) continue;
      const bob = Math.sin(time * 3.6 + p.bobPhase) * 0.24;
      vis.mesh.position.y = physToWorldY(p.y) + bob;
      vis.mesh.rotation.y = time * (p.type === 'coin' ? 2.8 : 1.1) + p.bobPhase;
    }

    if (this.finishBanner) {
      this.finishBanner.rotation.z = Math.sin(time * 3.2) * 0.035;
    }

    // 6. Update 3D Particle Pool
    let anyParticleActive = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleInstanced.setMatrixAt(i, _dummy.matrix);
        anyParticleActive = true;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      const frac = clamp(p.life / p.maxLife, 0, 1);

      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.life * 6, p.life * 4, 0);
      _dummy.scale.setScalar(Math.max(0.01, p.size * frac));
      _dummy.updateMatrix();
      this.particleInstanced.setMatrixAt(i, _dummy.matrix);
      this.particleInstanced.setColorAt(i, p.color);
      anyParticleActive = true;
    }
    if (anyParticleActive) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) this.particleInstanced.instanceColor.needsUpdate = true;
    }

    // 7. Follow Truck with Directional Sun, Sky Dome & Clouds
    this.skyDome.position.set(tx, ty, 0);
    this.sunDisc.position.set(tx + 95, ty + 108, -145);
    this.cloudGroup.position.set(tx, ty * 0.25, 0);
    this.cloudGroup.rotation.y = time * 0.008;

    this.sunLight.position.set(tx + 24, ty + 34, 18);
    this.sunLight.target.position.set(tx, ty, 0);
    this.sunLight.target.updateMatrixWorld();

    // 8. Smooth 360-Degree Orbit Camera Choreography
    if (this.autoOrbitSpin || !isPlaying) {
      // Gentle showcase orbit when in 360° Auto-Orbit mode (or subtle drift on title screen)
      if (this.autoOrbitSpin) {
        this.camYawTarget += dt * 0.55;
      }
    }

    const dampK = 6.5;
    this.camYaw = THREE.MathUtils.damp(this.camYaw, this.camYawTarget, dampK, dt);
    this.camPitch = THREE.MathUtils.damp(this.camPitch, this.camPitchTarget, dampK, dt);
    this.camDist = THREE.MathUtils.damp(this.camDist, this.camDistTarget, dampK, dt);

    const lookAheadX = isPlaying ? clamp(truck.vx * WORLD_SCALE * 0.32, -1.5, 5.2) : 0.6;
    const lookAheadY = isPlaying ? clamp(-truck.vy * WORLD_SCALE * 0.14, -1.8, 2.2) : 0.6;

    this.camTargetPos.x = THREE.MathUtils.damp(this.camTargetPos.x, tx + lookAheadX, 7.0, dt);
    this.camTargetPos.y = THREE.MathUtils.damp(this.camTargetPos.y, ty + 1.0 + lookAheadY, 6.2, dt);
    this.camTargetPos.z = THREE.MathUtils.damp(this.camTargetPos.z, tz * 0.65, 6.5, dt);

    // Spherical 360° orbit offset around target
    const horizDist = Math.cos(this.camPitch) * this.camDist;
    const offsetX = Math.sin(this.camYaw) * horizDist;
    const offsetZ = Math.cos(this.camYaw) * horizDist;
    const offsetY = Math.sin(this.camPitch) * this.camDist;

    this.camera.position.set(
      this.camTargetPos.x + offsetX,
      this.camTargetPos.y + offsetY,
      this.camTargetPos.z + offsetZ
    );
    this.camera.lookAt(this.camTargetPos);

    // 5b. Sync 10 Strong AI Rivals in RACE mode
    if (rivals && rivals.length > 0 && this.rivalVisuals.length > 0) {
      this.syncRivals(rivals, time);
    }

    // Subtle speed + Nitro FOV widening for visceral turbo surge
    const nitroFovBonus = truck.nitroActive ? 10.5 : 0;
    const targetFov = 48 + clamp(truck.speedKmh / 140, 0, 1) * 9 + nitroFovBonus;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, truck.nitroActive ? 7.5 : 4.5, dt);
      this.camera.updateProjectionMatrix();
    }

    this.renderer.render(this.scene, this.camera);
  }

  public getYawDegrees(): number {
    const deg = ((THREE.MathUtils.radToDeg(this.camYaw) % 360) + 360) % 360;
    return Math.round(deg);
  }

  public resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2.5));
  }

  private clearWorldGroup(): void {
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children[0];
      this.worldGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else if (mat) {
          mat.dispose();
        }
      });
    }
  }

  public dispose(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    dom.removeEventListener('wheel', this.boundWheel);
    dom.removeEventListener('webglcontextlost', this.boundContextLost);
    dom.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.clearWorldGroup();
    this.roadTex.dispose();
    this.checkerTex.dispose();
    this.shadowTex.dispose();
    this.tireTrackTex.dispose();
    if (this.envMap) this.envMap.dispose();
    this.renderer.dispose();
    if (dom.parentElement) dom.parentElement.removeChild(dom);
  }
}
