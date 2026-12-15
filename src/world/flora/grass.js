// Ground cover: grass clumps and flower bunches in a grid of cells that follows the camera.
// Blades are placed, bent and lit entirely in the vertex shader (the fragment shader only
// writes the colour), so a dense meadow costs almost nothing per pixel.
import * as THREE from 'three';
import { COMMON, SKYMAP } from '../../engine/glsl.js';
import { SKY_SAMPLE, SH_GLSL } from '../../engine/sky.js';
import { LIGHTING } from '../../engine/lighting.js';
import { TERRAIN_SAMPLING } from '../terrain.js';
import { mulberry32 } from '../../util/noise.js';

import { MEADOW_GLSL } from '../meadow.js';
import { POOLS } from '../layout.js';

const CELL = 16;           // grass cell size (m): small, so density can step down with distance
const FCELL = 32;          // flower cell size: fewer, larger draws

// Shared placement: where ground cover may grow, and how tall.
const PLACE = /* glsl */ `
uniform sampler2D uNCore;
uniform sampler2D uNoise;
uniform sampler2D uPathTex;
uniform vec3 uWind;
uniform float uTime;
uniform float uFadeDist;
uniform vec4 uPools[7];     // xz: centre, z: radius, w: water level of each mesa-top pool
${MEADOW_GLSL}
// x: height above sea level, y: growth 0..1 (0 = nothing grows here), z: macro tone,
// w: meadow family (lush to dry). clover is set to how much of a low clover patch this is.
float gClover;
vec3 gShade;
vec4 groundInfo(vec2 xz) {
  float h = terrainHeight(xz);
  vec4 nm = textureLod(uNCore, xz / CORE_SIZE + 0.5, 0.0);
  vec4 n1 = textureLod(uNoise, xz / 410.0, 0.0);
  vec4 n2 = textureLod(uNoise, xz / 57.0 + 0.31, 0.0);
  float cliff = smoothstep(0.3, 0.7, nm.a + (n2.r - 0.5) * 0.35);
  float soil = smoothstep(0.66, 0.8, n2.r);
  // Grass comes down close to the lake shore; nothing grows under the water of a pool.
  float grow = (1.0 - smoothstep(0.02, 0.2, cliff)) * smoothstep(0.7, 1.5, h) * (1.0 - soil * 0.85);
  for (int i = 0; i < 7; i++) {
    if (h < uPools[i].w + 0.25 && distance(xz, uPools[i].xy) < uPools[i].z + 8.0) grow = 0.0;
  }
  grow *= step(max(abs(xz.x), abs(xz.y)), CORE_SIZE * 0.45);
  grow *= 1.0 - smoothstep(0.25, 0.7, textureLod(uPathTex, xz / CORE_SIZE + 0.5, 0.0).r);
  vec4 pn = textureLod(uNoise, xz / 13.0 + 0.7, 0.0);
  gClover = meadowClover(pn.g);
  gShade = meadowShade(pn.b, n2.g);
  return vec4(h, grow, n1.r, meadowFamily(n1, n2, pn.r));
}
// One unfiltered shadow lookup is plenty for a blade of grass.
float coverShadow(vec3 p) {
  float v = terrainSunVis(p) * cloudShadow(p);
  for (int i = 0; i < 2; i++) {
    vec4 c = uCsmMat[i] * vec4(p, 1.0);
    if (max(abs(c.x), abs(c.y)) < 0.96) { vec2 uv = c.xy * 0.5 + 0.5; uv.x = (uv.x + float(i)) * 0.5; return v * shadowTap(uShadowCsm, vec3(uv, c.z + 0.002)); }
  }
  vec4 c = uStaticMat * vec4(p, 1.0);
  if (max(abs(c.x), abs(c.y)) < 0.995) v *= shadowTap(uShadowStatic, vec3(c.xy * 0.5 + 0.5, c.z + 0.003));
  return v;
}
vec2 windBend(vec2 xz, float stiff) {
  vec2 wd = uWind.xz;
  float wave = sin(uTime * 1.1 - dot(xz, wd) * 0.22) * 0.5 + sin(uTime * 2.3 + dot(xz, vec2(0.31, 0.17))) * 0.25;
  return wd * (0.22 + 0.3 * wave) * stiff + vec2(sin(uTime * 3.1 + xz.x * 1.7), cos(uTime * 2.7 + xz.y * 1.9)) * 0.04;
}`;

const GRASS_VERT = /* glsl */ `
${COMMON}
${SKYMAP}
${SKY_SAMPLE}
${SH_GLSL}
${TERRAIN_SAMPLING}
${LIGHTING}
${PLACE}
in vec4 iBlade;     // xy: position inside the cell, zw: random
out vec3 vColor;
void main() {
  vec3 origin = modelMatrix[3].xyz;
  vec2 xz = origin.xz + iBlade.xy;
  float bi = position.z;
  vec2 rr = hash22(xz * 3.17 + bi * 7.1);
  xz += (hash22(xz + bi * 1.9) - 0.5) * 0.5;
  vec4 gi = groundInfo(xz);
  float dist = distance(vec3(xz.x, gi.x, xz.y), cameraPosition);
  float fade = 1.0 - smoothstep(uFadeDist * 0.72, uFadeDist, dist);
  float scale = gi.y * fade * step(iBlade.z, gi.y + 0.15);
  if (scale < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vColor = vec3(0.0); return; }

  float t = position.y;
  // Taller where the meadow is lush, cropped short in the clover.
  float height = (0.13 + 0.2 * gi.z + 0.2 * smoothstep(0.35, 0.8, gi.w) + 0.3 * rr.x * rr.x * rr.x) * (0.55 + 0.45 * scale) * mix(1.0, 0.6, gClover);
  float width = 0.019 * (1.0 + dist * 0.11) * mix(1.0, 1.6, gClover);
  float yaw = rr.y * 6.2831853;
  vec2 dir = vec2(cos(yaw), sin(yaw));
  // Blades arch over under their own weight, the tall ones most.
  vec2 bend = (dir * (0.28 + 0.6 * rr.x) + windBend(xz, 1.0)) * t * t;
  float droop = 1.0 - 0.3 * min(dot(bend, bend), 1.6);
  vec3 p = vec3(xz.x, gi.x, xz.y) + vec3(bend.x, t * droop, bend.y) * height;
  // Full for most of its length, drawn to a point only at the tip.
  p += vec3(-dir.y, 0.0, dir.x) * position.x * width * (1.0 - t * t * 0.9);

  // Lighting per vertex: sun through and onto the blade, sky from above, dark at the root.
  vec3 base = vec3(xz.x, gi.x + 0.15, xz.y);
  vec3 V = normalize(cameraPosition - p);
  float vis = coverShadow(base + uSunDir * 0.3);
  vec3 tip = meadowTip(gi.w, rr);
  // A few dry straws stand in any patch; clover is darker and bluer.
  tip = mix(tip, vec3(0.36, 0.31, 0.14), step(0.94, rr.x) * 0.8);
  tip = mix(tip, tip * vec3(0.62, 0.92, 0.78), gClover) * gShade;
  vec3 root = tip * vec3(0.58, 0.66, 0.6);
  vec3 alb = mix(root, tip, t) * mix(vec3(0.82, 0.9, 0.8), vec3(1.16, 1.08, 0.94), gi.z);
  vec3 N = normalize(vec3(bend.x * 0.6, 1.0, bend.y * 0.6));
  float ndl = saturate(dot(N, uSunDir)) * 0.55 + 0.25;
  float back = pow(saturate(dot(-V, uSunDir)), 2.0) * t;
  vec3 col = alb * uSunColor * 0.3183 * vis * (ndl + back * 1.3);
  col += alb * (shIrradiance(vec3(0.0, 1.0, 0.0)) + bounceLight(vec3(0.0, 1.0, 0.0))) * mix(0.74, 1.0, t);
  col += alb * lampLight(p, vec3(0.0, 1.0, 0.0));
  vColor = col;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const GRASS_FRAG = /* glsl */ `
in vec3 vColor;
void main() { gl_FragColor = vec4(vColor, 1.0); }`;

const FLOWER_VERT = /* glsl */ `
${COMMON}
${SKYMAP}
${SKY_SAMPLE}
${SH_GLSL}
${TERRAIN_SAMPLING}
${LIGHTING}
${PLACE}
in vec4 iBlade;
out vec3 vLight; out vec3 vTint; out vec3 vUvl; out float vBack;
void main() {
  vec3 origin = modelMatrix[3].xyz;
  vec2 xz = origin.xz + iBlade.xy;
  vec4 gi = groundInfo(xz);
  vec3 rr = hash32(xz * 2.31);
  // Flowers gather in drifts; a few strays grow everywhere.
  float drift = smoothstep(0.5, 0.68, textureLod(uNoise, xz / 73.0 + 0.6, 0.0).b);
  float want = max(drift, 0.06);
  float dist = distance(vec3(xz.x, gi.x, xz.y), cameraPosition);
  float fade = 1.0 - smoothstep(uFadeDist * 0.75, uFadeDist, dist);
  if (gi.y < 0.5 || iBlade.z > want || fade < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // Colour families share whole drifts: lupin, poppy, daisy, bellflower.
  float fam = fract(textureLod(uNoise, xz / 131.0 + 0.2, 0.0).g * 3.7 + rr.z * 0.25);
  float layer = fam < 0.34 ? 5.0 : fam < 0.6 ? 7.0 : fam < 0.82 ? 6.0 : 8.0;
  float size = (layer == 5.0 ? 0.62 + 0.4 * rr.x : 0.38 + 0.3 * rr.x) * fade;
  float yaw = rr.y * 6.2831853 + position.z * 1.5708;      // second card at right angles
  vec2 dir = vec2(cos(yaw), sin(yaw));
  float t = position.y;
  vec2 bend = windBend(xz, 0.6) * t * t * 0.5;
  vec3 p = vec3(xz.x, gi.x - 0.03, xz.y) + vec3(dir.x * position.x * 0.5, t, dir.y * position.x * 0.5) * size + vec3(bend.x, 0.0, bend.y);

  vTint = vec3(0.9 + 0.2 * rr.z);
  vUvl = vec3(position.x * 0.5 + 0.5, t, layer);
  vec3 base = vec3(xz.x, gi.x + 0.2, xz.y);
  vec3 V = normalize(cameraPosition - p);
  float vis = coverShadow(base + uSunDir * 0.3);
  vLight = uSunColor * 0.3183 * vis * 0.75 + shIrradiance(vec3(0.0, 1.0, 0.0)) * mix(0.45, 1.0, t);
  vBack = pow(saturate(dot(-V, uSunDir)), 2.0) * vis;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FLOWER_FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uLeaves;
uniform vec3 uSunColor;
in vec3 vLight; in vec3 vTint; in vec3 vUvl; in float vBack;
void main() {
  vec4 t = texture(uLeaves, vUvl);
  if (t.a < 0.42) discard;
  vec3 alb = t.rgb * vTint;
  gl_FragColor = vec4(alb * (vLight + uSunColor * 0.3183 * vBack * 0.7), 1.0);
}`;

export class GroundCover {
  constructor(pipe, terrain, leafAtlas, wind, opts = {}) {
    this.pipe = pipe;
    this.radius = opts.radius ?? 72;
    this.n = Math.ceil((this.radius * 2) / CELL) + 1;
    const rnd = mulberry32(4242);
    const D = pipe.depthDefines;
    this.fade = { value: this.radius };
    const uniforms = {
      ...pipe.lit(), uNCore: terrain.surfaceUniforms.uNCore, uNoise: terrain.surfaceUniforms.uNoise, uPathTex: terrain.surfaceUniforms.uPathTex,
      uWind: { value: wind }, uFadeDist: this.fade,
      uPools: { value: POOLS.map((p) => new THREE.Vector4(p.x, p.z, p.r, p.level)) },
    };

    // One clump = three tapered blades of five vertices each.
    const pos = [], idx = [];
    for (let b = 0; b < 3; b++) {
      const o = b * 5;
      pos.push(-1, 0, b, 1, 0, b, -1, 0.58, b, 1, 0.58, b, 0, 1, b);
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    const perCell = Math.round(CELL * CELL * (opts.density ?? 15));
    const inst = new Float32Array(perCell * 4);
    for (let i = 0; i < perCell; i++) inst.set([rnd() * CELL, rnd() * CELL, rnd(), rnd()], i * 4);
    const instAttr = new THREE.InstancedBufferAttribute(inst, 4);
    const mkGeo = (count) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.setAttribute('iBlade', instAttr);
      g.instanceCount = count;
      return g;
    };
    this.grassGeo = [mkGeo(perCell), mkGeo(Math.round(perCell * 0.42)), mkGeo(Math.round(perCell * 0.17))];
    this.grassMat = new THREE.ShaderMaterial({ vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG, uniforms, defines: D, side: THREE.DoubleSide });

    // Flower bunch = two crossed cards.
    const fpos = [], fidx = [];
    for (let c = 0; c < 2; c++) {
      const o = c * 4;
      fpos.push(-1, 0, c, 1, 0, c, 1, 1, c, -1, 1, c);
      fidx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const fCount = Math.round(FCELL * FCELL * (opts.flowerDensity ?? 1.6));
    const finst = new Float32Array(fCount * 4);
    for (let i = 0; i < fCount; i++) finst.set([rnd() * FCELL, rnd() * FCELL, rnd(), rnd()], i * 4);
    const fg = new THREE.InstancedBufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
    fg.setIndex(fidx);
    fg.setAttribute('iBlade', new THREE.InstancedBufferAttribute(finst, 4));
    fg.instanceCount = fCount;
    this.flowerMat = new THREE.ShaderMaterial({
      vertexShader: FLOWER_VERT, fragmentShader: FLOWER_FRAG, defines: D, side: THREE.DoubleSide,
      uniforms: { ...uniforms, uLeaves: { value: leafAtlas } },
    });

    this.group = new THREE.Group();
    this.cells = [];
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const mesh = new THREE.Mesh(this.grassGeo[0], this.grassMat);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.cells.push({ i, j, mesh, size: CELL, n: this.n, grass: true, ci: NaN, cj: NaN, y0: 0, y1: 0 });
    }
    const fn = Math.ceil((this.radius * 2) / FCELL) + 1;
    for (let j = 0; j < fn; j++) for (let i = 0; i < fn; i++) {
      const mesh = new THREE.Mesh(fg, this.flowerMat);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.cells.push({ i, j, mesh, size: FCELL, n: fn, grass: false, ci: NaN, cj: NaN, y0: 0, y1: 0 });
    }
    this.terrain = terrain;
  }

  update(camera) {
    const cam = _v.setFromMatrixPosition(camera.matrixWorld), k = this.scale ?? 1;
    const reach = Math.max(this.fade.value, this.radius * k);
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm, camera.coordinateSystem, camera.reversedDepth);
    const half = this.terrain.regionSize / 2, pyr = this.terrain.pyr;
    for (const c of this.cells) {
      // Each mesh always serves the cells congruent to its index, so nothing ever reshuffles.
      const S = c.size, n = c.n, bi = Math.floor(cam.x / S) - (n >> 1), bj = Math.floor(cam.z / S) - (n >> 1);
      const ci = bi + ((((c.i - bi) % n) + n) % n), cj = bj + ((((c.j - bj) % n) + n) % n);
      const x = ci * S, z = cj * S, cx = x + S / 2, cz = z + S / 2;
      if (c.ci !== ci || c.cj !== cj) {
        c.ci = ci; c.cj = cj;
        const P = pyr[c.grass ? 0 : 1], pi = ci + half / S, pj = cj + half / S;
        if (P && pi >= 0 && pi < P.n && pj >= 0 && pj < P.n) {
          const o = pj * P.n + pi;
          c.y0 = P.mn[o]; c.y1 = P.mx[o];
        } else {
          const y = this.terrain.heightAt(cx, cz);
          c.y0 = y - S; c.y1 = y + S;
        }
        c.mesh.position.set(x, (c.y0 + c.y1) * 0.5, z);
        c.mesh.updateMatrix();
        c.mesh.updateMatrixWorld(true);
      }
      if (c.y1 <= 0.6) { c.mesh.visible = false; continue; }
      const dx = Math.max(x - 1.5 - cam.x, 0, cam.x - (x + S + 1.5));
      const dy = Math.max(c.y0 - 0.5 - cam.y, 0, cam.y - (c.y1 + 1.5));
      const dz = Math.max(z - 1.5 - cam.z, 0, cam.z - (z + S + 1.5));
      if (dx * dx + dy * dy + dz * dz > (reach + 1.5) * (reach + 1.5)) { c.mesh.visible = false; continue; }
      _box.min.set(x - 1.5, c.y0 - 0.5, z - 1.5);
      _box.max.set(x + S + 1.5, c.y1 + 1.5, z + S + 1.5);
      if (!_frustum.intersectsBox(_box)) { c.mesh.visible = false; continue; }
      c.mesh.visible = true;
      if (c.grass) {
        const dLod = Math.hypot(cx - cam.x, cz - cam.z, dy);
        c.mesh.geometry = this.grassGeo[dLod < 30 * k ? 0 : dLod < 52 * k ? 1 : 2];
      }
    }
  }
}
const _v = new THREE.Vector3(), _pm = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _box = new THREE.Box3();
