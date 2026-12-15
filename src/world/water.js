// Water: the valley lake / far estuary at sea level plus the elevated pools on the mesas.
// Drawn after the opaque scene so it can refract the scene colour and ray-march
// screen-space reflections against the linear depth copy.
import * as THREE from 'three';
import { FullscreenPass } from '../engine/fullscreen.js';
import { COMMON, SKYMAP, ATMOSPHERE } from '../engine/glsl.js';
import { SKY_SAMPLE, SH_GLSL } from '../engine/sky.js';
import { FOG_GLSL } from '../engine/post.js';
import { LIGHTING } from '../engine/lighting.js';
import { TERRAIN_SAMPLING } from './terrain.js';
import { POOLS, WORLD } from './layout.js';

// Tileable wave normals: gradient noise octaves summed with periodic wrapping.
const WAVE_BAKE = /* glsl */ `
vec2 h22(vec2 p, float per) {
  p = mod(p, per);
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}
float gn(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(normalize(h22(i, per)), f), b = dot(normalize(h22(i + vec2(1, 0), per)), f - vec2(1, 0));
  float c = dot(normalize(h22(i + vec2(0, 1), per)), f - vec2(0, 1)), d = dot(normalize(h22(i + vec2(1, 1), per)), f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float height(vec2 uv) {
  float h = 0.0, a = 0.5, f = 4.0;
  for (int i = 0; i < 6; i++) {
    // Slightly ridged octaves read as wind ripples rather than blobs.
    float n = gn(uv * f + float(i) * 3.7, f);
    h += a * (1.0 - abs(n) * 1.6);
    a *= 0.52; f *= 2.0;
  }
  return h;
}
void main() {
  float e = 1.0 / 512.0;
  float hx = height(vUv + vec2(e, 0.0)) - height(vUv - vec2(e, 0.0));
  float hy = height(vUv + vec2(0.0, e)) - height(vUv - vec2(0.0, e));
  vec3 n = normalize(vec3(-hx * 9.0, -hy * 9.0, 1.0));
  outColor = vec4(n * 0.5 + 0.5, height(vUv));
}`;

const WATER_VERT = /* glsl */ `
in vec4 aFlow;      // xy: downstream direction, z: flow speed (0 on still water), w: elevated pool level (0 on sea)
out vec3 vWorld;
out vec4 vFlow;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vFlow = aFlow;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const WATER_FRAG = /* glsl */ `
${COMMON}
${SKYMAP}
${ATMOSPHERE}
${SKY_SAMPLE}
${SH_GLSL}
${FOG_GLSL}
${TERRAIN_SAMPLING}
${LIGHTING}
uniform sampler2D uOpaque;
uniform sampler2D uLinDepth;
uniform sampler2D uWaves;
uniform sampler2D uNoise;
uniform mat4 uProjJ;
uniform vec2 uResolution;
uniform float uTime;
in vec3 vWorld;
in vec4 vFlow;

vec3 waveNormal(vec2 xz, float dist, vec3 flow) {
  vec2 w1 = vec2(0.9, 0.35) * uTime;
  vec3 a = texture(uWaves, xz / 23.0 + w1 * 0.021).xyz * 2.0 - 1.0;
  vec3 b = texture(uWaves, xz / 7.3 - w1.yx * 0.047 + 0.37).xyz * 2.0 - 1.0;
  vec3 c = texture(uWaves, xz / 97.0 + w1 * 0.006 + 0.11).xyz * 2.0 - 1.0;
  // Fine ripples fade with distance so the far lake becomes a calm mirror instead of noise.
  float fine = 1.0 / (1.0 + dist * 0.012), mid = 1.0 / (1.0 + dist * 0.0022);
  vec2 n = a.xy * 0.34 * mid + b.xy * 0.22 * fine + c.xy * 0.3;
  if (flow.z > 0.001) {
    float fl = flow.z;
    vec2 dir = normalize(flow.xy + vec2(1e-5, 0.0)), perp = vec2(-dir.y, dir.x);
    float sA = dot(xz, dir), sC = dot(xz, perp);
    vec2 f1 = texture(uWaves, vec2(sA / 6.4 - uTime * (0.2 + 0.32 * fl), sC / 4.6 + 0.19)).xy * 2.0 - 1.0;
    vec2 f2 = texture(uWaves, vec2(sA / 2.4 - uTime * (0.36 + 0.56 * fl), sC / 1.9 - 0.41)).xy * 2.0 - 1.0;
    vec2 nf = f1 * 0.48 * mid + f2 * 0.34 * fine;
    vec2 nw = dir * nf.x + perp * nf.y;
    n = mix(n, nw * (1.0 + 0.35 * saturate(fl)), saturate(fl * 1.45));
  }
  return normalize(vec3(n.x, 1.0, n.y));
}

void main() {
  float bedDrop = 0.0;
  if (vFlow.w > 10.0) {
    float rimJit = (texture(uNoise, vWorld.xz * 0.14).r - 0.5) * 0.35;
    bedDrop = vFlow.w - terrainHeight(vWorld.xz);
    if (bedDrop + rimJit > 4.25) discard;
  }
  vec2 suv = gl_FragCoord.xy / uResolution;
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = distance(cameraPosition, vWorld);
  float viewZ = -(viewMatrix * vec4(vWorld, 1.0)).z;
  vec3 N = waveNormal(vWorld.xz, dist, vFlow.xyz);

  // Refraction: scene behind the surface, bent by the wave normal and limited near the shore.
  float sceneZ = texture(uLinDepth, suv).r;
  float thick = max(sceneZ - viewZ, 0.0);
  vec2 ruv = suv + N.xz * 0.035 * saturate(thick * 0.4) / (1.0 + viewZ * 0.02);
  float sceneZ2 = texture(uLinDepth, ruv).r;
  if (sceneZ2 < viewZ) { ruv = suv; sceneZ2 = sceneZ; }
  float depth = max(sceneZ2 - viewZ, 0.0) * max(V.y, 0.25);
  vec3 refr = textureLod(uOpaque, ruv, 0.0).rgb;

  float vis = sunVisibility(vWorld + vec3(0.0, 0.3, 0.0));
  vec3 skyUp = shIrradiance(vec3(0.0, 1.0, 0.0));
  vec3 light = uSunColor * max(uSunDir.y, 0.0) * vis * 0.3183 + skyUp;
  vec3 absorb = exp(-depth * vec3(0.4, 0.1, 0.08));
  // Light scattered back out of the water: bright turquoise where it is a few metres deep
  // over pale sand, settling to a deeper teal in open water.
  float shallow = exp(-depth * 0.16);
  vec3 scatter = mix(vec3(0.014, 0.1, 0.105), vec3(0.05, 0.2, 0.17), shallow) * light;
  vec3 body = refr * absorb + scatter * (1.0 - absorb.g);

  // Screen-space reflection against the linear depth, falling back to the sky.
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = sampleSky(R).rgb;
  vec3 vp = (viewMatrix * vec4(vWorld, 1.0)).xyz;
  vec3 rv = normalize((viewMatrix * vec4(R, 0.0)).xyz);
  float t = 1.5 + viewZ * 0.02, stepLen = 2.0 + viewZ * 0.045;
  float jitter = ign(gl_FragCoord.xy + fract(uTime) * 61.0);
  t += stepLen * jitter;
  float hit = 0.0; vec2 huv = suv;
  for (int i = 0; i < 28; i++) {
    vec3 p = vp + rv * t;
    vec4 c = uProjJ * vec4(p, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || c.w <= 0.0) break;
    float sz = textureLod(uLinDepth, uv, 0.0).r;
    float rz = -p.z;
    if (rz > sz && rz - sz < stepLen * 2.5 + sz * 0.06) { hit = 1.0; huv = uv; break; }
    stepLen *= 1.17;
    t += stepLen;
  }
  if (hit > 0.5) {
    vec2 edge = smoothstep(vec2(0.0), vec2(0.06), huv) * (1.0 - smoothstep(vec2(0.94), vec2(1.0), huv));
    vec3 hc = textureLod(uOpaque, huv, 0.0).rgb;
    // The reflected scene is seen through extra air; fade it toward the sky reflection a little.
    float hazeT = exp(-t * uHaze.x * 2.0);
    refl = mix(refl, mix(refl, hc, hazeT), edge.x * edge.y);
  }

  float ndv = saturate(dot(N, V));
  float fres = 0.035 + 0.965 * pow(1.0 - ndv, 5.0);
  // Sun glitter.
  vec3 H = normalize(V + uSunDir);
  float ndh = saturate(dot(N, H));
  float rough = 0.045 + 0.045 * saturate(vFlow.z) + 0.1 * saturate(dist / 4000.0);
  float a2 = rough * rough;
  float d = a2 / (PI * sq(ndh * ndh * (a2 - 1.0) + 1.0));
  vec3 spec = uSunColor * vis * min(d, 900.0) * (0.02 + 0.98 * pow(1.0 - saturate(dot(V, H)), 5.0)) * saturate(dot(N, uSunDir)) * 0.25;

  vec3 col = mix(body, refl, fres) + spec;
  // Soft foam line where the water meets the land.
  float shore = 1.0 - smoothstep(0.0, 0.55, thick);
  vec2 fDir = normalize(vFlow.xy + vec2(1e-5, 0.0));
  vec2 fUv = vFlow.z > 0.001
    ? vec2(dot(vWorld.xz, fDir) / 4.2 - uTime * (0.16 + 0.28 * vFlow.z), dot(vWorld.xz, vec2(-fDir.y, fDir.x)) / 2.4)
    : vWorld.xz / 3.1 + uTime * 0.02;
  float foamN = texture(uWaves, fUv).a;
  col = mix(col, light * 0.55, shore * smoothstep(0.45, 0.75, foamN + shore * 0.35) * 0.8);

  // Flowing stream riffles and whitewater aeration as the current tips over a waterfall brink.
  if (vFlow.z > 0.02) {
    vec2 dir = normalize(vFlow.xy + vec2(1e-5, 0.0)), perp = vec2(-dir.y, dir.x);
    float sA = dot(vWorld.xz, dir), sC = dot(vWorld.xz, perp);
    float tt = uTime * 0.62;
    float n1 = texture(uNoise, vec2(sC * 0.09 + 1.7, sA * 0.022 - tt * (0.55 + 0.5 * vFlow.z))).r;
    float n2 = texture(uNoise, vec2(sC * 0.24 - 0.6, sA * 0.055 - tt * (0.95 + 0.85 * vFlow.z))).g;
    float strands = texture(uNoise, vec2(sC * 0.55 + 0.3, sA * 0.045 - tt * (1.25 + 1.0 * vFlow.z))).a;
    float riffle = smoothstep(0.25, 0.75, vFlow.z) * smoothstep(0.62, 0.88, n1 * 0.45 + n2 * 0.35 + strands * 0.4) * (0.22 + 0.35 * shore);
    float crest = max(smoothstep(0.76, 1.26, vFlow.z), smoothstep(1.35, 3.6, bedDrop) * smoothstep(0.32, 0.78, vFlow.z));
    float froth = crest * smoothstep(0.22, 0.72, n1 * 0.5 + n2 * 0.32 + strands * 0.38 + crest * 0.24);
    float wAmt = saturate(riffle + froth * 0.94);
    if (wAmt > 0.002) {
      float back = pow(saturate(dot(-V, uSunDir)), 3.0);
      vec3 fallLight = uSunColor * 0.3183 * vis * (0.55 + 1.6 * back) + skyUp * 0.9;
      float white = smoothstep(0.38, 0.8, n1 * 0.55 + strands * 0.35 + n2 * 0.3);
      vec3 foamCol = mix(vec3(0.5, 0.64, 0.7), vec3(1.0), white) * mix(light * 0.68, fallLight, crest);
      col = mix(col, foamCol, wAmt);
    }
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// Builds a unified surface mesh for an elevated mesa pool and its carved outflow stream,
// contoured to the rock banks and curving down smoothly over the waterfall lip.
function buildPoolGeometry(p, terrain) {
  const len = Math.hypot(p.out[0], p.out[1]) || 1, ux = p.out[0] / len, uz = p.out[1] / len;
  const px = -uz, pz = ux;
  let sRim = 8;
  while (sRim < 170 && terrain.heightAt(p.x + ux * sRim, p.z + uz * sRim) > p.level - 4.0) sRim += 0.5;
  const hasStream = sRim > p.r + 4;
  const R = p.r + 9, step = 1.5;
  const sMin = -R, sMax = Math.max(R, hasStream ? sRim + 2.5 : R);
  const uMin = -R, uMax = R;
  const ns = Math.ceil((sMax - sMin) / step) + 1, nu = Math.ceil((uMax - uMin) / step) + 1;

  const colRim = new Float32Array(nu), colCliff = new Uint8Array(nu), colOpen = new Uint8Array(nu);
  for (let ju = 0; ju < nu; ju++) {
    const u = uMin + ju * step;
    let s = 0, blocked = false;
    const lim = sMax + 2;
    while (s < lim) {
      const inPool = Math.hypot(s, u) <= R;
      const inChan = hasStream && s > 0 && Math.abs(u) <= 7.5;
      if (!inPool && !inChan) break;
      const gh = terrain.heightAt(p.x + ux * s + px * u, p.z + uz * s + pz * u);
      if (gh <= p.level - 4.0) break;
      if (s > (hasStream ? p.r - 2 : 6) && gh > p.level + 0.42) { blocked = true; break; }
      s += 0.5;
    }
    colRim[ju] = s;
    const hBeyond = terrain.heightAt(p.x + ux * (s + 1.5) + px * u, p.z + uz * (s + 1.5) + pz * u);
    colCliff[ju] = !blocked && hBeyond <= p.level - 4.0 ? 1 : 0;
    colOpen[ju] = blocked ? 0 : 1;
  }

  const total = ns * nu;
  const vx = new Float32Array(total), vy = new Float32Array(total), vz = new Float32Array(total);
  const fx = new Float32Array(total), fz = new Float32Array(total), fs = new Float32Array(total);
  const valid = new Uint8Array(total), wet = new Uint8Array(total);

  for (let ju = 0; ju < nu; ju++) {
    const u = uMin + ju * step, rim = colRim[ju], isCliff = colCliff[ju] === 1, open = colOpen[ju] === 1;
    for (let is = 0; is < ns; is++) {
      const idx = ju * ns + is, s = sMin + is * step;
      const wx = p.x + ux * s + px * u, wz = p.z + uz * s + pz * u;
      const gh = terrain.heightAt(wx, wz);
      const inFoot = Math.hypot(s, u) <= R || (hasStream && s > 0 && Math.abs(u) <= 7.5);
      const maxS = isCliff ? rim + 2.6 : open ? rim + 0.6 : rim + 0.75;
      const nearLip = isCliff && s >= rim - 2.2;
      const ok = inFoot && s <= maxS && (nearLip || gh > p.level - 4.2);
      valid[idx] = ok ? 1 : 0;

      const slopeDrop = hasStream ? 0.004 * Math.max(0, s - (p.r - 4)) : 0;
      let lipDrop = 0;
      if (isCliff && rim > 4) {
        const uApproach = smoothstepJS(rim - 6.0, rim - 0.6, s);
        const uNose = Math.max(0, (s - (rim - 1.2)) / 2.0);
        lipDrop = (hasStream ? 0.42 : 0.28) * uApproach * uApproach + (hasStream ? 0.95 : 0.72) * uNose * uNose;
      }
      const wy = p.level - slopeDrop - lipDrop;
      vx[idx] = wx; vy[idx] = wy; vz[idx] = wz;
      wet[idx] = ok && (nearLip || gh < wy + 0.42) ? 1 : 0;

      let dirX = ux, dirZ = uz, spd = 0;
      if (hasStream) {
        const kIn = smoothstepJS(p.r - 16, p.r + 2, s) * (1 - smoothstepJS(5.5, 19, Math.abs(u)));
        if (kIn > 0.001) {
          if (s < p.r + 4) {
            const blend = smoothstepJS(p.r - 14, p.r + 4, s);
            const tx = p.x + ux * (p.r + 5) + px * (u * 0.22) - wx;
            const tz = p.z + uz * (p.r + 5) + pz * (u * 0.22) - wz;
            const tl = Math.hypot(tx, tz) || 1;
            dirX = (tx / tl) * (1 - blend) + ux * blend;
            dirZ = (tz / tl) * (1 - blend) + uz * blend;
            const dl = Math.hypot(dirX, dirZ) || 1;
            dirX /= dl; dirZ /= dl;
          }
          const drag = 1 - 0.22 * smoothstepJS(2.6, 5.8, Math.abs(u));
          const prog = Math.max(0, Math.min(1, (s - p.r) / Math.max(10, sRim - p.r)));
          const brink = isCliff ? smoothstepJS(rim - 5.2, rim + 0.8, s) : 0;
          spd = (0.54 * kIn + 0.18 * prog) * drag + 0.68 * brink;
        }
      } else if (isCliff) {
        const mainMouth = 1 - smoothstepJS(4.2, 7.6, Math.abs(u));
        const sideMouth = 1 - smoothstepJS(1.8, 3.8, Math.abs(Math.abs(u) - 15));
        const spill = Math.max(mainMouth, sideMouth * 0.85);
        spd = (0.18 + 1.05 * spill) * smoothstepJS(rim - 5.5, rim + 0.8, s);
      }
      fx[idx] = dirX; fz[idx] = dirZ; fs[idx] = spd;
    }
  }

  const remap = new Int32Array(total).fill(-1);
  const pos = [], flow = [], indices = [];
  const emit = (idx) => {
    let r = remap[idx];
    if (r >= 0) return r;
    r = pos.length / 3;
    remap[idx] = r;
    pos.push(vx[idx], vy[idx], vz[idx]);
    flow.push(fx[idx], fz[idx], fs[idx], p.level);
    return r;
  };

  for (let ju = 0; ju < nu - 1; ju++) {
    for (let is = 0; is < ns - 1; is++) {
      const a = ju * ns + is, b = a + 1, c = a + ns, d = c + 1;
      if (!(valid[a] && valid[b] && valid[c] && valid[d])) continue;
      if (!(wet[a] || wet[b] || wet[c] || wet[d])) continue;
      const ia = emit(a), ib = emit(b), ic = emit(c), id = emit(d);
      indices.push(ia, ic, ib, ib, ic, id);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function smoothstepJS(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class Water {
  constructor(pipe, terrain) {
    this.pipe = pipe;
    const r = pipe.renderer;

    const waves = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    waves.texture.wrapS = waves.texture.wrapT = THREE.RepeatWrapping;
    waves.texture.anisotropy = 8;
    const wb = new FullscreenPass({ fragment: WAVE_BAKE });
    wb.render(r, waves);
    wb.dispose();
    this.waves = waves;

    this.uniforms = { uWaves: { value: waves.texture }, uNoise: terrain.surfaceUniforms.uNoise, ...pipe.sceneUniforms };
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      defines: pipe.depthDefines,
      uniforms: { ...this.uniforms, ...pipe.lit(), ...pipe.fog.uniforms },
    });

    this.group = new THREE.Group();
    const seaGeo = new THREE.PlaneGeometry(120000, 120000).rotateX(-Math.PI / 2);
    seaGeo.setAttribute('aFlow', new THREE.Float32BufferAttribute(new Float32Array(seaGeo.attributes.position.count * 4), 4));
    const sea = new THREE.Mesh(seaGeo, this.material);
    sea.position.y = WORLD.waterLevel;
    sea.frustumCulled = false;
    this.group.add(sea);
    for (const p of POOLS) {
      const m = new THREE.Mesh(buildPoolGeometry(p, terrain), this.material);
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.group.updateMatrixWorld(true);
  }
}
