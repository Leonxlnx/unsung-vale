// Terrain: two height maps (1 m core, 8 m region) drawn with a CDLOD quadtree of instanced
// grid patches that morph between levels, so there are no cracks and no popping.
// Normal, occlusion and sun-shadow maps are derived on the GPU at load time, and every
// surface texture is baked by the TextureForge.
import * as THREE from 'three';
import { FullscreenPass } from '../engine/fullscreen.js';
import { COMMON, SKYMAP } from '../engine/glsl.js';
import { SH_GLSL, SKY_SAMPLE } from '../engine/sky.js';
import { LIGHTING } from '../engine/lighting.js';
import { TextureForge, FORGE_LIB } from '../engine/forge.js';
import { TERRAIN_MATERIALS } from './terrainMaterials.js';
import { MEADOW_GLSL } from './meadow.js';
import { WORLD } from './layout.js';

async function loadHeights(url, meta) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  const q = new Uint16Array(buf);
  const out = new Float32Array(q.length);
  const k = (meta.max - meta.min) / 65535;
  for (let i = 0; i < q.length; i++) out[i] = meta.min + q[i] * k;
  return out;
}

function heightTexture(data, res) {
  const t = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.FloatType);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

const NORMAL_BAKE = /* glsl */ `
uniform sampler2D uH;
uniform float uTexel;   // metres per texel
uniform float uRes;
void main() {
  float e = 1.0 / uRes;
  float hl = textureLod(uH, vUv - vec2(e, 0.0), 0.0).r, hr = textureLod(uH, vUv + vec2(e, 0.0), 0.0).r;
  float hd = textureLod(uH, vUv - vec2(0.0, e), 0.0).r, hu = textureLod(uH, vUv + vec2(0.0, e), 0.0).r;
  float hc = textureLod(uH, vUv, 0.0).r;
  vec3 n = normalize(vec3(hl - hr, 2.0 * uTexel, hd - hu));
  // Curvature: positive in creases, negative on ridges.
  float curv = (hl + hr + hd + hu - 4.0 * hc) / uTexel;
  // Cliff mask baked here so that its mips average the mask, not the normals.
  float cliff = smoothstep(0.26, 0.5, 1.0 - n.y);
  outColor = vec4(n.xz * 0.5 + 0.5, clamp(curv * 0.25 + 0.5, 0.0, 1.0), cliff);
}`;

// Horizon-based sky visibility over the height field.
const AO_BAKE = /* glsl */ `
uniform sampler2D uH;
uniform float uSize;
uniform float uRadius;
void main() {
  float h0 = textureLod(uH, vUv, 0.0).r;
  float vis = 0.0;
  for (int d = 0; d < 8; d++) {
    float a = (float(d) + 0.5) * 0.7853982;
    vec2 dir = vec2(cos(a), sin(a));
    float maxTan = 0.0;
    for (int i = 1; i <= 10; i++) {
      float t = uRadius * float(i * i) / 100.0;
      float h = textureLod(uH, vUv + dir * t / uSize, 0.0).r;
      maxTan = max(maxTan, (h - h0) / t);
    }
    vis += 1.0 - maxTan / sqrt(1.0 + maxTan * maxTan);
  }
  outColor = vec4(vis / 8.0);
}`;

// For a fixed sun, stores how far above the ground the shadow boundary sits (r) and the
// distance to whatever casts it (g). Anything at height y is lit when y > ground + r, so the
// same map shadows terrain, buildings, trees and fog samples at any altitude.
const SHADOW_BAKE = /* glsl */ `
uniform sampler2D uH;        // the map being baked
uniform sampler2D uHFar;     // region map, used once the ray leaves this map
uniform float uSize;
uniform float uFarSize;
uniform float uTexel;
uniform vec3 uSunDir;
uniform int uSteps;
float heightAt(vec2 xz) {
  vec2 uv = xz / uSize + 0.5;
  if (uv.x > 0.001 && uv.x < 0.999 && uv.y > 0.001 && uv.y < 0.999) return textureLod(uH, uv, 0.0).r;
  return textureLod(uHFar, xz / uFarSize + 0.5, 0.0).r;
}
void main() {
  vec2 xz = (vUv - 0.5) * uSize;
  float h0 = textureLod(uH, vUv, 0.0).r;
  vec2 dir = normalize(uSunDir.xz);
  float tanEl = uSunDir.y / length(uSunDir.xz);
  float best = 0.0, bestT = 0.0, t = uTexel;
  for (int i = 0; i < uSteps; i++) {
    float h = heightAt(xz + dir * t) - t * tanEl - h0;
    if (h > best) { best = h; bestT = t; }
    t += max(uTexel, t * 0.035);
    if (t > 14000.0) break;
  }
  outColor = vec4(best, bestT, 0.0, 1.0);
}`;

const NOISE_BAKE = /* glsl */ `
${FORGE_LIB}
void main() {
  outColor = vec4(pfbm(vUv, vec2(4.0), 6, 1.0), pfbm(vUv, vec2(4.0), 6, 7.0), pfbm(vUv, vec2(6.0), 5, 13.0), pfbm(vUv, vec2(3.0), 6, 23.0));
}`;

// Rasterises the walking routes into a mask over the core so the ground can show a worn path.
const PATH_BAKE = /* glsl */ `
uniform vec4 uSeg[96];
uniform float uRad[96];      // 0: a worn path; above 0: paved ground cleared to this radius
uniform int uCount;
uniform float uSize;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  float d = 1e6, clear = 0.0, cut = 0.0;
  for (int i = 0; i < 96; i++) {
    if (i >= uCount) break;
    vec2 a = uSeg[i].xy, b = uSeg[i].zw, ab = b - a;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    float ds = length(p - a - ab * t), r = uRad[i];
    // The cut stays well inside the paving so a coarse texel can never open a gap beside it.
    if (r > 0.0) { clear = max(clear, 1.0 - smoothstep(r - 0.7, r, ds)); cut = max(cut, 1.0 - smoothstep(r - 2.4, r - 1.4, ds)); } else d = min(d, ds);
  }
  // Ragged edges: the width wanders a little along the way.
  float w = 1.5 + 1.3 * vn(p * 0.21) + 0.6 * vn(p * 0.9);
  outColor = vec4(max(1.0 - smoothstep(w, w + 2.6, d), clear), cut, 0.0, 1.0);
}`;

export const TERRAIN_SAMPLING = /* glsl */ `
uniform sampler2D uHCore;
uniform sampler2D uHRegion;
uniform sampler2D uSCore;
uniform sampler2D uSRegion;
const float CORE_SIZE = ${WORLD.coreSize.toFixed(1)};
const float REGION_SIZE = ${WORLD.regionSize.toFixed(1)};
float coreWeight(vec2 xz) {
  vec2 e = abs(xz) / (CORE_SIZE * 0.5);
  return 1.0 - smoothstep(0.9, 0.985, max(e.x, e.y));
}
float terrainHeight(vec2 xz) {
  float h = textureLod(uHRegion, xz / REGION_SIZE + 0.5, 0.0).r;
  float w = coreWeight(xz);
  if (w > 0.0) h = mix(h, textureLod(uHCore, xz / CORE_SIZE + 0.5, 0.0).r, w);
  return h;
}
// Sun visibility from the baked terrain shadow maps for a point at any height.
float terrainSunVis(vec3 p) {
  float w = coreWeight(p.xz);
  vec2 s = textureLod(uSRegion, p.xz / REGION_SIZE + 0.5, 0.0).rg;
  float g = textureLod(uHRegion, p.xz / REGION_SIZE + 0.5, 0.0).r;
  if (w > 0.0) {
    s = mix(s, textureLod(uSCore, p.xz / CORE_SIZE + 0.5, 0.0).rg, w);
    g = mix(g, textureLod(uHCore, p.xz / CORE_SIZE + 0.5, 0.0).r, w);
  }
  float pen = 0.35 + s.g * 0.012;        // penumbra widens with distance to the occluder
  return smoothstep(-pen, pen, p.y - (g + s.r));
}
`;

const TERRAIN_VERT = /* glsl */ `
${TERRAIN_SAMPLING}
in vec4 iNode;
uniform vec3 uLodCam;
uniform float uLodBase;
out vec3 vWorld;
void main() {
  float cell = iNode.z / 8.0;
  vec2 g = position.xy;
  vec2 xz = iNode.xy + g * cell;
  float h = terrainHeight(xz);
  float rEnd = uLodBase * exp2(iNode.w);
  float k = clamp((distance(vec3(xz.x, h, xz.y), uLodCam) - rEnd * 0.82) / (rEnd * 0.16), 0.0, 1.0);
  xz -= fract(g * 0.5) * 2.0 * cell * k;
  // Point-sampled heights keep cliff edges crisp at every level of detail.
  h = terrainHeight(xz);
  vWorld = vec3(xz.x, h, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const LAYER_DEFINES = TERRAIN_MATERIALS.map((m, i) => `#define L_${m.name.toUpperCase()} ${i.toFixed(1)}`).join('\n');

const TERRAIN_FRAG = /* glsl */ `
${COMMON}
${SKYMAP}
${SKY_SAMPLE}
${SH_GLSL}
${TERRAIN_SAMPLING}
${LIGHTING}
uniform sampler2D uNCore;
uniform sampler2D uNRegion;
uniform sampler2DArray uAO;      // layer 0: core, layer 1: region (one sampler keeps us inside the unit limit)
uniform sampler2DArray uTA;
uniform sampler2DArray uTB;
${LAYER_DEFINES}
uniform sampler2D uNoise;
uniform sampler2D uPathTex;
uniform float uFrame;
in vec3 vWorld;
${MEADOW_GLSL}

void layerAt(float layer, vec2 p, vec2 dpx, vec2 dpy, float s, out vec4 A, out vec4 B) {
  A = textureGrad(uTA, vec3(p / s, layer), dpx / s, dpy / s);
  B = textureGrad(uTB, vec3(p / s, layer), dpx / s, dpy / s);
}
// Cliff rock. The far layer carries the pillars, joints and blocks at every range; the close
// layer adds fracture detail on top, and past a kilometre a coarser copy keeps the faces
// alive. p is the position on the projection plane in metres, sunP the sun direction in that
// plane and sunN its part along the outward normal, used to let the relief shadow itself.
const float ROCK_TILE = 130.0;
const float ROCK_DEPTH = 5.6;
void rockSample(vec2 p, float dist, vec2 sunP, float sunN, out vec4 A, out vec4 B, out vec2 nrm, out float shade) {
  vec2 dpx = dFdx(p), dpy = dFdy(p);
  float near = 1.0 - smoothstep(60.0, 220.0, dist), far = smoothstep(700.0, 1600.0, dist);
  vec4 a, b;
  layerAt(L_ROCKFAR, p, dpx, dpy, ROCK_TILE, A, B);
  float h0 = A.a;
  nrm = B.rg * 2.0 - 1.0;
  if (far > 0.0) {
    layerAt(L_ROCKFAR, p + 211.0, dpx, dpy, 620.0, a, b);
    A = mix(A, a, far); B.ba = mix(B.ba, b.ba, far); nrm = mix(nrm, b.rg * 2.0 - 1.0, far);
  }
  if (near > 0.0) {
    layerAt(L_ROCK, p, dpx, dpy, 9.0, a, b);
    A.rgb *= mix(vec3(1.0), a.rgb * 2.0, near);
    A.a = mix(A.a, A.a * 0.8 + a.a * 0.2, near);
    B.b = mix(B.b, b.b, near * 0.5); B.a *= mix(1.0, b.a, near);
    nrm += (b.rg * 2.0 - 1.0) * near * 0.85;
  }
  shade = 1.0;
  if (sunN > 0.0 && far < 1.0) {
    float lp = max(length(sunP), 1e-3);
    vec2 dir = sunP / lp;
    float rise = sunN / lp;                                   // climb per metre along the face
    float reach = min(ROCK_DEPTH * (1.02 - h0) / max(rise, 0.04), 22.0);
    float lod = max(0.5 * log2(max(dot(dpx, dpx), dot(dpy, dpy))) + log2(1024.0 / ROCK_TILE), 0.0);
    float jit = fract(ign(gl_FragCoord.xy) + uFrame * 0.618);
    float occ = 0.0;
    for (int i = 0; i < 6; i++) {
      float s = reach * (float(i) + jit) / 6.0;
      float hi = textureLod(uTA, vec3((p + dir * s) / ROCK_TILE, L_ROCKFAR), lod).a;
      occ = max(occ, ((hi - h0) * ROCK_DEPTH - s * rise) / (0.2 + 0.1 * s));
    }
    shade = 1.0 - saturate(occ) * (1.0 - far);
  }
}
void main() {
  vec2 xz = vWorld.xz;
  float dist = distance(vWorld, cameraPosition);
  vec3 V = (cameraPosition - vWorld) / dist;
  float cw = coreWeight(xz);
  // Under paved courts the ground is cut away, so no bump of turf shows through the stone.
  if (cw > 0.0 && textureLod(uPathTex, xz / CORE_SIZE + 0.5, 0.0).g > 0.5) discard;
  vec4 nm = texture(uNRegion, xz / REGION_SIZE + 0.5);
  float aoM = texture(uAO, vec3(xz / REGION_SIZE + 0.5, 1.0)).r;
  if (cw > 0.0) {
    nm = mix(nm, texture(uNCore, xz / CORE_SIZE + 0.5), cw);
    aoM *= mix(1.0, texture(uAO, vec3(xz / CORE_SIZE + 0.5, 0.0)).r, cw);
  }
  vec2 nd = nm.rg * 2.0 - 1.0;
  vec3 N = normalize(vec3(nd.x, sqrt(max(1.0 - dot(nd, nd), 0.0)), nd.y));
  // The baked normal has one texel per metre of ground, which smears a rim down the steep
  // face below it. Where the real face is much steeper than the map claims, trust the face.
  vec3 Ng = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (Ng.y < 0.0) Ng = -Ng;
  float steeper = smoothstep(0.1, 0.34, N.y - Ng.y);
  N = normalize(mix(N, Ng, steeper));
  nm.a = mix(nm.a, 1.0, steeper * smoothstep(0.26, 0.5, 1.0 - Ng.y));
  float curv = nm.b * 2.0 - 1.0;
  float h = vWorld.y;

  vec4 n1 = texture(uNoise, xz / 410.0);
  vec4 n2 = texture(uNoise, xz / 57.0 + 0.31);
  // Outside the core the height map has one texel every eight metres, and its slopes come
  // out smooth as clay. Break them into ribs and gullies with a few taps of noise, most on
  // steep ground, so the far ranges catch the light like weathered rock.
  float farK = (1.0 - cw) * smoothstep(500.0, 1400.0, dist);
  if (farK > 0.0) {
    float lodF = clamp(log2(dist / 600.0), 0.0, 4.0), e = 14.0;
    #define FAR_H(p) (textureLod(uNoise, (p) / 700.0, 0.0).r + 0.4 * textureLod(uNoise, (p) / 190.0 + 0.3, lodF).g)
    float f0 = FAR_H(xz), fx = FAR_H(xz + vec2(e, 0.0)), fz = FAR_H(xz + vec2(0.0, e));
    vec2 fg = vec2(fx - f0, fz - f0) * (150.0 / e);
    N = normalize(N + vec3(-fg.x, 0.0, -fg.y) * farK * (0.35 + 0.65 * smoothstep(0.02, 0.3, 1.0 - N.y)));
  }

  // --- layer weights ---
  float cliff = smoothstep(0.3, 0.7, nm.a + (n2.r - 0.5) * 0.35);
  float shore = (1.0 - smoothstep(0.5, 2.6, h + n2.g * 1.6)) * (1.0 - cliff);
  float snow = smoothstep(1000.0, 1450.0, h + n1.r * 520.0) * (1.0 - 0.75 * cliff);
  float ledge = smoothstep(0.5, 0.85, N.y + (n2.b - 0.5) * 0.3);
  float moss = cliff * ledge * smoothstep(0.35, 0.6, n1.g + n2.a * 0.3);
  float rock = cliff * (1.0 - moss);
  float flat_ = (1.0 - cliff) * (1.0 - shore);
  float soil = flat_ * saturate(smoothstep(0.1, 0.26, 1.0 - N.y) + smoothstep(0.25, 0.7, curv) * 0.7 + smoothstep(0.66, 0.8, n2.r) * 0.5);
  // Worn routes between the sites: packed earth and gravel instead of turf.
  float path = cw > 0.0 ? texture(uPathTex, xz / CORE_SIZE + 0.5).r * cw * (1.0 - cliff) : 0.0;
  soil = max(soil, path * flat_ * 0.75);
  float gravel = path * flat_ * 0.6 * smoothstep(0.35, 0.7, n2.g);
  soil -= min(soil, gravel);
  float grass = flat_ - soil - gravel;
  float lowland = 1.0 - smoothstep(26.0, 60.0, h);             // shaded forest floor in the lowlands
  float litter = grass * smoothstep(0.5, 0.7, n1.b) * lowland * 0.8;
  grass -= litter;

  vec2 dpx = dFdx(xz), dpy = dFdy(xz);
  vec4 A = vec4(0.0), B = vec4(0.0), a, b;
  float ws = 0.0, w;
  vec3 Nd = vec3(0.0);
#define TOP(layer, weight, s0) if (weight > 0.004) { layerAt(layer, xz, dpx, dpy, s0, a, b); w = weight * (0.3 + a.a); A += a * w; B += b * w; ws += w; vec2 t = b.rg * 2.0 - 1.0; Nd += w * vec3(t.x, 0.0, t.y); }
  // Grass hands over to the far meadow layer so the ground never goes flat with distance.
  float gFar = smoothstep(18.0, 70.0, dist);
  TOP(L_GRASS, grass * (1.0 - gFar), 2.6)
  TOP(L_MEADOWFAR, grass * gFar, 46.0)
  TOP(L_SOIL, soil, 3.2)
  TOP(L_PEBBLE, shore + gravel, 2.2)
  TOP(L_MOSS, moss, 3.4)
  TOP(L_LITTER, litter, 2.8)
  TOP(L_SNOW, snow * (1.0 - cliff), 6.0)
  float relief = 1.0;
  if (rock > 0.004) {
    // Triplanar on the two side planes so joints stay upright on every face.
    vec2 bw = pow(abs(N.xz) + 1e-4, vec2(6.0));
    bw /= bw.x + bw.y;
    vec3 pos = vWorld + vec3(n1.a * 9.0, 0.0, n1.r * 9.0);    // keep the tiling from lining up
    vec2 t; float sh, rs = 0.0, rw = 0.0;
    if (bw.x > 0.03) {
      rockSample(pos.zy, dist, uSunDir.zy, uSunDir.x * sign(N.x), a, b, t, sh);
      w = rock * bw.x * (0.3 + a.a); A += a * w; B += b * w; ws += w;
      Nd += w * 1.5 * vec3(0.0, t.y, t.x); rs += sh * w; rw += w;
    }
    if (bw.y > 0.03) {
      rockSample(pos.xy, dist, uSunDir.xy, uSunDir.z * sign(N.z), a, b, t, sh);
      w = rock * bw.y * (0.3 + a.a); A += a * w; B += b * w; ws += w;
      Nd += w * 1.5 * vec3(t.x, t.y, 0.0); rs += sh * w; rw += w;
    }
    relief = mix(1.0, rs / max(rw, 1e-4), saturate(rw / max(ws, 1e-4)));
  }
  A /= max(ws, 1e-4); B /= max(ws, 1e-4); Nd /= max(ws, 1e-4);
  vec3 Ns = normalize(N + Nd * 0.9);

  vec3 alb = A.rgb;
  // Large-scale colour drift so no two meadows or cliff faces look the same.
  alb *= mix(vec3(0.82, 0.9, 0.8), vec3(1.16, 1.08, 0.94), n1.r) * (0.86 + 0.28 * n2.a);
  // Under the blades the ground wears the meadow's own colours, a little darker, so what
  // shows between them reads as depth in the grass. Clover patches are darker and bluer.
  vec4 pn = texture(uNoise, xz / 13.0 + 0.7);
  float fam = meadowFamily(n1, n2, pn.r);
  float clover = meadowClover(pn.g);
  vec3 meadow = meadowTip(fam, vec2(0.5)) * mix(vec3(0.82, 0.9, 0.8), vec3(1.16, 1.08, 0.94), n1.r);
  meadow = mix(meadow, meadow * vec3(0.62, 0.92, 0.78), clover) * meadowShade(pn.b, n2.g);
  alb = mix(alb, meadow * (0.34 + 3.4 * dot(A.rgb, vec3(0.3, 0.6, 0.1))), grass * 0.9);
  // Away from the valley the green is alpine: paler and browner with height, with dark woods
  // on the middle slopes.
  float outer = 1.0 - cw, lumA = dot(A.rgb, vec3(0.3, 0.6, 0.1));
  alb = mix(alb, vec3(0.2, 0.18, 0.095) * (0.6 + 2.0 * lumA), outer * smoothstep(250.0, 900.0, h) * grass * 0.6);
  float woods = outer * grass * smoothstep(0.5, 0.62, n2.b + (n1.g - 0.5) * 0.4) * smoothstep(60.0, 250.0, h) * (1.0 - smoothstep(800.0, 1200.0, h));
  alb = mix(alb, vec3(0.028, 0.05, 0.024) * (0.7 + 1.5 * lumA), woods * 0.8);
  // The worn routes are pale, sandy earth: a warm line through the green that leads the eye.
  alb = mix(alb, vec3(0.44, 0.34, 0.215) * (0.55 + 1.9 * dot(A.rgb, vec3(0.3, 0.6, 0.1))), path * flat_ * 0.62);
  // Petals blown onto the bare earth of the paths.
  if (dist < 30.0 && path > 0.05) {
    vec2 pc = xz * 5.5, pid = floor(pc), pf = fract(pc) - 0.5;
    vec3 ph = hash32(pid);
    float pdrift = smoothstep(0.5, 0.72, textureLod(uNoise, xz / 37.0, 0.0).b) * 0.6 + 0.04;
    float pa = ph.z * 6.2832;
    vec2 pq = mat2(cos(pa), -sin(pa), sin(pa), cos(pa)) * (pf - (ph.xy - 0.5) * 0.6);
    pq.x *= 1.75;
    float petal = (1.0 - smoothstep(0.1, 0.13, length(pq))) * step(hash12(pid + 7.3), pdrift) * (1.0 - smoothstep(20.0, 30.0, dist)) * path;
    alb = mix(alb, mix(vec3(0.86, 0.5, 0.58), vec3(0.93, 0.8, 0.82), ph.x), petal * 0.9);
  }
  // Past the reach of the drawn blades and flowers the ground has to be the whole meadow:
  // the drifts of lupin, poppy, daisy and buttercup show as a broken wash of their colour.
  float farMeadow = grass * gFar;
  float drift = smoothstep(0.5, 0.68, texture(uNoise, xz / 73.0 + 0.6).b);
  float famF = fract(texture(uNoise, xz / 131.0 + 0.2).g * 3.7);
  vec3 fcol = famF < 0.34 ? vec3(0.4, 0.29, 0.72) : famF < 0.6 ? vec3(0.78, 0.2, 0.2) : famF < 0.82 ? vec3(0.86, 0.86, 0.8) : vec3(0.92, 0.68, 0.14);
  float speck = smoothstep(0.42, 0.7, texture(uNoise, xz / 5.3 + 0.13).r);
  alb = mix(alb, fcol * 0.55, drift * speck * 0.34 * farMeadow);
  // Rain streaks and damp at the foot of the cliffs.
  alb *= 1.0 - rock * 0.3 * smoothstep(0.5, 0.75, texture(uNoise, vec2(dot(xz, vec2(0.021, 0.017)), h * 0.0016)).g);
  float wet = 1.0 - smoothstep(-0.1, 0.9, h);
  alb *= mix(1.0, 0.55, wet);
  float rough = mix(B.b, 0.28, wet);
  alb = mix(alb, vec3(0.9, 0.93, 0.98), snow * cliff * 0.5);

  float ao = B.a * (0.25 + 0.75 * aoM) * (1.0 - 0.3 * saturate(curv * 1.5));
  // On a steep face one shadow-map texel spans many metres of height, so a shadow lying on
  // the ledge above would smear down the wall. Look the shadow up a texel out from the face.
  float texel = mix(REGION_SIZE / ${WORLD.regionRes.toFixed(1)}, CORE_SIZE / ${WORLD.coreRes.toFixed(1)}, cw);
  vec3 out_ = vec3(N.x, 0.0, N.z) * (1.5 * texel * smoothstep(0.3, 0.7, 1.0 - N.y) / max(length(N.xz), 1e-3));
  float vis = sunVisibility(vWorld + N * 0.35 + out_ + uSunDir * 0.25) * relief;
  vec3 col = shadeSurface(alb, rough, 0.0, Ns, V, vis, ao, 0.0);
  // Standing grass catches a low sun on its blades and glows when the sun is behind it;
  // a bare ground plane would do neither. Add what the blades would add where they are no
  // longer drawn, so near and far meadow carry the same light.
  if (farMeadow > 0.0) {
    float back = pow(saturate(dot(-V, uSunDir)), 2.0);
    col += alb * uSunColor * (0.3183 * vis * (0.16 + 0.6 * back) * farMeadow * ao);
  }
  if (cw > 0.0) col += alb * lampLight(vWorld, Ns) * ao;
  gl_FragColor = vec4(col, 1.0);
}`;

export class Terrain {
  static async load(pipe, onProgress = () => {}) {
    const meta = await (await fetch('/world/world.json')).json();
    onProgress('heights', 0.1);
    const [core, region] = await Promise.all([
      loadHeights('/world/core_h.bin', meta.core),
      loadHeights('/world/region_h.bin', meta.region),
    ]);
    onProgress('maps', 0.5);
    return new Terrain(pipe, core, region, meta);
  }

  constructor(pipe, core, region, meta) {
    this.pipe = pipe;
    this.core = core; this.region = region; this.meta = meta;
    this.coreRes = meta.core.res; this.regionRes = meta.region.res;
    this.coreSize = meta.core.size; this.regionSize = meta.region.size;
    const r = pipe.renderer;

    this.texHCore = heightTexture(core, this.coreRes);
    this.texHRegion = heightTexture(region, this.regionRes);

    const mapTarget = (res, type, format) => {
      const bytes = type === THREE.UnsignedByteType;
      const t = new THREE.WebGLRenderTarget(res, res, { depthBuffer: false, type, format, generateMipmaps: bytes, minFilter: bytes ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
      t.texture.anisotropy = bytes ? 8 : 1;
      return t;
    };
    this.nCore = mapTarget(this.coreRes, THREE.UnsignedByteType, THREE.RGBAFormat);
    this.nRegion = mapTarget(this.regionRes, THREE.UnsignedByteType, THREE.RGBAFormat);
    // Both occlusion maps share one array texture (the core and region maps are the same size).
    this.ao = new THREE.WebGLArrayRenderTarget(this.coreRes, this.coreRes, 2, { depthBuffer: false });
    Object.assign(this.ao.texture, { format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 });
    this.sCore = mapTarget(this.coreRes, THREE.HalfFloatType, THREE.RGFormat);
    this.sRegion = mapTarget(this.regionRes, THREE.HalfFloatType, THREE.RGFormat);

    const nb = new FullscreenPass({ fragment: NORMAL_BAKE, uniforms: { uH: { value: this.texHCore }, uTexel: { value: this.coreSize / this.coreRes }, uRes: { value: this.coreRes } } });
    nb.render(r, this.nCore);
    nb.uniforms.uH.value = this.texHRegion; nb.uniforms.uTexel.value = this.regionSize / this.regionRes; nb.uniforms.uRes.value = this.regionRes;
    nb.render(r, this.nRegion);
    nb.dispose();

    this.noise = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.noise.texture.wrapS = this.noise.texture.wrapT = THREE.RepeatWrapping;
    const nz = new FullscreenPass({ fragment: NOISE_BAKE });
    nz.render(r, this.noise);
    nz.dispose();

    this.layers = new TextureForge(r).bake(TERRAIN_MATERIALS, 1024);

    this.shadowBake = new FullscreenPass({
      fragment: SHADOW_BAKE,
      uniforms: {
        uH: { value: null }, uHFar: { value: this.texHRegion }, uSize: { value: 1 }, uFarSize: { value: this.regionSize },
        uTexel: { value: 1 }, uSunDir: { value: pipe.sky.sunDir }, uSteps: { value: 200 },
      },
    });
    this.aoBake = new FullscreenPass({ fragment: AO_BAKE, uniforms: { uH: { value: null }, uSize: { value: 1 }, uRadius: { value: 1 } } });
    this._queue = [];
    this.queueBakes();

    this.uniforms = {
      uHCore: { value: this.texHCore }, uHRegion: { value: this.texHRegion },
      uSCore: { value: this.sCore.texture }, uSRegion: { value: this.sRegion.texture },
    };
    this.surfaceUniforms = {
      uNCore: { value: this.nCore.texture }, uNRegion: { value: this.nRegion.texture },
      uAO: { value: this.ao.texture },
      uTA: { value: this.layers.a }, uTB: { value: this.layers.b }, uNoise: { value: this.noise.texture },
      uPathTex: { value: null },
    };
    this.pathMask = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.surfaceUniforms.uPathTex.value = this.pathMask.texture;

    pipe.terrainUniforms = this.uniforms;
    this._buildPyramid();
    this._buildMesh();
  }

  // paths: arrays of [x, z] points; clearings: [ax, az, bx, bz, radius] capsules of paved
  // ground where nothing should grow. Bakes both into the path mask (cheap; safe to repeat).
  bakePaths(paths, clearings = []) {
    const segs = [], rad = [];
    for (const c of clearings) { segs.push(new THREE.Vector4(c[0], c[1], c[2], c[3])); rad.push(c[4]); }
    for (const p of paths) for (let i = 0; i < p.length - 1 && segs.length < 96; i++) segs.push(new THREE.Vector4(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]));
    const count = segs.length;
    while (segs.length < 96) segs.push(new THREE.Vector4());
    while (rad.length < 96) rad.push(0);
    const pass = new FullscreenPass({ fragment: PATH_BAKE, uniforms: { uSeg: { value: segs }, uRad: { value: rad }, uCount: { value: count }, uSize: { value: this.coreSize } } });
    pass.render(this.pipe.renderer, this.pathMask);
    pass.dispose();
    this.pipe.renderer.setRenderTarget(null);
  }

  // Queues the occlusion and sun-shadow bakes as small tiles; bakeStep() works through them.
  queueBakes() {
    this._queue.length = 0;
    const T = 256;
    const tiles = (res, fn) => { for (let y = 0; y < res; y += T) for (let x = 0; x < res; x += T) this._queue.push(() => fn(x, y, T)); };
    const r = this.pipe.renderer;
    const ao = (layer, tex, size, radius) => (x, y, t) => {
      const u = this.aoBake.uniforms; u.uH.value = tex; u.uSize.value = size; u.uRadius.value = radius;
      this.aoBake.renderRegion(r, this.ao, x, y, t, t, layer);
    };
    const sh = (target, tex, size, res, steps) => (x, y, t) => {
      const u = this.shadowBake.uniforms; u.uH.value = tex; u.uSize.value = size; u.uTexel.value = size / res; u.uSteps.value = steps;
      this.shadowBake.renderRegion(r, target, x, y, t, t);
    };
    tiles(this.regionRes, ao(1, this.texHRegion, this.regionSize, 640));
    tiles(this.coreRes, ao(0, this.texHCore, this.coreSize, 48));
    tiles(this.regionRes, sh(this.sRegion, this.texHRegion, this.regionSize, this.regionRes, 150));
    tiles(this.coreRes, sh(this.sCore, this.texHCore, this.coreSize, this.coreRes, 230));
    this._queueTotal = this._queue.length;
  }

  // Runs a few bake tiles. Returns the fraction still to do (0 when finished).
  bakeStep(maxTiles = 2) {
    for (let i = 0; i < maxTiles && this._queue.length; i++) this._queue.shift()();
    return this._queue.length / this._queueTotal;
  }

  heightAt(x, z) {
    const sample = (data, res, size) => {
      const fx = (x / size + 0.5) * res - 0.5, fz = (z / size + 0.5) * res - 0.5;
      const ix = Math.max(0, Math.min(res - 2, Math.floor(fx))), iz = Math.max(0, Math.min(res - 2, Math.floor(fz)));
      const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
      const o = iz * res + ix;
      return (data[o] * (1 - tx) + data[o + 1] * tx) * (1 - tz) + (data[o + res] * (1 - tx) + data[o + res + 1] * tx) * tz;
    };
    const e = Math.max(Math.abs(x), Math.abs(z)) / (this.coreSize * 0.5);
    const hr = e < 0.9 ? 0 : sample(this.region, this.regionRes, this.regionSize);
    if (e >= 0.985) return hr;
    const hc = sample(this.core, this.coreRes, this.coreSize);
    if (e <= 0.9) return hc;
    const t = (e - 0.9) / 0.085, w = 1 - t * t * (3 - 2 * t);
    return hr + (hc - hr) * w;
  }

  _buildPyramid() {
    // Min/max height pyramid; level 0 nodes are 16 m. Bounds cover the full bilinear footprint
    // of each patch (including shared edges) and use the 1 m core height map inside the valley.
    const rRes = this.regionRes, rData = this.region, cRes = this.coreRes, cData = this.core;
    const half = this.regionSize / 2, cHalf = this.coreSize / 2, cStep = this.coreSize / cRes;
    let n = rRes / 2;
    const leaf = this.regionSize / n;
    const rMin = new Float32Array(rRes * n), rMax = new Float32Array(rRes * n);
    for (let rj = 0; rj < rRes; rj++) {
      const row = rj * rRes, out = rj * n;
      for (let i = 0; i < n; i++) {
        const a = rData[row + Math.max(0, 2 * i - 1)], b = rData[row + 2 * i];
        const c = rData[row + 2 * i + 1], d = rData[row + Math.min(rRes - 1, 2 * i + 2)];
        rMin[out + i] = Math.min(a, b, c, d);
        rMax[out + i] = Math.max(a, b, c, d);
      }
    }
    let mn = new Float32Array(n * n), mx = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      const r0 = Math.max(0, 2 * j - 1) * n, r1 = (2 * j) * n, r2 = (2 * j + 1) * n, r3 = Math.min(rRes - 1, 2 * j + 2) * n;
      const out = j * n;
      for (let i = 0; i < n; i++) {
        mn[out + i] = Math.min(rMin[r0 + i], rMin[r1 + i], rMin[r2 + i], rMin[r3 + i]);
        mx[out + i] = Math.max(rMax[r0 + i], rMax[r1 + i], rMax[r2 + i], rMax[r3 + i]);
      }
    }
    const i0 = Math.max(0, Math.floor((half - cHalf) / leaf)), i1 = Math.min(n - 1, Math.ceil((half + cHalf) / leaf) - 1);
    for (let j = i0; j <= i1; j++) {
      const z0 = -half + j * leaf, z1 = z0 + leaf;
      const cj0 = Math.max(0, Math.floor((z0 + cHalf) / cStep) - 1), cj1 = Math.min(cRes - 1, Math.ceil((z1 + cHalf) / cStep));
      for (let i = i0; i <= i1; i++) {
        const x0 = -half + i * leaf, x1 = x0 + leaf;
        const ci0 = Math.max(0, Math.floor((x0 + cHalf) / cStep) - 1), ci1 = Math.min(cRes - 1, Math.ceil((x1 + cHalf) / cStep));
        let lo = Infinity, hi = -Infinity;
        for (let cj = cj0; cj <= cj1; cj++) {
          const row = cj * cRes;
          for (let ci = ci0; ci <= ci1; ci++) {
            const v = cData[row + ci];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
        const pure = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(z0), Math.abs(z1)) <= cHalf * 0.9;
        const o = j * n + i;
        mn[o] = pure ? lo : Math.min(mn[o], lo);
        mx[o] = pure ? hi : Math.max(mx[o], hi);
      }
    }
    this.pyr = [{ n, mn, mx }];
    while (n > 1) {
      const m = n / 2, mn2 = new Float32Array(m * m), mx2 = new Float32Array(m * m);
      for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
        const o = (2 * j) * n + 2 * i;
        mn2[j * m + i] = Math.min(mn[o], mn[o + 1], mn[o + n], mn[o + n + 1]);
        mx2[j * m + i] = Math.max(mx[o], mx[o + 1], mx[o + n], mx[o + n + 1]);
      }
      n = m; mn = mn2; mx = mx2;
      this.pyr.push({ n, mn, mx });
    }
    this.levels = this.pyr.length;      // 11: 16 m leaves up to the 16 km root
    this.leaf = leaf;
  }

  _buildMesh() {
    const G = 8, verts = [], idx = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) verts.push(i, j, 0);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const a = j * (G + 1) + i, b = a + 1, c = a + G + 1, d = c + 1;
      // Alternate the diagonal so morphing collapses cleanly onto the coarser grid.
      if ((i + j) % 2 === 0) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    this.maxNodes = 4096;
    this.nodeData = new Float32Array(this.maxNodes * 4);
    this.nodeAttr = new THREE.InstancedBufferAttribute(this.nodeData, 4);
    this.nodeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iNode', this.nodeAttr);
    geo.instanceCount = 0;

    const g = this.pipe.globals;
    this.lodUniforms = { uLodCam: { value: new THREE.Vector3() }, uLodBase: { value: 64 } };
    this.material = new THREE.ShaderMaterial({
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      defines: { ...this.pipe.depthDefines, SOFT_SHADOWS: 1 },
      uniforms: { ...this.pipe.lit(), ...this.surfaceUniforms, ...this.lodUniforms },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.geometry = geo;
    this.lodScale = 2;
  }

  // CDLOD selection (after Strugar). Writes the visible patch list into the instance buffer.
  select(camera) {
    const cam = _v.setFromMatrixPosition(camera.matrixWorld);
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm, camera.coordinateSystem, camera.reversedDepth);
    const base = 64 * this.lodScale;
    this.lodUniforms.uLodCam.value.copy(cam);
    this.lodUniforms.uLodBase.value = base;
    const half = this.regionSize / 2, leaf = this.leaf, pyr = this.pyr, data = this.nodeData, maxNodes = this.maxNodes;
    let count = 0;
    const push = (x0, z0, size, level) => {
      if (count >= maxNodes) return;
      const o = count * 4;
      data[o] = x0; data[o + 1] = z0; data[o + 2] = size; data[o + 3] = level;
      count++;
    };
    const sphereHits = (x0, z0, s, y0, y1, r) => {
      const dx = Math.max(x0 - cam.x, 0, cam.x - x0 - s), dy = Math.max(y0 - cam.y, 0, cam.y - y1), dz = Math.max(z0 - cam.z, 0, cam.z - z0 - s);
      return dx * dx + dy * dy + dz * dz <= r * r;
    };
    const visit = (level, i, j) => {
      const P = pyr[level], s = leaf * (1 << level), x0 = -half + i * s, z0 = -half + j * s;
      const y0 = P.mn[j * P.n + i] - 4, y1 = P.mx[j * P.n + i] + 4;
      if (!sphereHits(x0, z0, s, y0, y1, base * (1 << level))) return false;
      _box.min.set(x0, y0, z0); _box.max.set(x0 + s, y1, z0 + s);
      if (!_frustum.intersectsBox(_box)) return true;
      const h = s / 2;
      if (level === 0 || !sphereHits(x0, z0, s, y0, y1, base * (1 << (level - 1)))) {
        push(x0, z0, h, level); push(x0 + h, z0, h, level); push(x0, z0 + h, h, level); push(x0 + h, z0 + h, h, level);
      } else {
        for (let c = 0; c < 4; c++) {
          const ci = 2 * i + (c & 1), cj = 2 * j + (c >> 1);
          if (!visit(level - 1, ci, cj)) push(x0 + (c & 1) * h, z0 + (c >> 1) * h, h, level);
        }
      }
      return true;
    };
    const top = this.levels - 1;
    if (!visit(top, 0, 0)) { const s = this.regionSize / 2; push(-s, -s, s, top); push(0, -s, s, top); push(-s, 0, s, top); push(0, 0, s, top); }
    this.geometry.instanceCount = count;
    this.nodeAttr.clearUpdateRanges();
    this.nodeAttr.addUpdateRange(0, count * 4);
    this.nodeAttr.needsUpdate = true;
    this.nodeCount = count;
  }
}

const _v = new THREE.Vector3(), _pm = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _box = new THREE.Box3();
