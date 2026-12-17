// Bovine vocal-tract synthesis for the Aurel Court 'Secret Cow Level' easter egg.
//
// Models a cow's voice as a glottal pulse-saw excitation (with sub-octave chest rumble,
// breath turbulence, and 5 Hz vibrato) passed through soft saturation into three moving
// vocal-tract formants:
//   - Closed-lip nasal murmur '/m/' (F1 ~245 Hz, damped F2) during the initial 0.12 s
//   - Opening jaw glide into a rounded back '/oː -> uː/' ('MOOOO-oooh', F1 ~355 -> 305 Hz,
//     F2 ~890 -> 710 Hz, F3 ~2100 -> 1920 Hz) with natural pitch swell and droop.

let shaperCurve = null;
function getShaperCurve() {
  if (shaperCurve) return shaperCurve;
  const n = 512, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 2.15);
  }
  shaperCurve = c;
  return c;
}

let noiseBuf = null;
function getNoiseBuffer(ctx) {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = last * 0.82 + w * 0.18;
    d[i] = last * 2.2;
  }
  noiseBuf = buf;
  return buf;
}

let outShaperCurve = null;
function getOutShaperCurve() {
  if (outShaperCurve) return outShaperCurve;
  const n = 512, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 4 - 2;
    c[i] = 1.45 * Math.tanh(x / 1.45);
  }
  outShaperCurve = c;
  return c;
}

export function createCowAudio(audio) {
  function spatialGainAndPan(pos, cam, right, range = 60) {
    if (!pos || !cam || !right) return { att: 1, pan: 0 };
    const dx = pos.x - cam.x, dy = (pos.y ?? cam.y) - cam.y, dz = pos.z - cam.z;
    const dist = Math.hypot(dx, dy, dz);
    const att = 1 / (1 + (dist / range) ** 2);
    const pan = dist > 0.25 ? Math.max(-0.9, Math.min(0.9, ((dx * right.x + dy * right.y + dz * right.z) / dist) * 0.85)) : 0;
    return { att, pan };
  }

  // Core acoustic cow voice.
  function synthMoo({
    f0 = 132,
    dur = 0.98,
    volume = 1.15,
    pan = 0,
    delay = 0,
    wet = 0.36,
    startled = false,
    clapper = false,
  } = {}) {
    if (!audio.ready || audio.ctx?.state !== 'running' || volume < 0.008) return;
    const c = audio.ctx;
    const t0 = c.currentTime + Math.max(0, delay);
    const tEnd = t0 + dur;

    const voiceSum = c.createGain();
    voiceSum.gain.setValueAtTime(0.0001, t0);
    if (startled) {
      voiceSum.gain.linearRampToValueAtTime(volume, t0 + 0.032);
      voiceSum.gain.setValueAtTime(volume * 0.94, t0 + dur * 0.48);
      voiceSum.gain.exponentialRampToValueAtTime(0.0008, tEnd);
    } else {
      voiceSum.gain.linearRampToValueAtTime(volume * 0.62, t0 + 0.07);
      voiceSum.gain.linearRampToValueAtTime(volume, t0 + Math.min(0.22, dur * 0.26));
      voiceSum.gain.setValueAtTime(volume * 0.92, t0 + dur * 0.68);
      voiceSum.gain.exponentialRampToValueAtTime(0.0008, tEnd);
    }

    const out = c.createWaveShaper();
    out.curve = getOutShaperCurve();
    voiceSum.connect(out);

    if (pan && c.createStereoPanner) {
      const panner = c.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t0);
      out.connect(panner);
      panner.connect(audio.sfxBus);
      if (wet > 0 && audio.reverbSend) {
        const w = c.createGain();
        w.gain.value = wet;
        panner.connect(w);
        w.connect(audio.reverbSend);
      }
    } else {
      out.connect(audio.sfxBus);
      if (wet > 0 && audio.reverbSend) {
        const w = c.createGain();
        w.gain.value = wet;
        out.connect(w);
        w.connect(audio.reverbSend);
      }
    }

    // Subtle bronze clapper tap when struck on the chime stand before the Moo blooms out of it.
    if (clapper) {
      const tink = c.createOscillator(), tg = c.createGain();
      tink.type = 'triangle';
      tink.frequency.setValueAtTime(f0 * 5.4, t0);
      tink.frequency.exponentialRampToValueAtTime(f0 * 3.8, t0 + 0.055);
      tg.gain.setValueAtTime(Math.min(0.26, volume * 0.16), t0);
      tg.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.06);
      tink.connect(tg); tg.connect(voiceSum);
      tink.start(t0); tink.stop(t0 + 0.065);
    }

    // Glottal source: sawtooth + square harmonics + sub-octave chest resonance + breath noise.
    const drive = c.createGain();
    drive.gain.value = 1.05;
    const shaper = c.createWaveShaper();
    shaper.curve = getShaperCurve();
    drive.connect(shaper);

    const osc1 = c.createOscillator(), g1 = c.createGain();
    osc1.type = 'sawtooth'; g1.gain.value = 0.70;
    const osc2 = c.createOscillator(), g2 = c.createGain();
    osc2.type = 'square'; g2.gain.value = 0.24;
    const sub = c.createOscillator(), gSub = c.createGain();
    sub.type = 'sine'; gSub.gain.value = 0.28;

    // Pitch contour: 'Mmm' low -> open 'MOOO' swell -> gentle droop (or startled upward yelp).
    const setPitch = (param, mult) => {
      if (startled) {
        param.setValueAtTime(f0 * 0.96 * mult, t0);
        param.exponentialRampToValueAtTime(f0 * 1.42 * mult, t0 + dur * 0.42);
        param.exponentialRampToValueAtTime(f0 * 1.08 * mult, tEnd);
      } else {
        const mEnd = t0 + Math.min(0.13, dur * 0.15);
        const peak = t0 + Math.min(0.32, dur * 0.34);
        const hold = t0 + dur * 0.68;
        param.setValueAtTime(f0 * 0.85 * mult, t0);
        param.linearRampToValueAtTime(f0 * 0.92 * mult, mEnd);
        param.exponentialRampToValueAtTime(f0 * 1.15 * mult, peak);
        param.linearRampToValueAtTime(f0 * 1.05 * mult, hold);
        param.exponentialRampToValueAtTime(f0 * 0.78 * mult, tEnd);
      }
    };
    setPitch(osc1.frequency, 1);
    setPitch(osc2.frequency, 1.003);
    setPitch(sub.frequency, 0.5);

    // Natural laryngeal vibrato (5.2 Hz) blooming into the sustained vowel.
    const vib = c.createOscillator(), vibG = c.createGain();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(4.9 + Math.random() * 0.9, t0);
    vibG.gain.setValueAtTime(0.4, t0);
    vibG.gain.linearRampToValueAtTime(f0 * 0.028, t0 + dur * 0.4);
    vibG.gain.linearRampToValueAtTime(f0 * 0.015, tEnd);
    vib.connect(vibG);
    vibG.connect(osc1.frequency);
    vibG.connect(osc2.frequency);

    // Breath turbulence through the snout.
    const noise = c.createBufferSource(), ng = c.createGain();
    noise.buffer = getNoiseBuffer(c);
    noise.loop = true;
    ng.gain.setValueAtTime(0.10, t0);
    ng.gain.linearRampToValueAtTime(0.04, tEnd);

    osc1.connect(g1); g1.connect(drive);
    osc2.connect(g2); g2.connect(drive);
    sub.connect(gSub); gSub.connect(drive);
    noise.connect(ng); ng.connect(drive);

    // Parallel vocal-tract formant resonators: '/m/' nasal murmur -> '/oː -> uː/' rounded vowel.
    const mOpen = t0 + (startled ? 0.04 : Math.min(0.14, dur * 0.16));
    const vPeak = t0 + (startled ? 0.14 : Math.min(0.30, dur * 0.32));

    const f1 = c.createBiquadFilter(), f1G = c.createGain();
    f1.type = 'bandpass'; f1.Q.value = 4.4;
    f1.frequency.setValueAtTime(245, t0);
    f1.frequency.linearRampToValueAtTime(370, vPeak);
    f1.frequency.linearRampToValueAtTime(308, tEnd);
    f1G.gain.value = 1.55;

    const f2 = c.createBiquadFilter(), f2G = c.createGain();
    f2.type = 'bandpass'; f2.Q.value = 5.4;
    f2.frequency.setValueAtTime(585, t0);
    f2.frequency.setValueAtTime(615, mOpen);
    f2.frequency.exponentialRampToValueAtTime(920, vPeak);
    f2.frequency.exponentialRampToValueAtTime(712, tEnd);
    f2G.gain.setValueAtTime(0.22, t0);
    f2G.gain.linearRampToValueAtTime(1.26, vPeak);
    f2G.gain.linearRampToValueAtTime(0.90, tEnd);

    // Outdoor cattle nasal-horn presence resonance (1.28–1.48 kHz), balanced at mid gain.
    const f4 = c.createBiquadFilter(), f4G = c.createGain();
    f4.type = 'bandpass'; f4.Q.value = 4.5;
    f4.frequency.setValueAtTime(1260, t0);
    f4.frequency.linearRampToValueAtTime(1480, vPeak);
    f4.frequency.linearRampToValueAtTime(1280, tEnd);
    f4G.gain.setValueAtTime(0.10, t0);
    f4G.gain.linearRampToValueAtTime(0.46, vPeak);
    f4G.gain.linearRampToValueAtTime(0.28, tEnd);

    const f3 = c.createBiquadFilter(), f3G = c.createGain();
    f3.type = 'bandpass'; f3.Q.value = 6.1;
    f3.frequency.setValueAtTime(1865, t0);
    f3.frequency.linearRampToValueAtTime(2200, vPeak);
    f3.frequency.linearRampToValueAtTime(1930, tEnd);
    f3G.gain.setValueAtTime(0.10, t0);
    f3G.gain.linearRampToValueAtTime(0.50, vPeak);
    f3G.gain.linearRampToValueAtTime(0.30, tEnd);

    // Warm chest body lowpass under the formants so the voice feels large-bodied, not thin.
    const chest = c.createBiquadFilter(), chestG = c.createGain();
    chest.type = 'lowpass'; chest.frequency.value = 350; chest.Q.value = 0.9;
    chestG.gain.value = 0.58;

    shaper.connect(f1); f1.connect(f1G); f1G.connect(voiceSum);
    shaper.connect(f2); f2.connect(f2G); f2G.connect(voiceSum);
    shaper.connect(f4); f4.connect(f4G); f4G.connect(voiceSum);
    shaper.connect(f3); f3.connect(f3G); f3G.connect(voiceSum);
    shaper.connect(chest); chest.connect(chestG); chestG.connect(voiceSum);

    const stopAt = tEnd + 0.04;
    osc1.start(t0); osc2.start(t0); sub.start(t0); vib.start(t0); noise.start(t0);
    osc1.stop(stopAt); osc2.stop(stopAt); sub.stop(stopAt); vib.stop(stopAt); noise.stop(stopAt);
  }

  // Rustic clanking bronze cowbell overtones.
  function synthCowbell({ freq = 540, volume = 0.28, pan = 0, delay = 0 } = {}) {
    if (!audio.ready || audio.ctx?.state !== 'running' || volume < 0.006) return;
    const c = audio.ctx, t0 = c.currentTime + Math.max(0, delay);
    const g = c.createGain();
    g.gain.setValueAtTime(volume, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq * 1.35; bp.Q.value = 2.4;
    bp.connect(g);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(audio.sfxBus);
    } else g.connect(audio.sfxBus);
    for (const r of [1, 1.485]) {
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(freq * r, t0);
      o.connect(bp);
      o.start(t0); o.stop(t0 + 0.36);
    }
  }

  return {
    onEvent(d, cam, right) {
      if (d.phase === 'chimeMoo') {
        const { att, pan } = spatialGainAndPan(d.pos, cam, right, 50);
        // Large bell = deep bull baritone, Middle = warm cow mezzo, Small = bright calf/heifer alto.
        const baseF0 = [114, 134, 154][d.voice ?? 0] ?? 130;
        const lift = 1 + Math.max(0, (d.step ?? 3) - 3) * 0.018;
        synthMoo({ f0: baseF0 * lift, dur: 0.98, volume: 0.88 * Math.max(0.62, att), pan, wet: 0.40, clapper: true });
      } else if (d.phase === 'begin') {
        // Answering chorus of Moos rolling in from across the Aurel pasture + rustic cowbells!
        synthCowbell({ freq: 525, volume: 0.28, pan: -0.25, delay: 0.18 });
        synthCowbell({ freq: 585, volume: 0.24, pan: 0.35, delay: 0.46 });
        synthMoo({ f0: 118, dur: 1.20, volume: 0.72, pan: -0.55, delay: 0.26, wet: 0.45 });
        synthMoo({ f0: 144, dur: 1.04, volume: 0.64, pan: 0.48, delay: 0.54, wet: 0.45 });
        synthMoo({ f0: 106, dur: 1.28, volume: 0.58, pan: -0.15, delay: 0.82, wet: 0.5 });
      } else if (d.phase === 'wave') {
        synthCowbell({ freq: 545, volume: 0.22, pan: -0.3, delay: 0.08 });
        synthMoo({ f0: 122, dur: 1.05, volume: 0.58, pan: -0.42, delay: 0.16, wet: 0.44 });
        synthMoo({ f0: 148, dur: 0.96, volume: 0.50, pan: 0.42, delay: 0.44, wet: 0.44 });
      } else if (d.phase === 'grazingMoo') {
        const { att, pan } = spatialGainAndPan(d.pos, cam, right, 58);
        if (att < 0.04) return;
        synthMoo({
          f0: (114 + (d.seed ?? 0.5) * 34),
          dur: 0.92 + (d.seed ?? 0.5) * 0.35,
          volume: 0.60 * Math.max(0.12, att),
          pan,
          wet: 0.34,
        });
        if (Math.random() < 0.46) synthCowbell({ freq: 490 + (d.seed ?? 0.5) * 110, volume: 0.15 * Math.max(0.12, att), pan, delay: 0.12 });
      } else if (d.phase === 'hit') {
        const { att, pan } = spatialGainAndPan(d.pos, cam, right, 44);
        audio.sfx('land', { volume: 0.45 * Math.max(0.3, att), pitch: 0.78, pan });
        if (!d.killed && Math.random() < 0.62) {
          synthMoo({ f0: 142 + Math.random() * 24, dur: 0.38, volume: 0.54 * Math.max(0.28, att), pan, startled: true, wet: 0.23 });
        }
      } else if (d.phase === 'slain') {
        const { att, pan } = spatialGainAndPan(d.pos, cam, right, 48);
        synthMoo({ f0: 136 + (d.seed ?? 0.5) * 32, dur: 0.46, volume: 0.72 * Math.max(0.35, att), pan, startled: true, wet: 0.29 });
        synthCowbell({ freq: 520 + (d.seed ?? 0.5) * 90, volume: 0.20 * Math.max(0.28, att), pan, delay: 0.02 });
        audio.sfx('land_heavy', { volume: 0.38 * Math.max(0.25, att), pitch: 0.85, pan, delay: 0.18 });
      } else if (d.phase === 'cape') {
        audio.sfx(audio.manifest?.sfx?.quest_done ? 'quest_done' : 'restore', { volume: 0.76, spread: 0, wet: 0.4 });
        synthCowbell({ freq: 587.3, volume: 0.25, pan: -0.2, delay: 0.12 });
        synthCowbell({ freq: 659.3, volume: 0.27, pan: 0.2, delay: 0.26 });
      } else if (d.phase === 'end') {
        synthMoo({ f0: 112, dur: 1.26, volume: 0.58, pan: -0.2, delay: 0.1, wet: 0.5 });
      }
    },
  };
}
