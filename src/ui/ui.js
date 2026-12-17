// Interface: title, HUD, conversation, the journey screens (map, journal, hero), pause,
// settings, credits and the ending. Plain DOM over the canvas; no framework.
// One idea runs through it: a string. Thin gold lines, a small diamond where a line begins or
// a thing is marked, and everything else left to the picture behind it.
import './ui.css';
import * as THREE from 'three';
import { TUNE } from '../game/player.js';
import creditsText from '../../CREDITS.md?raw';
import { NAMES, LEGS } from '../game/story.js';
import { CHARMS } from '../game/reliquaries.js';
import { DYES } from '../game/game.js';
import { QUESTS } from '../game/quests.js';
import { SKILLS } from '../game/game.js';
import { POOLS } from '../world/layout.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const cap = (s) => s.replace(/^the /, 'The ');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// The guide: what the cards say in passing, kept where it can be read again.
const GUIDE = [
  ['The blade', [
    ['Combo and heavy', 'Left mouse strikes, three cuts to a combo. Right mouse is the heavy blow: slower, and it cracks a warden\'s guard.'],
    ['Falling strike', 'Strike in the air and he turns and comes down blade first. The higher the fall, the harder it lands.'],
    ['Cadence', 'Blows landed without one taken build cadence in four steps. Each step puts more weight in the blade; one hit taken and it is lost.'],
    ['Riposte', 'A blow slipped at the last instant leaves an opening. Strike at once and the cut lands far harder.'],
    ['Struck back', 'A bolt met with the blade goes back at whoever stands nearest its line.'],
    ['The last note', 'A named Mute or a giant that is nearly spent can be ended at a stroke. Stand near and press E.'],
  ]],
  ['Staying alive', [
    ['The refrain', 'R hums the note you carry and it mends you. A few to a journey; they return at spires, bells, pylons and with lost notes.'],
    ['Dodge roll', 'Ctrl or C. For a moment in the middle of it nothing can touch you.'],
    ['Wards', 'A chorister throws a ward over one of its own. Break the singer and the ward goes with it.'],
    ['The toll', 'A Toller sends a ring out along the ground. Jump it, or roll through it as it reaches you.'],
    ['The Shade', 'It lets go of its shape and takes it up again at your back. When it vanishes, roll.'],
    ['The rush', 'A brute that cannot reach you draws a line on the ground and comes down it. Step off the line.'],
    ['Falling in a court', 'A court remembers the wave you reached. You come back to it, not to the beginning.'],
  ]],
  ['The Vale', [
    ['Spires', 'Clear a court, then strike its spire\'s notes: press E as each ring of light closes on the shaft.'],
    ['Strings of light', 'From any pylon the map can send you along the strings to a court that already sings.'],
    ['Bells', 'Each court beyond the water sleeps until its three bells have been rung, out on its mesa.'],
    ['Reliquaries and charms', 'One casket on every mesa, off the paths. What it held is worn from the Hero screen, two at a time.'],
    ['Chimes', 'Three small bells to a set. Strike them from the lowest voice to the highest.'],
    ['Song-crystals', 'Clusters of amber in the meadows. A cut breaks one open for what it held.'],
    ['Echoes', 'Once the Vale sings, a court will call its guard back at its spire: three harder waves, paid in resonance.'],
    ['Photo mode', 'H holds the world still and frees the camera. Click saves the picture.'],
  ]],
];
// What the journal has to say about each kind of Mute once one has been brought down.
const MUTE = [
  ['thrall', 'Thrall', 'The rank and file. It cuts once and, given the chance, again.'],
  ['hound', 'Hound', 'Circles before it lunges. Roll through it, not away.'],
  ['lancer', 'Lancer', 'Keeps its distance. Its bolt can be struck back at it.'],
  ['warden', 'Warden', 'Light blows ring off its wall of shards. A heavy one cracks it.'],
  ['chorister', 'Chorister', 'Marks the ground under you and wards its own. Break it first.'],
  ['seeker', 'Seeker', 'Flies straight at you and bursts. Cut it down, or be elsewhere.'],
  ['brute', 'Brute', 'Slow, until it lowers its head. Step off the line it draws.'],
  ['shade', 'Shade', 'It lets go of its shape and takes it up again behind you. When it vanishes, roll.'],
  ['toller', 'Toller', 'Its toll runs out along the ground as a ring. Jump it, or roll through it.'],
  ['colossus', 'The Unsung', 'It kept the silence of the Choir. Its second song is harder than its first.'],
  ['sovereign', 'The Stillness', 'It sat in the Crown since the fall. Three songs, each worse.'],
];
const KEYS = [
  ['Move', 'W A S D'], ['Look', 'Mouse'], ['Sprint', 'Shift'], ['Jump', 'Space'], ['Dodge roll', 'Ctrl or C'], ['Walk or run', 'X'],
  ['Strike', 'Left mouse'], ['Heavy strike', 'Right mouse'], ['Falling strike', 'Strike in the air'], ['Lock on', 'Q'], ['Refrain (mend yourself)', 'R'], ['Resonance pulse', 'F'],
  ['Speak, tune, ride', 'E'], ['Map', 'M'], ['Journal', 'J'], ['Zoom', 'Mouse wheel'], ['Photo mode', 'H'], ['Pause', 'Esc'],
];
const EMBLEM = '<svg class="emblem" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M11.2 50 A24 24 0 1 1 52.8 50"/><path d="M17.7 46.25 A16.5 16.5 0 1 1 46.3 46.25" opacity="0.75"/><path d="M24.2 42.5 A9 9 0 1 1 39.8 42.5" opacity="0.5"/><path d="M32 5 V59"/><path d="M32 33.4 L36.6 38 L32 42.6 L27.4 38 Z" fill="currentColor" stroke="none"/></svg>';
const UPS = { health: ['Life', 'How much he can take', '+20'], stamina: ['Breath', 'Running, rolling and striking', '+15'], blade: ['Edge', 'How hard the blade bites', '+12%'] };
const GIFT = { health: 'Life grows', stamina: 'Breath grows', blade: 'The edge is keener' };
const MAP_HALF = 1150, MAP_RES = 720;
const COMPASS = 150;       // pixels per radian of bearing

export class UI {
  constructor({ game, settings, apply, story = null }) {
    this.game = game; this.settings = settings; this.apply = apply; this.story = story;
    this.root = h(`<div id="ui">
      <div id="hud" class="screen">
        <div class="hurt"></div>
        <div class="compass"><div class="ticks"></div><b data-c="N">N</b><b data-c="E">E</b><b data-c="S">S</b><b data-c="W">W</b><i class="pin goal"></i><i class="pin side"></i><i class="pin relic"></i><div class="needle"></div></div>
        <div class="goal"><div class="main"><i></i><span></span></div><div class="quest"><b></b><span></span><em></em></div></div>
        <div class="boss"><div class="name"></div><div class="meter"><i class="ghost"></i><i class="fill"></i><div class="notches"></div></div></div>
        <div class="reticle"></div>
        <div class="bark"></div>
        <div class="foes">${'<div class="foe"><i></i></div>'.repeat(6)}</div>
        <div class="marker main"><i></i><span></span></div>
        <div class="marker side"><i></i><span></span></div>
        <div class="vitals">
          <div class="pulse"><i></i></div>
          <div class="bars">
            <div class="meter health"><i class="ghost"></i><i class="fill"></i></div>
            <div class="meter stamina"><i class="fill"></i></div>
            <div class="under"><div class="refrain"></div><div class="cadence"><i></i><i></i><i></i><i></i></div><div class="res"><i></i><span>0</span></div></div>
          </div>
        </div>
        <div class="prompt"><div class="key"><span></span></div><div class="text"></div></div>
        <div class="toast"><div class="big"></div><div class="rule"></div><div class="small"></div></div>
        <div class="card"><b></b><span></span></div>
        <div class="beat"><div class="cue"><i></i><b>E</b></div><div class="pips"></div><span>Strike the note as the ring closes</span></div>
        <div class="tally"></div>
        <div class="hints"></div>
        <div class="grab">Click to look around</div>
        <div class="fps"></div>
      </div>
      <div id="talk"><div class="who"><b></b><span></span></div><p></p><div class="next"><i></i><span>E</span></div></div>
      <div id="home" class="screen">
        <div class="block">
          ${EMBLEM}
          <h1>Unsung Vale</h1>
          <div class="rule"><i></i></div>
          <p class="sub">The valley has fallen silent. Wake its spires and let it sing again.</p>
          <div class="menu">
            <button class="primary" data-act="play"></button>
            <div class="stand" hidden></div>
            <button data-act="new" hidden>New journey</button>
            <button data-act="settings">Settings</button>
            <button data-act="credits">Credits</button>
          </div>
        </div>
        <div class="foot">Everything you see is generated by code.</div>
      </div>
      <div id="pause" class="screen side"><div class="panel">${EMBLEM}<h2>Paused</h2><div class="rule"><i></i></div><div class="menu">
        <button class="primary" data-act="resume">Resume</button><button data-act="photo">Photo mode</button><button data-act="unstuck">Return to the last safe place</button><button data-act="settings">Settings</button><button data-act="title">Return to title</button>
      </div></div></div>
      <div id="settings" class="screen side"><div class="panel wide"><h2>Settings</h2>
        <div class="tabs"><button data-tab="graphics" class="on">Graphics</button><button data-tab="controls">Controls</button><button data-tab="audio">Audio</button></div>
        <div class="tabbody"></div><button class="back" data-act="back">Back</button></div></div>
      <div id="credits" class="screen side"><div class="panel wide"><h2>Credits</h2><div class="rule"><i></i></div><div class="credits"></div><button class="back" data-act="back">Back</button></div></div>
      <div id="journey" class="screen">
        <div class="head">${EMBLEM}<div class="tabs"><button data-jtab="map">Map</button><button data-jtab="journal">Journal</button><button data-jtab="hero">Hero</button><button data-jtab="guide">Guide</button></div><button class="close" data-act="close">Close</button></div>
        <div class="jbody">
          <div class="pane map"><div class="chart"><canvas class="land"></canvas><canvas class="over"></canvas><div class="tip"></div></div><div class="legend"></div></div>
          <div class="pane journal"></div>
          <div class="pane hero"></div>
          <div class="pane guide"></div>
        </div>
      </div>
      <div id="ending" class="screen"><div>${EMBLEM}<h2>The Vale sings again</h2><div class="rule"><i></i></div><p>Every spire is tuned.</p><div class="stats"></div><p class="after">The Vale stays open. At its spire every court will wake an echo of its silence for you to answer, and there are notes, trials and reliquaries still out on the mesas.</p>
        <div class="menu"><button class="primary" data-act="continue">Keep exploring</button><button data-act="title">Return to title</button></div></div></div>
      <div id="story"><div class="bar top"></div><div class="bar bottom"></div><div class="caption"></div><div class="skip">Space to skip</div></div>
      <div id="photo"><b>Photo</b><span>W A S D</span>move<span>Space / Ctrl</span>up and down<span>Shift</span>faster<span>Wheel</span>field of view<span>Click</span>save<span>H</span>back</div>
      <div id="fade"></div>
    </div>`);
    document.body.appendChild(this.root);
    const $ = (s) => this.root.querySelector(s), $$ = (s) => [...this.root.querySelectorAll(s)];
    this.el = {
      home: $('#home'), hud: $('#hud'), pause: $('#pause'), settings: $('#settings'), credits: $('#credits'), ending: $('#ending'), journey: $('#journey'), fade: $('#fade'), story: $('#story'), caption: $('#story .caption'),
      health: $('.meter.health'), healthFill: $('.meter.health .fill'), healthGhost: $('.meter.health .ghost'), stamina: $('.meter.stamina'), staminaFill: $('.meter.stamina .fill'), res: $('#hud .res'), resText: $('#hud .res span'), pulse: $('#hud .pulse'),
      goal: $('#hud .goal .main span'), quest: $('#hud .goal .quest'), questTitle: $('#hud .quest b'), questText: $('#hud .quest span'), questCount: $('#hud .quest em'),
      prompt: $('#hud .prompt'), promptKey: $('#hud .prompt .key'), promptKeyText: $('#hud .prompt .key span'), promptText: $('#hud .prompt .text'),
      boss: $('#hud .boss'), bossName: $('#hud .boss .name'), bossBar: $('#hud .boss .fill'), bossGhost: $('#hud .boss .ghost'), bossNotches: $('#hud .boss .notches'),
      marker: $('#hud .marker.main'), markerText: $('#hud .marker.main span'), marker2: $('#hud .marker.side'), marker2Text: $('#hud .marker.side span'),
      reticle: $('#hud .reticle'), hurt: $('#hud .hurt'), toast: $('#hud .toast'), toastBig: $('#hud .toast .big'), toastSmall: $('#hud .toast .small'), card: $('#hud .card'), cardTitle: $('#hud .card b'), cardText: $('#hud .card span'),
      hints: $('#hud .hints'), fps: $('#hud .fps'), grab: $('#hud .grab'), tally: $('#hud .tally'), beat: $('#hud .beat'), beatCue: $('#hud .beat .cue'), beatRing: $('#hud .beat .cue i'), beatPips: $('#hud .beat .pips'),
      foes: $$('#hud .foe'), bark: $('#hud .bark'), refrain: $('#hud .refrain'), cadence: $('#hud .cadence'),
      compass: $('#hud .compass'), ticks: $('#hud .compass .ticks'), card4: $$('#hud .compass b'), pinGoal: $('#hud .compass .pin.goal'), pinSide: $('#hud .compass .pin.side'), pinRelic: $('#hud .compass .pin.relic'),
      talk: $('#talk'), talkName: $('#talk .who b'), talkRole: $('#talk .who span'), talkText: $('#talk p'), talkNext: $('#talk .next'),
      tabBody: $('#settings .tabbody'), play: $('[data-act="play"]'), newGame: $('[data-act="new"]'),
      land: $('#journey .land'), over: $('#journey .over'), chart: $('#journey .chart'), tip: $('#journey .tip'), legend: $('#journey .legend'), journal: $('#journey .pane.journal'), hero: $('#journey .pane.hero'), stats: $('#ending .stats'),
    };
    this._hints([...KEYS.slice(0, 6)]);
    this._renderCredits();
    this.tab = 'graphics'; this.returnTo = 'home'; this.jtab = 'map';
    this._fpsAcc = 0; this._fpsN = 0; this._v = new THREE.Vector3(); this._slow = 0;

    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (e.detail > 0) b.blur();
      this.onSound?.('ui_click');
      const act = b.dataset.act, tab = b.dataset.tab;
      if (tab) { this.tab = tab; this._renderSettings(); return; }
      if (b.dataset.jtab) { this._journey(b.dataset.jtab); return; }
      if (b.dataset.set) { this._set(b.dataset.set, b.dataset.val); return; }
      if (b.dataset.dye) { if (game.setDye(b.dataset.dye)) this.onSound?.('item'); this._renderHero(); return; }
      if (b.dataset.charm) { if (game.reliquaries.toggle(b.dataset.charm)) this.onSound?.('item'); this._renderHero(); return; }
      if (b.dataset.buy) { if (game.buy(b.dataset.buy)) this.onSound?.('upgrade'); this._renderHero(); return; }
      if (act === 'play') this._begin();
      if (act === 'new') { if (confirm('Start over? Everything you have done in the Vale will be forgotten.')) game.resetProgress(); }
      if (act === 'resume') game.resume();
      if (act === 'unstuck') { game.resume(); game.unstuck(); }
      if (act === 'photo') { game.resume(); game.photo(true); }
      if (act === 'close') game.closeMenu();
      if (act === 'settings') { this.returnTo = game.state === 'paused' ? 'pause' : 'home'; this._renderSettings(); this.show('settings'); }
      if (act === 'credits') { this.returnTo = 'home'; this.show('credits'); }
      if (act === 'back') this.show(this.returnTo);
      if (act === 'title') { this._fadeThen(() => { game.toHome(); }); }
      if (act === 'continue') { this.el.ending.classList.remove('on'); game.start(); }
    });
    this.root.addEventListener('mouseover', (e) => { if (e.target.closest('button')) this.onSound?.('ui_hover'); });
    this.root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.type === 'range') { this.settings.set(t.dataset.key, Number(t.value)); t.nextElementSibling.textContent = this._fmt(t.dataset.key, Number(t.value)); this.apply(); }
    });
    // The map: point at a court to read it, click one to ride there from a pylon.
    this.el.chart.addEventListener('mousemove', (e) => this._mapHover(e));
    this.el.chart.addEventListener('mouseleave', () => { this._hover = null; this.el.tip.classList.remove('on'); });
    this.el.chart.addEventListener('click', () => { const c = this._hover; if (c?.ride) { this.onSound?.('ui_open'); game.closeMenu(); game.strings.rideTo(c.id); } });

    // Text and lines are a touch larger on tall screens, so they read from the same distance.
    const fit = () => document.documentElement.style.setProperty('--s', Math.max(1, Math.min(1.5, innerHeight / 960)).toFixed(3));
    fit(); window.addEventListener('resize', fit);
    game.on((type, d) => this._onGame(type, d));
    // Any key or click moves past the opening.
    const skip = (e) => { if (game.state === 'intro' && (e.type === 'mousedown' || ['Space', 'Enter', 'Escape'].includes(e.code))) this.story?.skip(); };
    window.addEventListener('keydown', skip); window.addEventListener('mousedown', skip);
    this.el.goal.textContent = game.objective;
  }

  setLoading() {}
  hideLoading() { this.show('home'); }

  show(name) {
    for (const k of ['home', 'pause', 'settings', 'credits', 'journey']) this.el[k].classList.toggle('on', k === name);
    this.el.hud.classList.toggle('on', name === 'hud' || name === 'pause');
    if (name === 'home') { this.el.play.textContent = this.game.hasSave ? 'Continue' : 'Begin'; { const g = this.game, n = g.spires.filter((s) => s.tuned).length, st = this.root.querySelector('#home .stand'); st.textContent = g.hasSave ? `${n === g.spires.length ? 'Every spire sings' : `${n} of ${g.spires.length} spires sing`}  ·  ${this._time(g.playTime ?? 0)} in the Vale  ·  ${g.completion}%` : ''; st.hidden = !g.hasSave; } this.el.newGame.hidden = !this.game.hasSave; this.el.ending.classList.remove('on'); }
  }

  _fadeThen(fn) { this.el.fade.classList.add('on'); setTimeout(() => { fn(); this.el.fade.classList.remove('on'); }, 650); }
  _hints(list) { this.el.hints.innerHTML = list.map(([a, k]) => `<b>${k}</b><span>${a}</span>`).join(''); }
  _showHints(ms) { this.el.hints.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => this.el.hints.classList.remove('on'), ms); }

  _begin() {
    this.onSound?.('ui_open');
    this.game.input.lockPointer();          // must happen inside the click to be allowed
    const fresh = this.story && !this.game.hasSave && !this.game.introSeen;
    this._fadeThen(() => {
      if (fresh) { this.story.begin(); return; }
      this.game.respawnAtCheckpoint();
      this.game.start();
    });
  }

  _onGame(type, d) {
    const el = this.el, g = this.game;
    if (type === 'state') {
      this.root.querySelector('#photo').classList.toggle('on', d.state === 'photo');
      if (d.state === 'photo') { this.show('none'); const ph = this.root.querySelector('#photo'); ph.classList.remove('dim'); clearTimeout(this._phT); this._phT = setTimeout(() => ph.classList.add('dim'), 6000); }
      else if (d.state === 'playing') this.show('hud'); else if (d.state === 'paused') this.show('pause'); else if (d.state === 'home') this.show('home'); else if (d.state === 'intro') this.show('none');
      else if (d.state === 'ending') { this.show('none'); g.input.enabled = false; g.input.unlockPointer(); this._renderEnding(); el.ending.classList.add('on'); }
      else if (d.state === 'menu') { this.show('journey'); this.atBench = d.menu === 'bench'; this.bench = this.atBench || !!g.metPeople?.includes('odo'); this._journey(d.menu === 'map' ? 'map' : d.menu === 'journal' ? 'journal' : 'hero'); this.onSound?.(d.menu === 'map' ? 'map_open' : 'ui_open'); }
      el.story.classList.toggle('cine', d.state === 'intro');
      // The keys are shown once, when play first begins.
      if (d.state === 'playing' && !this._hinted) { this._hinted = true; this._showHints(14000); }
    }
    if (type === 'caption') {
      clearTimeout(this._capT);
      if (d.text) { const show = () => { el.caption.textContent = d.text; el.caption.classList.add('on'); }; if (el.caption.classList.contains('on')) { el.caption.classList.remove('on'); this._capT = setTimeout(show, 450); } else show(); }
      else el.caption.classList.remove('on');
    }
    if (type === 'fade') el.fade.classList.toggle('on', !!d.on);
    if (type === 'dialogue') {
      if (d.phase === 'close') { el.talk.classList.remove('on'); el.story.classList.remove('talk'); el.hud.classList.remove('quiet'); return; }
      el.story.classList.add('talk'); el.hud.classList.add('quiet');
      el.talkName.textContent = d.name; el.talkRole.textContent = d.role;
      // Each line comes up fresh.
      el.talkText.classList.remove('in'); void el.talkText.offsetWidth; el.talkText.textContent = d.text; el.talkText.classList.add('in');
      el.talkNext.classList.toggle('last', !!d.last);
      el.talk.classList.add('on');
      if (d.phase === 'line') this.onSound?.('talk');
    }
    if (type === 'wave') this.toast(d.text);
    if (type === 'recall') {
      if (d.phase === 'begin') this.toast(`Echo of ${d.name}`, 'Three waves, as it was, and worse');
      if (d.phase === 'wave') this.toast(d.index === 2 ? 'Last wave' : 'Second wave');
      if (d.phase === 'lost') this.toast('The echo fades', 'The court will remember again');
      if (d.phase === 'done') this.toast('The echo is answered', `${d.xp} resonance  ·  ${d.count} of ${d.total} courts`);
    }
    if (type === 'bell') this.toast(d.done ? `${cap(NAMES[d.id])} answers` : 'A bell rings', `${d.count} of ${d.total}`);
    if (type === 'tuning') {
      if (d.phase === 'begin') { el.beat.classList.add('on'); el.beatPips.innerHTML = '<i></i>'.repeat(d.total); el.hud.classList.add('quiet'); }
      if (d.phase === 'beat') { el.beatRing.style.animation = 'none'; void el.beatRing.offsetWidth; el.beatRing.style.animation = `beat ${d.period}s linear forwards`; el.beatCue.classList.remove('good', 'miss'); }
      if (d.phase === 'result') { el.beatCue.classList.add(d.ok ? 'good' : 'miss'); el.beatRing.style.animation = 'none'; [...el.beatPips.children].forEach((x, i) => x.classList.toggle('on', i < d.beat)); }
      if (d.phase === 'finale') el.beat.classList.remove('on');
      if (d.phase === 'end') { el.beat.classList.remove('on'); el.hud.classList.remove('quiet'); if (this._skill) { const s = this._skill; this._skill = null; this.card(s.name, s.how); } }
    }
    if (type === 'skill') this._skill = d;
    if (type === 'note') { el.tally.textContent = `Lost notes ${d.count} / ${d.total}`; el.tally.classList.add('on'); clearTimeout(this._tallyT); this._tallyT = setTimeout(() => el.tally.classList.remove('on'), 3200); }
    if (type === 'objective') { el.goal.textContent = d.text; el.goal.parentElement.classList.remove('new'); void el.goal.offsetWidth; el.goal.parentElement.classList.add('new'); }
    if (type === 'enemy' && d.type === 'wake' && !this._fightHint) {
      this._fightHint = true;
      this._hints([['Strike', 'Left mouse'], ['Heavy strike', 'Right mouse'], ['Falling strike', 'Strike in the air'], ['Dodge roll', 'Ctrl or C'], ['Refrain', 'R'], ['Lock on', 'Q']]);
      this._showHints(12000);
    }
    if (type === 'boss') {
      el.boss.classList.remove('cow', 'won');
      el.boss.classList.toggle('on', !!d.enemy);
      if (d.enemy) { el.bossName.textContent = d.enemy.def.name; const n = d.enemy.def.phases ?? 1; el.bossNotches.innerHTML = Array.from({ length: n - 1 }, (_, i) => `<i style="left:${(((i + 1) / n) * 100).toFixed(1)}%"></i>`).join(''); }
    }
    if (type === 'cow') {
      if (d.phase === 'begin') {
        this.toast('Secret Cow Level', 'Cull fifty cows before three minutes pass');
        if (!g.boss) {
          el.boss.classList.add('on', 'cow'); el.boss.classList.remove('won');
          el.bossNotches.innerHTML = [20, 40, 60, 80].map((pct) => `<i style="left:${pct}%"></i>`).join('');
        }
        this._slow = 0;
      }
      if (d.phase === 'slain') this._slow = 0;
      if (d.phase === 'cape') this.toast('Cow Slayer!', d.firstUnlock ? 'A new cape awaits under Hero (J)' : 'Fifty cattle culled once more');
      if (d.phase === 'end') {
        if (!g.boss) el.boss.classList.remove('on', 'cow', 'won');
        this.toast('The herd vanishes', `${d.slain} ${d.slain === 1 ? 'cow' : 'cows'} culled${d.wonCape ? '  ·  Cow Slayer!' : ''}`);
        this._slow = 0;
      }
    }
    if (type === 'tuned') this.toast(`${cap(NAMES[d.spire.id] ?? 'The spire')} sings`, `${g.spires.filter((s) => s.tuned).length} of ${g.spires.length} voices`);
    if (type === 'quest') {
      if (d.phase === 'start') { this.toast(d.title, d.text); this.onSound?.('quest_start'); }
      if (d.phase === 'ready') this.toast(d.title, d.text);
      if (d.phase === 'done') { this.toast(d.title, [GIFT[d.reward?.up], d.reward?.xp ? `${d.reward.xp} resonance` : null].filter(Boolean).join('  ·  ')); this.onSound?.('quest_done'); }
      if (d.phase === 'item') { el.quest.classList.remove('tick'); void el.quest.offsetWidth; el.quest.classList.add('tick'); }
    }
    if (type === 'charm' && d.phase === 'found') { this.toast(d.name, d.what); if (!this._charmHint) { this._charmHint = true; this.card('Charms', 'What a reliquary held is yours to wear: two at a time, chosen under Hero (J). There is one on every mesa.'); } }
    if (type === 'trial') {
      if (d.phase === 'begin') this.toast(d.name, d.kind === 'run' ? 'Run the gates before the count is out' : d.kind === 'return' ? 'Strike five of their bolts back at them' : 'Three waves. Stay near the ring');
      if (d.phase === 'wave') this.toast(d.index === d.total - 1 ? 'Last wave' : 'Second wave');
      if (d.phase === 'fail') this.toast('The trial is lost', 'The ring will wait');
      if (d.phase === 'done') this.toast(`${d.name} is won`, d.reward ? [GIFT[d.reward.up], `${d.reward.xp} resonance`].join('  ·  ') : null);
    }
    if (type === 'map' && d.phase === 'given') setTimeout(() => this.card('The map', 'M opens it. J opens the journal.'), 800);
    if (type === 'people' && d.type === 'wake') { clearTimeout(this._wakeT); const n = (this._wakeN = (this._wakeN ?? 0) + 1); this._wakeT = setTimeout(() => { this._wakeN = 0; this.card(n > 1 ? 'The court wakes' : `${d.name} wakes`, n > 1 ? `${n} people here can speak again.` : 'Someone at this court can speak again.'); }, 9500); }
    if (type === 'hit' && d.enemy) (this._hit ??= new Map()).set(d.enemy, performance.now());
    if (type === 'hint') this.card(d.title, d.text);
    if (type === 'geode') { if (d.refrain) { el.refrain.classList.remove('gain'); void el.refrain.offsetWidth; el.refrain.classList.add('gain'); } if (!this._geoHint) { this._geoHint = true; this.card('Song-crystals', 'The old song grew into amber where it pooled. Break a cluster open and what it held is yours.'); } }
    if (type === 'chime' && d.phase === 'done') { this.toast('The chimes answer', `${d.xp} resonance  ·  ${d.count} of ${d.total} sets`); setTimeout(() => this.card('What the chimes kept', d.line), 2600); }
    if (type === 'finisher' && d.phase === 'end') this.toast('The last note', d.enemy.def.name);
    if (type === 'bark') { if (d.off) { el.bark.classList.remove('on'); this._bark = null; } else { el.bark.textContent = d.text; el.bark.classList.add('on'); this._bark = d.n; } }
    if (type === 'opening' && !this._ripHint) { this._ripHint = true; this.card('Riposte', 'A blow slipped at the last instant leaves an opening. Strike at once and the cut lands far harder.'); }
    if (type === 'photo') { const f = this.el.fade; f.classList.add('flash'); setTimeout(() => f.classList.remove('flash'), 90); this.onSound?.('ui_click'); }
    if (type === 'cadence') {
      const c = el.cadence;
      c.dataset.lv = d.level; c.classList.toggle('on', d.level > 0); c.classList.toggle('full', d.level === 4);
      c.classList.remove('up', 'broke'); void c.offsetWidth; if (d.up) c.classList.add('up'); if (d.broke) c.classList.add('broke');
      if (d.up && !this._cadHint) { this._cadHint = true; this.card('Cadence', 'Blow after blow without being struck, the blade finds its time and cuts deeper. One hit taken and it is lost.'); }
    }
    if (type === 'rest') { el.refrain.classList.remove('gain'); void el.refrain.offsetWidth; el.refrain.classList.add('gain'); }
    if (type === 'xp') { el.res.classList.remove('gain'); void el.res.offsetWidth; el.res.classList.add('gain'); }
    if (type === 'player' && d.type === 'death' && !g.cine) this.toast('The note falters', 'You will wake at the last safe place');
    if (type === 'player' && d.type === 'hurt') { el.hurt.style.transition = 'none'; el.hurt.style.opacity = '1'; requestAnimationFrame(() => { el.hurt.style.transition = ''; el.hurt.style.opacity = '0'; }); el.health.classList.remove('hit'); void el.health.offsetWidth; el.health.classList.add('hit'); }
    if (type === 'echo') { el.hud.classList.add('echo'); setTimeout(() => el.hud.classList.remove('echo'), 1500); }

  }

  // A line across the middle of the view: something has happened.
  toast(text, small = null) {
    const el = this.el;
    el.toast.classList.remove('on'); void el.toast.offsetWidth;
    el.toastBig.textContent = text; el.toastSmall.textContent = small ?? ''; el.toast.classList.toggle('two', !!small);
    el.toast.classList.add('on');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => el.toast.classList.remove('on'), 4600);
  }
  // A quieter note low on the screen: something learned or given.
  card(title, text) {
    const el = this.el;
    el.cardTitle.textContent = title; el.cardText.textContent = text; el.card.classList.add('on');
    clearTimeout(this._cardT); this._cardT = setTimeout(() => el.card.classList.remove('on'), 9000);
  }

  // Per-frame HUD refresh.
  // A gamepad in the menus: the stick or the cross moves from one control to the next, A
  // presses it, B closes a screen that lies over the game. Left and right move a slider.
  _padMenu() {
    const pad = navigator.getGamepads?.().find((q) => q && q.connected && q.mapping === 'standard');
    if (!pad) return;
    const B = pad.buttons, ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0, on = (i) => !!B[i]?.pressed;
    const dir = on(12) || ay < -0.6 ? 'up' : on(13) || ay > 0.6 ? 'down' : on(14) || ax < -0.6 ? 'left' : on(15) || ax > 0.6 ? 'right' : null;
    const now = { dir, a: on(0), b: on(1) }, was = this._padWas ?? {};
    this._padWas = now;
    if (!now.dir && !now.a && !now.b && this._padKeep == null) return;
    const list = [...this.root.querySelectorAll('button, input, select')].filter((q) => q.offsetParent !== null && !q.disabled && q.closest('.screen')?.classList.contains('on') !== false);
    if (!list.length) return;
    let cur = list.includes(document.activeElement) ? document.activeElement : null;
    // A press that redrew the screen took the control it was on with it: back to its place.
    if (!cur && this._padKeep != null) { cur = list[Math.min(this._padKeep, list.length - 1)]; cur.focus(); }
    this._padKeep = null;
    if (now.dir && now.dir !== was.dir) {
      this.root.classList.add('pad');
      if (!cur) { list[0].focus(); return; }
      const side = now.dir === 'left' || now.dir === 'right', step = now.dir === 'left' || now.dir === 'up' ? -1 : 1;
      if (side && cur.type === 'range') { this._padKeep = list.indexOf(cur); if (step < 0) cur.stepDown(); else cur.stepUp(); cur.dispatchEvent(new Event('input', { bubbles: true })); return; }
      const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let best = null, bd = 1e9;
      for (const q of list) {
        if (q === cur) continue;
        const s = q.getBoundingClientRect(), dx = s.left + s.width / 2 - cx, dy = s.top + s.height / 2 - cy;
        const along = (side ? dx : dy) * step, across = Math.abs(side ? dy : dx);
        if (along < 4) continue;
        const d = along + across * 2.5;
        if (d < bd) { bd = d; best = q; }
      }
      best?.focus();
    }
    if (now.a && !was.a && cur) { this._padKeep = list.indexOf(cur); cur.click(); }
    if (now.b && !was.b && this.game.state === 'menu') this.game.closeMenu();
  }

  update(dt) {
    const g = this.game, p = g.player, el = this.el;
    if (g.state === 'menu' && this.jtab === 'map') this._drawMap();
    if (g.state !== 'playing') { el.prompt.classList.remove('on'); if (!g.cine) this._padMenu(); return; }
    g.playTime = (g.playTime ?? 0) + dt;
    // Life and breath: strings that grow longer with every gift.
    el.health.style.width = `${200 + (p.healthMax - TUNE.healthMax) * 1.5}px`; el.stamina.style.width = `${160 + (p.staminaMax - TUNE.staminaMax) * 1.5}px`;
    const hk = p.health / p.healthMax;
    el.healthFill.style.transform = `scaleX(${hk})`; el.healthGhost.style.transform = `scaleX(${hk})`;
    el.staminaFill.style.transform = `scaleX(${p.stamina / p.staminaMax})`;
    el.health.classList.toggle('low', hk < 0.3);
    el.resText.textContent = g.xp;
    // Refrains left: one small diamond each.
    { const key = p.refrains + '/' + p.refrainMax; if (key !== this._ref) { this._ref = key; el.refrain.innerHTML = Array.from({ length: p.refrainMax }, (_, i) => `<i class="${i < p.refrains ? 'on' : ''}"></i>`).join(''); } }
    if (hk < 0.5 && p.refrains > 0 && !this._healHint) { this._healHint = true; this.card('The refrain', 'R: hum the note you carry and it mends you. Refrains return at spires, bells, pylons and with lost notes.'); }
    const hasPulse = p.skills.has('pulse'), pr = 1 - p.pulseTimer / (p.skills.has('surge') ? 6 : TUNE.pulseCooldown);
    el.pulse.classList.toggle('have', hasPulse); el.pulse.style.setProperty('--p', Math.max(0, Math.min(1, pr)).toFixed(3)); el.pulse.classList.toggle('ready', hasPulse && pr >= 1);
    // Without the pointer captured the mouse cannot turn the view: say how to get it back.
    el.grab.classList.toggle('on', !g.input.locked && !g.input.usingPad && !g.cine);
    const lowHealth = hk < 0.3 ? 0.55 * (1 - hk / 0.3) : 0;
    if (!el.hurt.style.transition) el.hurt.style.opacity = String(lowHealth);
    if (!g.boss && g.cows?.active) {
      const cw = g.cows, won = cw.slain >= cw.goal, sec = Math.max(0, Math.ceil(cw.left));
      const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, '0');
      const label = won ? `Cow Slayer!  ·  ${cw.slain} culled  ·  ${mm}:${ss}` : `Secret Cow Level  ·  ${cw.slain} / ${cw.goal}  ·  ${mm}:${ss}`;
      if (!el.boss.classList.contains('cow')) {
        el.boss.classList.add('on', 'cow');
        el.bossNotches.innerHTML = [20, 40, 60, 80].map((pct) => `<i style="left:${pct}%"></i>`).join('');
      }
      el.boss.classList.toggle('won', won);
      if (el.bossName.textContent !== label) el.bossName.textContent = label;
      const k = Math.max(0, Math.min(1, cw.slain / cw.goal));
      el.bossBar.style.transform = `scaleX(${k.toFixed(3)})`;
      el.bossGhost.style.transform = `scaleX(${k.toFixed(3)})`;
    } else if (!g.boss && el.boss.classList.contains('cow')) {
      el.boss.classList.remove('on', 'cow', 'won');
    }
    if (g.prompt) {
      el.prompt.classList.add('on'); el.promptKeyText.textContent = g.input.usingPad ? 'Y' : g.prompt.key;
      if (el.promptText.textContent !== g.prompt.text) el.promptText.textContent = g.prompt.text;
    } else el.prompt.classList.remove('on');
    if (g.boss) { const k = Math.max(0, g.boss.hp / g.boss.def.hp); el.bossBar.style.transform = `scaleX(${k})`; el.bossGhost.style.transform = `scaleX(${k})`; }
    const t = p.lockTarget;
    if (t) {
      const v = this._v.set(t.pos.x, t.pos.y + t.def.core, t.pos.z).project(g.pipe.camera);
      el.reticle.classList.toggle('on', v.z < 1);
      el.reticle.style.left = `${(v.x * 0.5 + 0.5) * 100}%`; el.reticle.style.top = `${(-v.y * 0.5 + 0.5) * 100}%`;
    } else el.reticle.classList.remove('on');

    // A word in passing floats over whoever said it.
    if (this._bark) {
      const n = this._bark, v = this._v.set(n.x, n.y + 1.95 * n.def.h, n.z).project(g.pipe.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) el.bark.style.opacity = '0';
      else { el.bark.style.opacity = ''; el.bark.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`; }
    }
    // A hairline of health over whatever he has just struck, or has locked on to.
    {
      const now = performance.now(), cam = g.pipe.camera, hit = (this._hit ??= new Map());
      let n = 0;
      for (const [e, at] of hit) if (!e.alive || now - at > 3200) hit.delete(e);
      const show = [...hit.keys()]; if (p.lockTarget && !show.includes(p.lockTarget)) show.push(p.lockTarget);
      for (const e of show) {
        if (n >= el.foes.length || e === g.boss || !e.alive) continue;
        const v = this._v.set(e.pos.x, e.pos.y + e.def.core * 1.75 + 0.55, e.pos.z).project(cam);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
        const node = el.foes[n++];
        node.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -50%)`;
        node.firstChild.style.transform = `scaleX(${Math.max(0, e.hp / e.def.hp).toFixed(3)})`;
        node.classList.add('on'); node.classList.toggle('elite', !!e.elite || e.tint > 0);
      }
      for (; n < el.foes.length; n++) el.foes[n].classList.remove('on');
    }
    el.stamina.classList.toggle('out', p.stamina < 9);
    // The side goal: a trial under way, else the nearest quest.
    this._slow -= dt;
    if (this._slow <= 0) {
      this._slow = 0.25;
      const tr = (this._tr = g.tracker());
      el.quest.classList.toggle('on', !!tr);
      if (tr) { el.questTitle.textContent = tr.title; el.questText.textContent = tr.text; el.questCount.textContent = tr.count ?? ''; el.quest.classList.toggle('urgent', !!tr.urgent); }
      else {
        // Waves at a court are counted here too.
        const next = g.spires.find((s) => !s.tuned), w = next && Math.hypot(next.x - p.pos.x, next.z - p.pos.z) < 60 ? g.encounters.progress(next.id) : null;
        if (w && !g.encounters.cleared(next.id)) { el.quest.classList.add('on'); el.questTitle.textContent = cap(NAMES[next.id]); el.questText.textContent = 'Stand against the waves'; el.questCount.textContent = `${w[0]} / ${w[1]}`; }
      }
      // Places come onto the map as they are seen.
      const seen = (g.seenPlaces ??= []);
      for (const tl of g.trials.list) if (!seen.includes(tl.def.id) && Math.hypot(tl.x - p.pos.x, tl.z - p.pos.z) < 110) seen.push(tl.def.id);
      for (const c of g.chimes.list) if (!seen.includes('chime:' + c.id) && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 70) seen.push('chime:' + c.id);
    } else if (this._tr?.count && (g.trials.run || g.cows?.active)) {
      const tr = g.tracker();
      el.questText.textContent = tr?.text ?? '';
      el.questCount.textContent = tr?.count ?? '';
    }

    this._marker(el.marker, el.markerText, g.marker, g.marker?.way ? 6 : 14);
    this._marker(el.marker2, el.marker2Text, this._tr?.mark ?? null, 4);
    this._compass();
    if (this.settings.get('showFps')) {
      this._fpsAcc += dt; this._fpsN++;
      if (this._fpsAcc > 0.5) { el.fps.textContent = `${Math.round(this._fpsN / this._fpsAcc)} fps · ${Math.round(g.pipe.renderScale * 100)}%`; this._fpsAcc = 0; this._fpsN = 0; }
    } else if (el.fps.textContent) el.fps.textContent = '';
  }

  // A marker in the world, held at the edge of the view when what it marks is out of sight.
  _marker(node, text, m, hide) {
    const g = this.game, p = g.player;
    if (!m) { node.classList.remove('on'); return; }
    const cam = g.pipe.camera, v = this._v.set(m.x, m.y, m.z), dist = Math.hypot(m.x - p.pos.x, m.z - p.pos.z);
    v.project(cam);
    const focused = v.z < 1 && Math.hypot(v.x, v.y) < 0.22;
    let x = v.x, y = v.y;
    if (v.z > 1) { x = -x; y = -1; }
    const k = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.86, 1);
    x /= k; y /= k;
    node.style.transform = `translate(${((x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -50%)`;
    const label = `${m.name} · ${Math.round(dist)} m`;
    if (text.textContent !== label) text.textContent = label;
    node.classList.toggle('focus', focused); node.classList.toggle('edge', k > 1);
    node.classList.toggle('on', dist > hide);
  }

  // The strip at the top: which way the view faces, and where the goals lie.
  _compass() {
    const g = this.game, el = this.el, yaw = g.rig.yaw, p = g.player.pos, half = 210;
    el.ticks.style.backgroundPositionX = `${(half + yaw * COMPASS).toFixed(1)}px`;
    // North is toward -z, east toward +x; a bearing to the left of the view sits left of centre.
    const bear = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
    for (const b of el.card4) { const d = wrap(bear[b.dataset.c] - yaw); b.style.transform = `translateX(${(-d * COMPASS).toFixed(1)}px)`; b.style.opacity = Math.abs(d * COMPASS) < half - 14 ? '1' : '0'; }
    const pin = (node, m) => {
      if (!m) { node.style.opacity = '0'; return; }
      const d = wrap(Math.atan2(m.x - p.x, m.z - p.z) - yaw), x = Math.max(-half + 8, Math.min(half - 8, -d * COMPASS));
      node.style.transform = `translateX(${x.toFixed(1)}px) rotate(45deg)`; node.style.opacity = '1';
    };
    pin(el.pinGoal, g.marker); pin(el.pinSide, this._tr?.mark ?? null);
    // A reliquary he has been told of, when it is near: a small open square on the strip.
    { const R = g.reliquaries; let rel = null, bd = 130; for (const r of R.list) { if (!R.known(r)) continue; const d = Math.hypot(r.x - p.x, r.z - p.z); if (d < bd) { bd = d; rel = r; } }
      if (!rel) el.pinRelic.style.opacity = '0';
      else { const d = wrap(Math.atan2(rel.x - p.x, rel.z - p.z) - yaw), x = Math.max(-112, Math.min(112, -d * COMPASS)); el.pinRelic.style.transform = `translateX(${x.toFixed(1)}px)`; el.pinRelic.style.opacity = '1'; } }
  }

  // --- the journey screens: map, journal, hero ---
  _journey(tab) {
    // Until the mapmaker has handed one over there is no map to open.
    const mapTab = this.root.querySelector('#journey [data-jtab="map"]'); mapTab.hidden = !this.game.hasMap;
    if (tab === 'map' && !this.game.hasMap) tab = 'journal';
    this.jtab = tab;
    this.root.querySelectorAll('#journey .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.jtab === tab));
    this.root.querySelectorAll('#journey .pane').forEach((n) => n.classList.toggle('on', n.classList.contains(tab)));
    if (tab === 'map') { this._bakeMap(); this._renderLegend(); }
    if (tab === 'journal') this._renderJournal();
    if (tab === 'hero') this._renderHero();
    if (tab === 'guide') this.root.querySelector('#journey .pane.guide').innerHTML = GUIDE.map(([head, rows]) => `<div class="col"><h3>${head}</h3>${rows.map(([t, x]) => `<div class="sk on guide"><i></i><div><b>${t}</b><span>${x}</span></div></div>`).join('')}</div>`).join('');
  }

  // The land from above, drawn once in the inks of an old chart: dark water, pale mesa
  // tops, lines where the height steps.
  _bakeMap() {
    if (this._baked) return;
    this._baked = true;
    const c = this.el.land, N = MAP_RES, T = this.game.terrain;
    c.width = c.height = N; this.el.over.width = this.el.over.height = N;
    const ctx = c.getContext('2d'), img = ctx.createImageData(N, N), d = img.data, H = new Float32Array((N + 1) * (N + 1));
    const m = (2 * MAP_HALF) / N;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = T.heightAt(-MAP_HALF + i * m, -MAP_HALF + j * m);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const hh = H[j * (N + 1) + i], hx = H[j * (N + 1) + i + 1] - hh, hz = H[(j + 1) * (N + 1) + i] - hh, o = (j * N + i) * 4;
      let r, g, b;
      if (hh < 0) { const k = Math.max(0, 1 + hh / 30); r = 13 + 9 * k; g = 19 + 13 * k; b = 27 + 17 * k; }
      else {
        const t = Math.min(1, hh / 280), slope = Math.hypot(hx, hz) / m;
        const lit = Math.max(0.55, Math.min(1.35, 1 + (-hx - hz) / m * 0.22));
        r = (40 + 58 * t) * lit; g = (46 + 54 * t) * lit; b = (54 + 44 * t) * lit;
        if (slope > 1.1) { const k = Math.min(1, (slope - 1.1) / 1.6) * 0.55; r *= 1 - k; g *= 1 - k; b *= 1 - k; }
        // A line wherever the height crosses forty metres.
        if (Math.floor(hh / 40) !== Math.floor((hh + hx) / 40) || Math.floor(hh / 40) !== Math.floor((hh + hz) / 40)) { r += 20; g += 18; b += 12; }
      }
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // The pools on the mesa tops.
    ctx.fillStyle = '#16212d';
    for (const pl of POOLS) { ctx.beginPath(); ctx.arc(...this._xy(pl.x, pl.z), (pl.r / m) * 0.92, 0, 6.283); ctx.fill(); }
    // A soft edge, as if the sheet ended there.
    const vg = ctx.createRadialGradient(N / 2, N / 2, N * 0.38, N / 2, N / 2, N * 0.72);
    vg.addColorStop(0, 'rgba(10,12,16,0)'); vg.addColorStop(1, 'rgba(10,12,16,0.92)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, N, N);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1; ctx.font = '500 13px "Jost Variable", sans-serif'; ctx.textAlign = 'center';
    { const x = N - 44, y = 58; ctx.beginPath(); ctx.moveTo(x, y + 20); ctx.lineTo(x, y - 14); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y - 22); ctx.lineTo(x + 5, y - 12); ctx.lineTo(x, y - 15); ctx.lineTo(x - 5, y - 12); ctx.closePath(); ctx.fill(); ctx.fillText('N', x, y + 36); }
    { const w = (500 / (2 * MAP_HALF)) * N, x = 34, y = N - 34; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y - 4); ctx.stroke(); ctx.textAlign = 'left'; ctx.fillText('500 m', x + w + 10, y + 4); }
  }
  _xy(x, z) { const k = MAP_RES / (2 * MAP_HALF); return [(x + MAP_HALF) * k, (z + MAP_HALF) * k]; }

  // Everything on the map that changes: roads, strings, courts, people, goals, the hero.
  _places() {
    const g = this.game, at = g.strings.at();
    const out = [{ id: 'dawn', name: cap(NAMES.dawn), x: -512, z: -70, tuned: true }];
    for (const s of g.spires) out.push({ id: s.id, name: cap(NAMES[s.id]), x: s.x, z: s.z, tuned: s.tuned });
    for (const c of out) c.ride = !!(at && at.id !== c.id && g.strings.route(at.id, c.id));
    return out;
  }
  _drawMap() {
    const g = this.game, c = this.el.over, ctx = c.getContext('2d'), N = MAP_RES, t = performance.now() / 1000, gold = '#e7c27d';
    ctx.clearRect(0, 0, N, N);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // The paths of the inner Vale.
    ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 1.1; ctx.setLineDash([3, 4]);
    for (const leg of Object.values(LEGS)) { ctx.beginPath(); leg.forEach(([x, z], i) => { const [a, b] = this._xy(x, z); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.stroke(); }
    ctx.setLineDash([]);
    // Strings of light: gold where awake, a ghost of a line where still asleep.
    for (const l of g.strings.links) {
      const awake = g.strings.awake(l), [ax, ay] = this._xy(l.A.x, l.A.z), [bx, by] = this._xy(l.B.x, l.B.z);
      ctx.strokeStyle = awake ? 'rgba(231,194,125,0.85)' : 'rgba(255,255,255,0.09)'; ctx.lineWidth = awake ? 1.4 : 1;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      if (awake) { const k = (t * 0.25 + l.len * 0.001) % 1; ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(ax + (bx - ax) * k, ay + (by - ay) * k, 1.6, 0, 6.283); ctx.fill(); }
    }
    const diamond = (x, y, r, fill, stroke, w = 1.4) => { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); } };
    // Lost notes still out there, once the mapmaker's marks are all found.
    if (g.quests.state.vellum?.s === 'done') { ctx.fillStyle = 'rgba(231,194,125,0.6)'; for (const n of g.notes.list) if (!n.taken) { const [x, y] = this._xy(n.x, n.z); ctx.fillRect(x - 0.9, y - 0.9, 1.8, 1.8); } }
    // Grazing cows during the Secret Cow Level.
    if (g.cows?.active) {
      ctx.fillStyle = '#c88950';
      for (const cw of g.cows.list) if (cw.alive) { const [x, y] = this._xy(cw.pos.x, cw.pos.z); ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 6.283); ctx.fill(); }
    }
    // The bells of the outer courts: hollow until rung.
    for (const b of g.bells.list) { if (!b.rung && g.spires.find((s) => s.id === b.id)?.tuned) continue; const [x, y] = this._xy(b.x, b.z); ctx.fillStyle = b.rung ? gold : 'rgba(10,12,16,0.8)'; ctx.strokeStyle = b.rung ? 'rgba(10,12,16,0.6)' : 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 6.283); ctx.fill(); ctx.stroke(); }
    // Reliquaries the people of a mesa have spoken of: a small open square.
    for (const r of g.reliquaries.list) { if (!g.reliquaries.known(r)) continue; const [x, y] = this._xy(r.x, r.z); ctx.strokeStyle = gold; ctx.lineWidth = 1.3; ctx.strokeRect(x - 2.6, y - 2.6, 5.2, 5.2); }
    // Trials that have been seen.
    for (const tl of g.trials.list) { if (!(g.seenPlaces ?? []).includes(tl.def.id) && !tl.done) continue; const [x, y] = this._xy(tl.x, tl.z); ctx.strokeStyle = tl.done ? 'rgba(231,194,125,0.45)' : gold; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.283); ctx.stroke(); }
    // Chime sets that have been seen: three dots, gold once they have been set right.
    for (const c of g.chimes.list) { if (!c.done && !(g.seenPlaces ?? []).includes('chime:' + c.id)) continue; const [x, y] = this._xy(c.x, c.z); ctx.fillStyle = c.done ? gold : 'rgba(255,255,255,0.75)'; for (const dx of [-3.2, 0, 3.2]) { ctx.beginPath(); ctx.arc(x + dx, y, 1.15, 0, 6.283); ctx.fill(); } }
    // People who are awake.
    for (const n of g.people.list) { if (!n.awake) continue; const [x, y] = this._xy(n.x, n.z); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(x, y, 1.7, 0, 6.283); ctx.fill(); }
    // Courts.
    ctx.font = '500 12.5px "Jost Variable", sans-serif'; ctx.textAlign = 'center';
    for (const pl of (this._pl = this._places())) {
      const [x, y] = this._xy(pl.x, pl.z), hov = this._hover?.id === pl.id;
      if (pl.ride) { ctx.strokeStyle = `rgba(231,194,125,${0.35 + 0.3 * Math.sin(t * 3)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 12 + (hov ? 2 : 0), 0, 6.283); ctx.stroke(); }
      diamond(x, y, hov ? 7.5 : 6, pl.tuned ? gold : 'rgba(10,12,16,0.85)', pl.tuned ? 'rgba(10,12,16,0.7)' : 'rgba(255,255,255,0.75)');
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(pl.name, x + 0.6, y + 22.6); ctx.fillStyle = pl.tuned ? '#fff' : 'rgba(255,255,255,0.66)'; ctx.fillText(pl.name, x, y + 22);
    }
    // Goals: the journey's, and the side quest's.
    const ring = (m, col) => { if (!m) return; const [x, y] = this._xy(m.x, m.z), r = 6 + 3 * (0.5 + 0.5 * Math.sin(t * 4)); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke(); };
    ring(g.tracker()?.mark, 'rgba(255,255,255,0.9)'); ring(g.marker, gold);
    // The hero: an arrowhead pointing the way he faces.
    { const [x, y] = this._xy(g.player.pos.x, g.player.pos.z), a = g.player.yaw;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-a + Math.PI); ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(10,12,16,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.2, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.2, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
  }
  _mapHover(e) {
    const r = this.el.chart.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * MAP_RES, y = ((e.clientY - r.top) / r.height) * MAP_RES, tip = this.el.tip;
    let best = null, bd = 18;
    for (const pl of this._pl ?? []) { const [a, b] = this._xy(pl.x, pl.z), d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = pl; } }
    this._hover = best;
    this.el.chart.classList.toggle('can', !!best?.ride);
    if (!best) { tip.classList.remove('on'); return; }
    const who = this.game.people.list.filter((n) => n.def.site === best.id && n.awake).map((n) => n.def.name);
    tip.innerHTML = `<b>${best.name}</b><span>${best.id === 'dawn' ? 'Never fell silent' : best.tuned ? 'Singing' : 'Silent'}${who.length ? ` · ${who.join(', ')}` : ''}</span>${best.ride ? '<em>Click to ride the strings there</em>' : ''}`;
    tip.style.left = `${e.clientX - r.left + 16}px`; tip.style.top = `${e.clientY - r.top + 12}px`; tip.classList.add('on');
  }
  _renderLegend() {
    const g = this.game, at = g.strings.at(), tuned = g.spires.filter((s) => s.tuned).length;
    this.el.legend.innerHTML = `<h3>${tuned} of ${g.spires.length} voices</h3>
      <p>${at ? 'You stand at a pylon. Choose a court the strings reach to ride there.' : 'Strings of light can be ridden from the pylon at each court.'}</p>
      <ul><li><i class="d on"></i>A court that sings</li><li><i class="d"></i>A silent court</li><li><i class="l"></i>A string of light</li><li><i class="o"></i>A trial ring</li><li><i class="b"></i>A bell</li><li><i class="r"></i>A reliquary</li><li><i class="c"></i>A set of chimes</li><li><i class="p"></i>Someone awake</li></ul>
      <dl><dt>Lost notes</dt><dd>${g.notes.count} / ${g.notes.total}</dd><dt>Trials won</dt><dd>${g.trials.doneCount} / ${g.trials.list.length}</dd><dt>Quests done</dt><dd>${g.quests.doneCount} / ${QUESTS.length}</dd></dl>`;
  }
  _renderJournal() {
    const g = this.game, Q = g.quests, next = g.spires.find((s) => !s.tuned);
    const row = (q) => { const st = Q.state[q.id], [a, b] = Q.progress(q), who = g.people.get(q.giver).def; return `<div class="q ${st.s}"><i></i><div><b>${q.title}</b><span>${st.s === 'done' ? `Done, for ${who.name}` : st.s === 'ready' ? `Return to ${who.name}` : q.verb}</span></div><em>${st.s === 'done' ? '' : `${a} / ${b}`}</em></div>`; };
    const active = Q.active, done = QUESTS.filter((q) => Q.state[q.id]?.s === 'done');
    const slain = g.slain ?? {}, met = MUTE.filter(([k]) => slain[k]);
    const mute = met.map(([k, name, what]) => `<div class="q done mute"><i></i><div><b>${name}</b><span>${what}</span></div><em>${slain[k]}</em></div>`).join('');
    this.el.journal.innerHTML = `<div class="col"><h3>The journey</h3>
        <div class="q main"><i></i><div><b>${g.objective}</b><span>${next ? `${g.spires.filter((s) => s.tuned).length} of ${g.spires.length} spires sing` : 'Every spire sings'}</span></div></div>
        <h3>Asked of you</h3>${active.length ? active.map(row).join('') : '<p class="none">Nobody is waiting on you. The people of the Vale wake when their spire is tuned.</p>'}
        ${done.length ? `<h3>Done</h3>${done.map(row).join('')}` : ''}</div>
      <div class="col"><h3>The Vale<small>${g.completion}% of it seen to</small></h3><dl><dt>Lost notes</dt><dd>${g.notes.count} / ${g.notes.total}</dd><dt>Trials won</dt><dd>${g.trials.doneCount} / ${g.trials.list.length}</dd><dt>Reliquaries opened</dt><dd>${g.reliquaries.openCount} / ${g.reliquaries.list.length}</dd>${g.ended ? `<dt>Echoes answered</dt><dd>${(g.echoes ?? []).length} / ${g.spires.length}</dd>` : ''}<dt>Packs cleared</dt><dd>${g.wildDone.length} / 12</dd><dt>Song-crystals broken</dt><dd>${g.geodes.brokenCount} / ${g.geodes.list.length}</dd><dt>Chimes set right</dt><dd>${g.chimes.doneCount} / ${g.chimes.list.length}</dd><dt>Times fallen</dt><dd>${g.falls ?? 0}</dd><dt>People awake</dt><dd>${g.people.list.filter((n) => n.awake).length} / ${g.people.list.length}</dd><dt>Time in the Vale</dt><dd>${this._time(g.playTime ?? 0)}</dd></dl></div>
      <div class="col"><h3>The Mute<small>${met.length} of ${MUTE.length} kinds brought down</small></h3>${mute || '<p class="none">Nothing of them is known yet but that they stand where the song stopped.</p>'}</div>`;
  }
  _time(s) { const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
  _renderHero() {
    const g = this.game, p = g.player, cost = g.benchCost;
    const val = { health: p.healthMax, stamina: p.staminaMax, blade: `${Math.round(p.power * 100)}%` };
    const rows = Object.entries(UPS).map(([k, [name, what, step]]) => `<div class="up"><div><b>${name}</b><span>${what}</span></div><div class="pips">${Array.from({ length: 8 }, (_, i) => `<i class="${i < p.up[k] ? 'on' : ''}"></i>`).join('')}</div><em>${val[k]}</em>${this.bench ? `<button data-buy="${k}" ${g.xp < cost || p.up[k] >= 8 ? 'disabled' : ''}>${p.up[k] >= 8 ? 'Full' : `${step} for ${cost}`}</button>` : ''}</div>`).join('');
    const skills = g.spires.map((s) => { const k = SKILLS[s.id]; if (!k) return ''; return s.tuned ? `<div class="sk on"><i></i><div><b>${k.name}</b><span>${k.how}</span></div></div>` : `<div class="sk"><i></i><div><b>${cap(NAMES[s.id])} is silent</b><span>Its spire has something to teach.</span></div></div>`; }).join('');
    const lead = this.atBench ? 'Odo can work what the Mute were holding of the song into you and your blade. Each step costs more than the last.'
      : this.bench ? 'Odo showed you how to work resonance into yourself and your blade. It can be done anywhere; each step costs more than the last.'
      : 'Gifts from the people of the Vale and trials won. The luthier on the Dawn Terrace can do more with the resonance you carry.';
    const R = g.reliquaries, found = g.charmsFound ?? [], worn = g.charmsWorn ?? [];
    const charms = Object.entries(CHARMS).map(([id, c]) => found.includes(id) ? `<button class="sk charm ${worn.includes(id) ? 'on' : ''}" data-charm="${id}"><i></i><div><b>${c.name}</b><span>${c.what}</span></div><em>${worn.includes(id) ? 'Worn' : 'Wear'}</em></button>` : '').join('');
    const left = R.list.length - found.length;
    this.el.hero.innerHTML = `<div class="col"><h3>${this.atBench ? "The luthier's bench" : 'What you carry'}</h3>
        <p class="lead">${lead}</p>
        <div class="resline"><i></i><b>${g.xp}</b><span>resonance</span></div>${rows}
        <h3 class="gap">The cape</h3><div class="dyes">${Object.entries(DYES).map(([id, [name, c, how, , secret]]) => { const open = g.dyeOpen(id); if (secret && !open) return ''; const on = (g.cape ?? 'red') === id; return `<button class="dye ${id} ${on ? 'on' : ''}" data-dye="${id}" ${open ? '' : 'disabled'}><i style="background: rgb(${c.map((v) => Math.round(255 * Math.pow(v, 0.45))).join(',')})"></i><b>${name}</b><span>${open ? (on ? 'Worn' : 'Wear') : how}</span></button>`; }).join('')}</div></div>
      <div class="col"><h3>Charms<small>${worn.length} of ${R.slots()} worn</small></h3>${charms || '<p class="lead">The singers kept their keepsakes in reliquaries, one on every mesa, off the paths.</p>'}${found.length && left ? `<p class="more">${left} more ${left === 1 ? 'lies' : 'lie'} unopened in the Vale.</p>` : ''}</div>
      <div class="col"><h3>What the spires taught</h3>${skills}</div>`;
  }
  _renderEnding() {
    const g = this.game;
    this.el.stats.innerHTML = `<dl><dt>Time in the Vale</dt><dd>${this._time(g.playTime ?? 0)}</dd><dt>Lost notes</dt><dd>${g.notes.count} / ${g.notes.total}</dd><dt>Quests done</dt><dd>${g.quests.doneCount} / ${QUESTS.length}</dd><dt>Trials won</dt><dd>${g.trials.doneCount} / ${g.trials.list.length}</dd><dt>Reliquaries opened</dt><dd>${g.reliquaries.openCount} / ${g.reliquaries.list.length}</dd><dt>Times fallen</dt><dd>${g.falls ?? 0}</dd><dt>Of all there is to do</dt><dd>${g.completion}%</dd></dl>`;
  }

  // --- settings panel ---
  _fmt(key, v) { return key === 'fov' ? `${Math.round(v)}°` : key === 'sensitivity' ? `${v.toFixed(2)}×` : `${Math.round(v * 100)}%`; }
  _set(key, val) {
    const cur = this.settings.get(key);
    const v = val === 'toggle' ? !cur : isNaN(Number(val)) ? val : Number(val);
    this.settings.set(key, v); this.apply(); this._renderSettings();
  }
  _renderSettings() {
    const s = this.settings.values;
    this.root.querySelectorAll('#settings .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-set="${key}" data-val="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const slider = (key, min, max, step) => `<div class="slider"><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}"><output>${this._fmt(key, s[key])}</output></div>`;
    const toggle = (key) => `<button class="toggle ${s[key] ? 'on' : ''}" data-set="${key}" data-val="toggle" aria-pressed="${!!s[key]}"></button>`;
    const row = (label, control, note = '') => `<div class="row"><div><label>${label}</label>${note ? `<small>${note}</small>` : ''}</div>${control}</div>`;
    let html = '';
    if (this.tab === 'graphics') {
      html = row('Quality', seg('preset', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]), s.preset === 'custom' ? 'Custom' : '')
        + row('Frame rate to hold', seg('targetFps', [[0, 'Off'], [40, '40'], [50, '50'], [60, '60']]), 'Lowers the render resolution when needed, never the detail')
        + row('Render scale', slider('renderScale', 0.4, 1, 0.01), s.targetFps ? 'The most the game will use' : 'Lower is faster; the image is sharpened back up')
        + row('Object shadows', toggle('shadows')) + row('Light shafts and mist', toggle('volumetrics')) + row('Floor reflections', toggle('reflections'))
        + row('Ground cover', slider('cover', 0.4, 1, 0.05), 'How far grass and flowers reach')
        + row('Field of view', slider('fov', 45, 80, 1)) + row('Show frame rate', toggle('showFps'));
    } else if (this.tab === 'controls') {
      html = row('Challenge', seg('challenge', [['gentle', 'Gentle'], ['standard', 'Standard'], ['hard', 'Hard']]), 'How hard the Mute hit')
        + row('Look sensitivity', slider('sensitivity', 0.3, 2.5, 0.05)) + row('Invert vertical look', toggle('invertY'))
        + row('Sprint is a switch', toggle('sprintToggle'), 'Press once to run, again to stop')
        + row('Camera shake', slider('shake', 0, 1, 0.05)) + row('Bright flashes', toggle('flashes'), 'On the big moments of a fight')
        + `<div class="keys">${KEYS.map(([a, k]) => `<span>${a}</span><span>${k}</span>`).join('')}</div>`;
    } else {
      html = row('Master volume', slider('master', 0, 1, 0.01)) + row('Music', slider('music', 0, 1, 0.01)) + row('Effects', slider('sfx', 0, 1, 0.01));
    }
    this.el.tabBody.innerHTML = html;
  }

  _renderCredits() {
    // CREDITS.md keeps one table row per file; show each distinct work once.
    const esc = (s) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
    const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/<[^>]+>/g, '').replace(/[*_`]/g, '').trim();
    let html = '', section = '';
    const seen = new Set();
    for (const line of creditsText.split(/\r?\n/)) {
      if (/^#{2,3}\s/.test(line)) { section = plain(line.replace(/^#+\s*/, '')); if (/Music|Ambience|Sound effects/.test(section)) html += `<h3>${esc(section)}</h3>`; continue; }
      if (!line.startsWith('|') || line.startsWith('| ---') || line.startsWith('| File')) continue;
      const c = line.split('|').slice(1, -1).map(plain);
      if (c.length < 5) continue;
      const key = c[1] + c[2];
      if (seen.has(key)) continue;
      seen.add(key);
      html += `<div class="item"><b>${esc(c[1].replace(/\s*\(.*?\)\s*$/, ''))}</b><span>${esc(c[4])}</span><i>${esc(c[2].replace(/\s*\(.*?\)\s*$/, ''))}</i></div>`;
    }
    this.root.querySelector('#credits .credits').innerHTML = `<p>Design, code, models and textures are original to this project and generated procedurally. Music and sound come from the artists below; full details are in CREDITS.md.</p>${html}`;
  }
}
