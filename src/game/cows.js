// The Secret Cow Level: a whimsical pasture hidden on the western meadow of the Aurel Court.
// Once the Aurel spire sings and its field chimes have been set right, ringing S-M-L-S-M-L-L-L-S
// calls forth a herd of large passive brown cattle across the western meadow for three minutes,
// with fresh cattle reinforcing nearby every thirty seconds. Culling fifty in a single run unlocks
// the previously hidden 'Cow Slayer!' polka-dot cape.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COMMON, SKYMAP } from '../engine/glsl.js';
import { SKY_SAMPLE, SH_GLSL } from '../engine/sky.js';
import { LIGHTING } from '../engine/lighting.js';
import { TERRAIN_SAMPLING } from '../world/terrain.js';
import { POOLS } from '../world/layout.js';

// Western meadow of the Aurel mesa (matching the highlighted oval west of the Aurel Court spire).
export const PASTURE = { cx: -55, cz: 560, rx: 158, rz: 228, goal: 50, duration: 180, count: 180, waveEvery: 30, waveCount: 50, max: 380 };

// Part tags baked into aPart.w so a single instanced draw animates legs, grazing head, and tail:
//   0: barrel torso / udder / rump
//   1: front-left leg   (pivot y=0.84, z=+0.56)
//   2: front-right leg  (pivot y=0.84, z=+0.56)
//   3: hind-left leg    (pivot y=0.86, z=-0.58)
//   4: hind-right leg   (pivot y=0.86, z=-0.58)
//   5: neck / head / horns / ears / snout / cowbell (pivot y=1.18, z=+0.68)
//   6: tail & tuft      (pivot y=1.24, z=-0.88)
const COW_ANIM_GLSL = /* glsl */ `
vec3 animateCow(vec3 p, inout vec3 n, float part, vec4 state) {
  float ph = state.x, gait = clamp(state.y, 0.0, 1.0), graze = clamp(-state.y, 0.0, 1.0);
  // Subtle barrel breathing and side-to-side walk roll.
  if (part < 0.5) {
    p.y += 0.015 * sin(ph * 2.0) * gait;
    p.x += 0.02 * sin(ph) * gait;
  }
  // 4-beat quadruped walk cycle: FL (0), BR (pi*0.5), FR (pi), BL (pi*1.5).
  if (part >= 0.5 && part < 4.5) {
    float off = part < 1.5 ? 0.0 : part < 2.5 ? 3.14159 : part < 3.5 ? 4.71239 : 1.5708;
    float a = 0.42 * gait * sin(ph + off);
    float lift = max(0.0, cos(ph + off)) * 0.06 * gait;
    vec3 piv = vec3(0.0, part < 2.5 ? 0.84 : 0.86, part < 2.5 ? 0.56 : -0.58);
    vec3 q = p - piv;
    float c = cos(a), s = sin(a);
    p = piv + vec3(q.x, q.y * c - q.z * s + lift, q.y * s + q.z * c);
    n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
  } else if (part > 4.5 && part < 5.5) {
    // Gentle walking head bob, or dipping down to crop the meadow grass when standing still.
    float nod = 0.09 * gait * sin(ph * 2.0 - 0.6) + 0.52 * graze;
    float yaw = 0.14 * graze * sin(ph * 0.7);
    vec3 piv = vec3(0.0, 1.18, 0.68);
    vec3 q = p - piv;
    float c = cos(nod), s = sin(nod);
    q = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);
    vec3 nn = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
    float cy = cos(yaw), sy = sin(yaw);
    p = piv + vec3(q.x * cy + q.z * sy, q.y, -q.x * sy + q.z * cy);
    n = vec3(nn.x * cy + nn.z * sy, nn.y, -nn.x * sy + nn.z * cy);
  } else if (part > 5.5) {
    // Lazy fly-swishing tail arc.
    float sw = 0.38 * sin(ph * 1.35 + 1.1);
    vec3 piv = vec3(0.0, 1.24, -0.88);
    vec3 q = p - piv;
    float c = cos(sw), s = sin(sw);
    p = piv + vec3(q.x * c - q.y * s, q.x * s + q.y * c, q.z);
    n = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  }
  return p;
}`;

const COW_VERT = /* glsl */ `
in vec4 aPart;    // base linear rgb in xyz, partId in w
in vec4 iCow;     // phase, gait (+walk / -graze), flash, coat tint
out vec3 vWorld; out vec3 vNormal; out vec3 vRest; out vec3 vColor; out float vFlash; out float vPart;
${COW_ANIM_GLSL}
void main() {
  vec3 n = normal;
  vec3 p = animateCow(position, n, aPart.w, iCow);
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  vRest = position;
  // Coat variation shifts the brown hide between warm russet, chestnut, and deep cocoa,
  // while leaving pale horns/muzzle, golden bell, and dark hooves true to their material.
  float isHide = step(aPart.r, 0.35) * step(0.03, aPart.r);
  vec3 tint = mix(vec3(0.84, 0.78, 0.74), vec3(1.22, 1.08, 0.92), iCow.w);
  vColor = aPart.rgb * mix(vec3(1.0), tint, isHide);
  vFlash = iCow.z;
  vPart = aPart.w;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const COW_DEPTH_VERT = /* glsl */ `
in vec4 aPart;
in vec4 iCow;
${COW_ANIM_GLSL}
void main() {
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 p = animateCow(position, n, aPart.w, iCow);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
}`;

const COW_FRAG = /* glsl */ `
${COMMON}
${SKYMAP}
${SKY_SAMPLE}
${SH_GLSL}
${TERRAIN_SAMPLING}
${LIGHTING}
in vec3 vWorld; in vec3 vNormal; in vec3 vRest; in vec3 vColor; in float vFlash; in float vPart;
void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  float n = fbm3(vRest * 14.0, 3), dapple = vnoise3(vRest * 3.6);
  vec3 alb = vColor * (0.88 + 0.24 * dapple) * (0.92 + 0.16 * n);
  float goldBell = step(0.85, vColor.r) * step(0.55, vColor.g) * step(vColor.b, 0.35);
  float rough = goldBell > 0.5 ? 0.28 : 0.82;
  float metal = goldBell > 0.5 ? 0.95 : 0.0;
  float vis = sunVisibility(vWorld + N * 0.04 + uSunDir * 0.08);
  vec3 col = shadeSurface(alb, rough, metal, N, V, vis, 0.92, 0.0);
  col += alb * (1.0 - 0.7 * metal) * lampLight(vWorld, N);
  float fres = pow(1.0 - saturate(dot(N, V)), 3.0);
  col += alb * shIrradiance(N) * fres * 0.55;
  col += vec3(1.1, 0.95, 0.78) * vFlash;
  gl_FragColor = vec4(col, 1.0);
}`;

function buildCowGeometry() {
  const parts = [];
  const add = (geo, rgb, partId) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      arr[i * 4] = rgb[0]; arr[i * 4 + 1] = rgb[1]; arr[i * 4 + 2] = rgb[2]; arr[i * 4 + 3] = partId;
    }
    g.setAttribute('aPart', new THREE.BufferAttribute(arr, 4));
    parts.push(g);
  };
  const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
    g.translate(x, y, z);
    return g;
  };
  const cyl = (rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sz = 1) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.scale(sx, 1, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
    g.translate(x, y, z);
    return g;
  };

  // Linear PBR albedos tuned for the Vale's ACES/sunlight exposure: rich warm brown cattle!
  const HIDE = [0.165, 0.074, 0.031];       // warm chestnut brown coat
  const DARK_HIDE = [0.095, 0.041, 0.017];  // darker saddle/shoulders/ears/stockings
  const HOOF = [0.026, 0.022, 0.020];       // dark cloven hooves
  const MUZZLE = [0.46, 0.35, 0.28];        // pale tan-pink muzzle
  const HORN = [0.58, 0.53, 0.41];          // ivory-cream curved horns
  const UDDER = [0.42, 0.27, 0.24];         // rosy-tan udder
  const BELL = [0.96, 0.72, 0.24];          // gleaming Aurel brass cowbell

  // Heavy barrel torso, muscular brisket/withers hump, and broad haunches (~2.1 m nose-to-tail before scale).
  add(cyl(0.46, 0.48, 1.48, 12, 0, 1.04, -0.04, Math.PI / 2, 0, 0, 0.96, 1.06), HIDE, 0);
  add(box(0.84, 0.68, 0.62, 0, 1.12, 0.44, 0.08, 0, 0), DARK_HIDE, 0);    // deep shoulders & withers
  add(box(0.86, 0.64, 0.56, 0, 1.08, -0.58, -0.05, 0, 0), HIDE, 0);       // broad rump
  add(box(0.32, 0.26, 0.46, 0, 0.82, 0.56, 0.18, 0, 0), DARK_HIDE, 0);    // hanging dewlap brisket
  add(cyl(0.18, 0.15, 0.22, 8, 0, 0.66, -0.36, 0, 0, 0, 0.95, 1.15), UDDER, 0); // udder

  // Four sturdy articulated legs with knee joints and dark hooves.
  const legs = [
    [-0.27, 0.56, 1], [0.27, 0.56, 2],
    [-0.28, -0.58, 3], [0.28, -0.58, 4],
  ];
  for (const [lx, lz, id] of legs) {
    add(cyl(0.125, 0.095, 0.46, 8, lx, 0.64, lz), HIDE, id);
    add(cyl(0.092, 0.075, 0.36, 8, lx, 0.26, lz), DARK_HIDE, id);
    add(box(0.16, 0.11, 0.19, lx, 0.055, lz + 0.02), HOOF, id);
  }

  // Thick sloping neck, blocky bovine head, pale muzzle, nostrils/eyes, floppy ears, curved horns, & gold cowbell!
  add(box(0.46, 0.50, 0.52, 0, 1.24, 0.82, -0.36, 0, 0), DARK_HIDE, 5);   // neck
  add(box(0.44, 0.42, 0.46, 0, 1.33, 1.10, 0.12, 0, 0), HIDE, 5);         // forehead & skull
  add(box(0.38, 0.28, 0.30, 0, 1.21, 1.34, 0.12, 0, 0), MUZZLE, 5);       // broad wet snout
  for (const sg of [-1, 1]) {
    add(box(0.06, 0.07, 0.07, sg * 0.215, 1.38, 1.15), HOOF, 5);          // dark gentle eyes
    add(box(0.05, 0.04, 0.04, sg * 0.10, 1.22, 1.48), HOOF, 5);           // nostrils
    add(box(0.24, 0.09, 0.14, sg * 0.31, 1.41, 1.01, 0, -sg * 0.2, -sg * 0.28), DARK_HIDE, 5); // floppy ears
    // Outward-and-upward curving cream horns
    add(cyl(0.042, 0.058, 0.22, 7, sg * 0.25, 1.54, 1.02, 0.15, 0, -sg * 0.72), HORN, 5);
    add(cyl(0.016, 0.042, 0.20, 7, sg * 0.37, 1.66, 1.05, 0.28, 0, -sg * 0.22), HORN, 5);
  }
  // Collar strap & gleaming brass Aurel cowbell under the throat
  add(box(0.50, 0.54, 0.08, 0, 1.21, 0.86, -0.36, 0, 0), HOOF, 5);
  add(cyl(0.055, 0.085, 0.14, 8, 0, 0.91, 0.94, 0.1, 0, 0), BELL, 5);

  // Hanging tail and dark brush tuft
  add(cyl(0.032, 0.024, 0.62, 6, 0, 0.95, -0.92, -0.14, 0, 0), HIDE, 6);
  add(cyl(0.058, 0.022, 0.20, 7, 0, 0.61, -0.96, -0.14, 0, 0), DARK_HIDE, 6);

  return mergeGeometries(parts);
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export class Cows {
  constructor(game, pipe) {
    this.g = game; this.pipe = pipe;
    this.list = [];
    this.active = false;
    this.left = 0;
    this.slain = 0;
    this.goal = PASTURE.goal;
    this.max = PASTURE.max ?? PASTURE.count;
    this.mooTimer = 2.5;
    this.waveTimer = PASTURE.waveEvery;

    const geo = buildCowGeometry();
    this.stateAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.stateAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iCow', this.stateAttr);

    const mat = new THREE.ShaderMaterial({
      vertexShader: COW_VERT, fragmentShader: COW_FRAG,
      defines: pipe.depthDefines, uniforms: pipe.lit(), side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    pipe.scene.add(this.mesh);

    const depth = new THREE.ShaderMaterial({
      vertexShader: COW_DEPTH_VERT, fragmentShader: 'void main() {}',
      colorWrite: false, side: THREE.DoubleSide,
    });
    this.shadowMesh = new THREE.InstancedMesh(geo, depth, this.max);
    this.shadowMesh.instanceMatrix = this.mesh.instanceMatrix;
    this.shadowMesh.frustumCulled = false; this.shadowMesh.count = 0;
    pipe.shadows.scene.add(this.shadowMesh);

    this._pool = POOLS.find((p) => p.id === 'aurelPool');
  }

  // True when (x, z) sits safely on dry Aurel Mesa turf inside the highlighted western oval.
  _validSpot(x, z, margin = 0) {
    const W = this.g.world;
    const rx = PASTURE.rx - margin, rz = PASTURE.rz - margin;
    if (rx <= 4 || rz <= 4) return false;
    if (((x - PASTURE.cx) / rx) ** 2 + ((z - PASTURE.cz) / rz) ** 2 > 1) return false;
    const h = W.groundHeight(x, z);
    // Aurel mesa top is h ~ 162 m (whereas neighbouring south1 across the gorge is h ~ 192 m).
    if (h < 156.5 || h > 170) return false;
    for (const [dx, dz] of [[4.5, 0], [-4.5, 0], [0, 4.5], [0, -4.5]]) {
      const nh = W.groundHeight(x + dx, z + dz);
      if (nh < 156 || nh > 170 || Math.abs(nh - h) > 2.6) return false;
    }
    if (Number.isFinite(W.waterLevel(x, z))) return false;
    if (this._pool && Math.hypot(x - this._pool.x, z - this._pool.z) < this._pool.r + 6) return false;
    // Keep clear of the paved Aurel Court pad and the chime stand itself.
    if (Math.hypot(x - 136, z - 546) < 28) return false;
    const chime = this.g.chimes?.list?.find((c) => c.id === 'aurel');
    if (chime && Math.hypot(x - chime.x, z - chime.z) < 7.5) return false;
    return true;
  }

  _addCow(x, z) {
    const g = this.g, y = g.world.groundHeight(x, z);
    const seed = Math.random();
    const scale = 1.12 + seed * 0.24;   // large full-grown brown cows!
    const hpMax = 30;
    const cow = {
      isCow: true,
      alive: true,
      state: 'roam',
      pos: new THREE.Vector3(x, y, z),
      yaw: Math.random() * 6.283,
      wantYaw: Math.random() * 6.283,
      speed: 0,
      cruise: 0.85 + Math.random() * 0.55,
      timer: 1 + Math.random() * 5,
      grazing: Math.random() < 0.35,
      phase: Math.random() * 6.283,
      gait: 0,
      flash: 0,
      spawnK: 0.01,
      deathT: 0,
      fallSide: Math.random() < 0.5 ? -1 : 1,
      coat: Math.random(),
      seed,
      scale,
      hp: hpMax,
      def: { name: 'Aurel Cow', hp: hpMax, radius: 0.95 * scale, core: 1.05 * scale },
      get center() { return new THREE.Vector3(this.pos.x, this.pos.y + this.def.core, this.pos.z); },
    };
    this.list.push(cow);
    if (Math.hypot(x - g.player.pos.x, z - g.player.pos.z) < 95) {
      g.vfx.wave(x, y + 0.08, z, { r0: 0.3, r1: 2.8, life: 0.7, strength: 0.8, width: 0.08, color: [3.2, 2.3, 1.0] });
    }
    return cow;
  }

  // Every thirty seconds, reinforce the pasture with fresh cattle clustered near the hero so
  // there is always a dense herd close at hand.
  _spawnWave(want = PASTURE.waveCount) {
    const g = this.g, p = g.player;
    const budget = Math.min(want, this.max - this.list.length);
    if (budget <= 0) return 0;

    // Anchor around the hero if he is out on the pasture, otherwise pull toward the nearest valid grass.
    let ax = p.pos.x, az = p.pos.z;
    if (!this._validSpot(ax, az, 6)) {
      const chime = g.chimes?.list?.find((c) => c.id === 'aurel');
      const refX = chime ? chime.x - 28 : 25, refZ = chime ? chime.z : 548;
      const nearHero = Math.hypot(ax - PASTURE.cx, az - PASTURE.cz) < 290;
      ax = nearHero ? ax * 0.65 + PASTURE.cx * 0.35 : refX;
      az = nearHero ? az * 0.65 + PASTURE.cz * 0.35 : refZ;
    }

    let added = 0;
    for (let tries = 0; tries < 1800 && added < budget; tries++) {
      let x, z;
      if (Math.random() < 0.75) {
        const a = Math.random() * 6.283, r = 9 + Math.random() * 48;
        x = ax + Math.cos(a) * r;
        z = az + Math.sin(a) * r;
      } else {
        const u = Math.random() * 2 - 1, v = Math.random() * 2 - 1;
        if (u * u + v * v > 0.95) continue;
        x = PASTURE.cx + u * PASTURE.rx;
        z = PASTURE.cz + v * PASTURE.rz;
      }
      if (!this._validSpot(x, z, 4)) continue;
      if (Math.hypot(x - p.pos.x, z - p.pos.z) < 4.5) continue;
      if (this.list.some((c) => c.alive && Math.hypot(c.pos.x - x, c.pos.z - z) < 2.2)) continue;
      this._addCow(x, z);
      added++;
    }
    if (added > 0) {
      g.emit('cow', { phase: 'wave', added, total: this.list.length });
    }
    return added;
  }

  begin() {
    const g = this.g;
    this.list.length = 0;
    this.active = true;
    this.left = PASTURE.duration;
    this.slain = 0;
    this.awardedThisRun = false;
    this.mooTimer = 1.8;
    this.waveTimer = PASTURE.waveEvery;

    const chime = g.chimes?.list?.find((c) => c.id === 'aurel');
    // Place a welcoming vanguard herd right down the western grass from the Aurel chimes so the
    // player immediately sees cattle materialising, then scatter grazing herds across the oval.
    const seeds = [];
    if (chime) {
      for (let k = 0; k < 42 && seeds.length < 22; k++) {
        const a = Math.PI + (Math.random() - 0.5) * 1.65, r = 12 + Math.random() * 52;
        const x = chime.x + Math.cos(a) * r, z = chime.z + Math.sin(a) * r;
        if (this._validSpot(x, z, 5) && seeds.every(([sx, sz]) => Math.hypot(sx - x, sz - z) >= 2.25)) seeds.push([x, z]);
      }
    }
    // Cluster centres for natural grazing herds across the oval, plus free roamers.
    const herds = [];
    for (let tries = 0; tries < 360 && herds.length < 28; tries++) {
      const u = Math.random() * 2 - 1, v = Math.random() * 2 - 1;
      if (u * u + v * v > 0.94) continue;
      const x = PASTURE.cx + u * PASTURE.rx, z = PASTURE.cz + v * PASTURE.rz;
      if (this._validSpot(x, z, 8) && herds.every(([hx, hz]) => Math.hypot(hx - x, hz - z) > 18.5)) herds.push([x, z]);
    }
    for (let tries = 0; tries < 4200 && seeds.length < PASTURE.count; tries++) {
      let x, z;
      if (herds.length && Math.random() < 0.76) {
        const [hx, hz] = herds[seeds.length % herds.length];
        const a = Math.random() * 6.283, r = 2.5 + Math.random() * 21;
        x = hx + Math.cos(a) * r; z = hz + Math.sin(a) * r;
      } else {
        const u = Math.random() * 2 - 1, v = Math.random() * 2 - 1;
        if (u * u + v * v > 0.96) continue;
        x = PASTURE.cx + u * PASTURE.rx; z = PASTURE.cz + v * PASTURE.rz;
      }
      if (!this._validSpot(x, z, 4)) continue;
      if (seeds.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 2.25)) continue;
      seeds.push([x, z]);
    }

    for (const [x, z] of seeds) this._addCow(x, z);

    g.flash = Math.max(g.flash, 0.35);
    if (chime) {
      for (const [dl, r] of [[0, 14], [0.24, 24]]) {
        g.vfx.wave(chime.x, chime.y + 0.2, chime.z, { r0: 0.8, r1: r, life: 1.2, strength: 1.2, width: 0.06, color: [3.4, 2.5, 1.1], delay: dl });
      }
    }
    g.emit('cow', { phase: 'begin', total: this.list.length, goal: this.goal, duration: this.left });
    this._writeInstances();
  }

  stop(expired = false) {
    if (!this.active) return;
    const g = this.g, p = g.player;
    for (const c of this.list) {
      if (p.lockTarget === c) { p.lockTarget = null; g.emit('lock', { target: null }); }
      if (expired && c.alive && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) < 85) {
        g.particles.burst(c.pos.x, c.pos.y + 1.0, c.pos.z, 14, { speed: 2.6, life: 0.8, size: 0.07, color: [2.8, 2.1, 1.2], gravity: -1.2, drag: 1.2, up: 1.4 });
        g.vfx.wave(c.pos.x, c.pos.y + 0.08, c.pos.z, { r0: 2.2, r1: 0.3, life: 0.55, strength: 0.65, width: 0.08, color: [2.8, 2.1, 1.1] });
      }
    }
    this.active = false;
    this.left = 0;
    this.list.length = 0;
    this.mesh.count = 0;
    this.shadowMesh.count = 0;
    if (expired) {
      const wonCape = this.slain >= this.goal;
      if (wonCape && !g.cowCape) { g.cowCape = true; try { localStorage.setItem('unsung-vale-cow-v1', '1'); } catch { /* storage may be unavailable */ } g.save(); }
      g.emit('cow', { phase: 'end', slain: this.slain, goal: this.goal, wonCape, unlocked: this.awardedThisRun });
    }
  }

  tracker() {
    if (!this.active) return null;
    const sec = Math.max(0, Math.ceil(this.left));
    const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, '0');
    return {
      title: 'Secret Cow Level',
      text: this.slain >= this.goal ? `Cow Slayer! earned  ·  ${mm}:${ss}` : `Cull fifty cows  ·  ${mm}:${ss}`,
      count: this.slain >= this.goal ? `${this.slain} culled` : `${this.slain} / ${this.goal}`,
      mark: null,
      urgent: this.left < 15 && this.slain < this.goal,
    };
  }

  hit(c, dmg, from, heavy = false) {
    if (!c.alive) return false;
    const g = this.g;
    c.hp = Math.max(0, c.hp - dmg);
    c.flash = 1.0;
    c.grazing = false;
    if (from) {
      const dx = c.pos.x - from.x, dz = c.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
      const push = heavy ? 1.15 : 0.55;
      const nx = c.pos.x + (dx / d) * push, nz = c.pos.z + (dz / d) * push;
      if (this._validSpot(nx, nz, 1)) { c.pos.x = nx; c.pos.z = nz; c.pos.y = g.world.groundHeight(nx, nz); }
      c.wantYaw = Math.atan2(dx, dz);
    }
    g.particles.burst(c.pos.x, c.pos.y + 1.1 * c.scale, c.pos.z, heavy ? 22 : 12, {
      speed: heavy ? 8 : 5.5, life: 0.45, size: 0.06, color: [3.2, 2.2, 1.2], gravity: 11, drag: 1.4, streak: 0.1,
    });
    if (c.hp <= 0) {
      c.alive = false;
      c.state = 'dying';
      c.deathT = 0;
      this.slain++;
      if (g.player.lockTarget === c) { g.player.lockTarget = null; g.emit('lock', { target: null }); }
      g.vfx.wave(c.pos.x, c.pos.y + 0.08, c.pos.z, { r0: 0.35, r1: 3.4, life: 0.55, strength: 0.85, width: 0.08, color: [3.2, 2.3, 1.0] });
      g.particles.burst(c.pos.x, c.pos.y + 1.0 * c.scale, c.pos.z, 30, {
        speed: 4.5, life: 0.9, size: 0.07, color: [3.6, 2.7, 1.5], gravity: -1.0, drag: 1.1, up: 1.6,
      });
      g.emit('cow', { phase: 'slain', pos: c.pos, seed: c.seed, slain: this.slain, goal: this.goal });
      if (this.slain >= this.goal && !this.awardedThisRun) {
        this.awardedThisRun = true;
        const firstUnlock = !g.cowCape;
        g.cowCape = true;
        try { localStorage.setItem('unsung-vale-cow-v1', '1'); } catch { /* storage may be unavailable */ }
        g.save();
        g.emit('cow', { phase: 'cape', firstUnlock, slain: this.slain });
      }
    } else {
      g.emit('cow', { phase: 'hit', pos: c.pos, seed: c.seed, killed: false });
    }
    return true;
  }

  update(dt, playing) {
    if (!this.active) return;
    const g = this.g, W = g.world, p = g.player;
    if (g.cine) { this.mesh.visible = false; this.shadowMesh.visible = false; return; }
    this.mesh.visible = true; this.shadowMesh.visible = true;

    if (!playing) return;
    this.left -= dt;
    if (this.left <= 0) {
      this.stop(true);
      return;
    }

    // Reinforce the herd every thirty seconds so fresh cattle keep gathering near the hero.
    this.waveTimer -= dt;
    if (this.waveTimer <= 0 && this.left > 2) {
      this.waveTimer += PASTURE.waveEvery;
      this._spawnWave(PASTURE.waveCount);
    }

    // Occasional contented pasture Moo from one of the nearby grazing cows.
    this.mooTimer -= dt;
    if (this.mooTimer <= 0) {
      this.mooTimer = 1.8 + Math.random() * 2.5;
      const near = this.list.filter((c) => c.alive && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) < 78);
      if (near.length) {
        const pick = near[Math.floor(Math.random() * near.length)];
        g.emit('cow', { phase: 'grazingMoo', pos: pick.pos, seed: pick.seed });
      }
    }

    let aliveCount = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      c.flash = Math.max(0, c.flash - dt * 4.5);
      c.spawnK = Math.min(1, c.spawnK + dt * 2.8);
      if (!c.alive) {
        c.deathT += dt;
        if (c.deathT >= 0.52) this.list.splice(i, 1);
        continue;
      }
      aliveCount++;
      c.timer -= dt;
      if (c.timer <= 0) {
        // Alternate lazily between ambling to a fresh patch of grass and pausing to graze.
        c.grazing = !c.grazing && Math.random() < 0.42;
        c.timer = c.grazing ? 2.2 + Math.random() * 3.5 : 3.0 + Math.random() * 5.0;
        if (!c.grazing) {
          // Bias heading gently back toward the pasture heart if nearing the oval's edge.
          const ex = (c.pos.x - PASTURE.cx) / PASTURE.rx, ez = (c.pos.z - PASTURE.cz) / PASTURE.rz;
          if (ex * ex + ez * ez > 0.68) {
            c.wantYaw = Math.atan2(PASTURE.cx - c.pos.x, PASTURE.cz - c.pos.z) + (Math.random() - 0.5) * 0.9;
          } else {
            c.wantYaw = c.yaw + (Math.random() - 0.5) * 2.2;
          }
        }
      }

      const targetSpeed = c.grazing ? 0 : c.cruise;
      c.speed += (targetSpeed - c.speed) * Math.min(1, dt * 3.2);
      if (!c.grazing) {
        let dy = Math.atan2(Math.sin(c.wantYaw - c.yaw), Math.cos(c.wantYaw - c.yaw));
        c.yaw += dy * Math.min(1, dt * 1.9);
      }

      if (c.speed > 0.03) {
        const nx = c.pos.x + Math.sin(c.yaw) * c.speed * dt;
        const nz = c.pos.z + Math.cos(c.yaw) * c.speed * dt;
        if (this._validSpot(nx, nz, 3)) {
          c.pos.x = nx; c.pos.z = nz;
          c.pos.y = W.groundHeight(nx, nz);
        } else {
          c.wantYaw = Math.atan2(PASTURE.cx - c.pos.x, PASTURE.cz - c.pos.z) + (Math.random() - 0.5) * 0.7;
          c.yaw += 0.9 * dt;
        }
      }

      // Soft body separation so the hero does not walk straight inside a cow's barrel.
      const dx = p.pos.x - c.pos.x, dz = p.pos.z - c.pos.z, dist = Math.hypot(dx, dz);
      const minR = c.def.radius + 0.34;
      if (dist < minR && dist > 1e-4 && Math.abs(p.pos.y - c.pos.y) < 2.2) {
        const push = (minR - dist) * 0.55;
        p.pos.x += (dx / dist) * push;
        p.pos.z += (dz / dist) * push;
      }

      const walkNorm = Math.min(1, c.speed / Math.max(0.4, c.cruise));
      const wantGait = c.grazing && c.speed < 0.12 ? -0.9 : walkNorm;
      c.gait += (wantGait - c.gait) * Math.min(1, dt * 4.5);
      c.phase += dt * (c.grazing ? 1.8 : 1.4 + c.speed * 3.4);
    }

    // Never let the pasture run dry mid-event: if the hero somehow clears every cow, call in another wave.
    if (aliveCount === 0 && this.list.length === 0 && this.left > 2) {
      this._spawnWave(PASTURE.waveCount);
    }
    this._writeInstances();
  }

  _writeInstances() {
    const arr = this.stateAttr.array;
    let n = 0;
    for (const c of this.list) {
      if (n >= this.max) break;
      const tip = c.alive ? 0 : Math.min(1, c.deathT / 0.36);
      const fade = c.alive ? c.spawnK : Math.max(0.01, 1 - Math.max(0, c.deathT - 0.32) / 0.2);
      const roll = tip * tip * 1.48 * c.fallSide;
      const lift = c.alive ? 0 : Math.sin(Math.min(1, c.deathT / 0.28) * Math.PI) * 0.28;
      _p.set(c.pos.x, c.pos.y + lift, c.pos.z);
      _q.setFromEuler(_e.set(0, c.yaw, roll, 'YXZ'));
      _s.setScalar(c.scale * fade);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      arr[n * 4] = c.phase;
      arr[n * 4 + 1] = c.alive ? c.gait : 1.0;
      arr[n * 4 + 2] = c.flash;
      arr[n * 4 + 3] = c.coat;
      n++;
    }
    this.mesh.count = n;
    this.shadowMesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.stateAttr.needsUpdate = true;
  }
}
