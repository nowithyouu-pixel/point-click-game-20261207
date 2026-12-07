/* The Rainy Study — a Wren Marlowe mystery.
 * A complete point-and-click adventure in one file, no libraries, no network.
 * Painted scene (canvas), one character, four hotspots, dialogue, inventory,
 * a small use-the-item puzzle, and a win state. Keyboard + mouse.
 */
'use strict';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
if (!ctx) document.getElementById('fallback').hidden = false;

/* ---------- deterministic rng (seeded, so ?shot= renders are stable) ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') || 1) || 1;
const SHOT = params.get('shot') || ''; // start | play | end — screenshot poses
const rng = mulberry32(SEED * 7919 + 13);

/* ---------- tiny synth (WebAudio, generated, no files) ---------- */
let audio = null, muted = false;
function beep(freq, dur, type, gain, when) {
  if (muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime + (when || 0);
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.05);
  } catch (e) { /* audio is a garnish; never break the game for it */ }
}
const sfx = {
  click() { beep(520, 0.07, 'triangle', 0.05); },
  pickup() { beep(660, 0.12, 'sine', 0.09); beep(990, 0.18, 'sine', 0.07, 0.09); },
  locked() { beep(140, 0.16, 'square', 0.05); beep(110, 0.2, 'square', 0.05, 0.1); },
  unlock() { beep(392, 0.12, 'triangle', 0.09); beep(523, 0.12, 'triangle', 0.09, 0.1); beep(784, 0.3, 'triangle', 0.09, 0.2); },
  win() { [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.35, 'sine', 0.09, i * 0.14)); },
  page() { beep(300, 0.1, 'sine', 0.04); beep(420, 0.12, 'sine', 0.04, 0.07); },
};

/* ---------- game state ---------- */
const state = {
  startedAt: Date.now(),
  clicks: 0,
  hasKey: false,
  drawerOpen: false,
  hasLetter: false,
  won: false,
  dialogue: null,      // {who, text, shown} — typewriter
  selected: null,      // inventory item id selected for use, or null
  hover: null,         // hotspot id under cursor
  focus: 0,            // keyboard-focused hotspot index
  clockExamined: false,
  windowExamined: false,
  coatExamined: false,
  wrenMet: false,
  hint: false,
  muted: false,
};

const ITEMS = {
  glass: { id: 'glass', name: 'Magnifying glass', blurb: 'Wren never leaves home without it.' },
  key:   { id: 'key',   name: 'Brass key',        blurb: 'Warm from the coat pocket. Small, old, recently oiled.' },
  letter:{ id: 'letter',name: 'Folded letter',    blurb: 'Sealed with green wax. The handwriting is hers.' },
};
function inventory() {
  const list = [ITEMS.glass];
  if (state.hasKey) list.push(ITEMS.key);
  if (state.hasLetter) list.push(ITEMS.letter);
  return list;
}

/* Hotspots: painted shapes the player can click. x/y/w/h are canvas coords. */
const HOTSPOTS = [
  { id: 'coat',   label: 'Coat stand',  x: 96,  y: 150, w: 150, h: 330,
    hint: 'Something bulges in the coat pocket.' },
  { id: 'clock',  label: 'Mantel clock', x: 548, y: 96,  w: 130, h: 150,
    hint: 'It stopped at 11:47. The night she vanished.' },
  { id: 'drawer', label: 'Desk drawer', x: 800, y: 430, w: 210, h: 90,
    hint: 'Locked. The key must be somewhere in this room.' },
  { id: 'window', label: 'Rainy window', x: 1000, y: 110, w: 200, h: 300,
    hint: 'Rain, and the last train pulling out of the valley.' },
  { id: 'wren',   label: 'Wren Marlowe', x: 620, y: 250, w: 130, h: 290,
    hint: 'The detective. He has been staring at that drawer for an hour.' },
];

function say(who, text) {
  state.dialogue = { who, text, shown: 0 };
  sfx.page();
}
function objective() {
  if (state.won) return 'Case closed. The letter told the truth.';
  if (state.hasLetter) return 'Read the letter. It is time to know.';
  if (state.drawerOpen) return 'The drawer is open. Something is inside.';
  if (state.hasKey) return 'You have the brass key. The desk drawer is locked.';
  return 'Find what the night hid. Start by looking around the study.';
}

/* ---------- dialogue content: the story, told by clicking ---------- */
function onHotspot(id) {
  state.clicks++;
  const sel = state.selected;
  state.selected = null;
  if (id === 'coat') {
    if (!state.hasKey) {
      state.hasKey = true; state.coatExamined = true; sfx.pickup();
      say('Wren', '\u201CA brass key, warm from the coat pocket. Small, old, recently oiled. Someone here still locks things up.\u201D');
    } else {
      say('Wren', '\u201CNothing left in the coat but lint and rain. The key was the whole secret.\u201D');
    }
    return;
  }
  if (id === 'drawer') {
    if (state.drawerOpen) {
      if (!state.hasLetter) {
        state.hasLetter = true; sfx.pickup();
        say('Wren', '\u201CA letter, sealed with green wax. Her handwriting. \u201CIf you are reading this, the train already left.\u201D');
      } else {
        say('Wren', '\u201CThe drawer is empty now. The letter is all that was ever in it.\u201D');
      }
      return;
    }
    if (sel === 'key' || state.hasKey) {
      state.drawerOpen = true; sfx.unlock();
      say('Wren', '\u201CThe key turns like it was waiting. Inside: one folded letter, nothing else. She planned this.\u201D');
    } else {
      sfx.locked();
      say('Wren', '\u201CLocked. And the key is not under the rug \u2014 I already looked. Think, Wren. Where would she hide it?\u201D');
    }
    return;
  }
  if (id === 'clock') {
    state.clockExamined = true;
    if (sel === 'glass') {
      say('Wren', '\u201CThrough the glass: the clock stopped at 11:47, but the dust on the hands is undisturbed. It was stopped on purpose. A message, not a breakdown.\u201D');
    } else {
      say('Wren', '\u201CThe mantel clock stopped at 11:47 \u2014 the night she vanished. Nobody stops a clock by accident.\u201D');
    }
    return;
  }
  if (id === 'window') {
    state.windowExamined = true;
    if (sel === 'glass') {
      say('Wren', '\u201CThrough the glass, across the valley: the signal lamp at the halt is still burning green. The last train left on time. She meant to be on it.\u201D');
    } else {
      say('Wren', '\u201CThe rain has not stopped since the last train pulled out. Whoever left this room left in a hurry \u2014 and in the rain, on foot.\u201D');
    }
    return;
  }
  if (id === 'wren') {
    if (!state.wrenMet) {
      state.wrenMet = true;
      say('Wren', '\u201CDetective Wren Marlowe. One locked drawer, one stopped clock, one missing woman, and a whole night of rain. Let us see what the room remembers.\u201D');
    } else if (state.hasLetter) {
      say('Wren', '\u201CRead it, then. Whatever it says, the case ends tonight.\u201D');
    } else if (state.hasKey) {
      say('Wren', '\u201CKey in hand. The drawer is the only thing in this room still keeping a secret.\u201D');
    } else {
      say('Wren', '\u201CStart with the room. People lie; rooms only forget.\u201D');
    }
  }
}

function useInventory(itemId) {
  state.clicks++;
  if (itemId === 'letter') {
    if (!state.won) { state.won = true; sfx.win(); }
    say('Letter', '\u201C\u201CBy the time you read this I will be on the 11:47 to the coast. I did not run from you, Wren. I ran from the man who owns this house. The key is in my coat. Keep the clock stopped \u2014 let him think I am still here.\u201D \u2014 E.\u201D');
    return;
  }
  state.selected = state.selected === itemId ? null : itemId;
  sfx.click();
  const it = ITEMS[itemId];
  if (state.selected) say('Wren', '\u201C' + it.name + ' in hand. ' + it.blurb + '\u201D');
}

/* ---------- helpers ---------- */
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, font) {
  ctx.fillStyle = color;
  ctx.font = (font || '') + size + 'px Georgia, "Times New Roman", serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
function wrap(str, maxW, size) {
  ctx.font = size + 'px Georgia, "Times New Roman", serif';
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; }
    else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/* ---------- painting the scene ---------- */
const rain = [];
for (let i = 0; i < 90; i++) {
  rain.push({ x: 1000 + rng() * 200, y: 110 + rng() * 300, l: 10 + rng() * 14, s: 2 + rng() * 3 });
}

function paintRoom(t) {
  // Walls: warm plaster above, dark wood below.
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a2c1e'); g.addColorStop(0.62, '#2c2115'); g.addColorStop(1, '#1a130c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Wainscot line + skirting.
  ctx.fillStyle = '#241a10'; ctx.fillRect(0, 520, W, 10);
  ctx.fillStyle = '#17100a'; ctx.fillRect(0, 690, W, 30);
  // Floor boards.
  ctx.fillStyle = '#2e2013'; ctx.fillRect(0, 530, W, 190);
  for (let y = 560; y < 720; y += 34) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, y, W, 2);
  }
  // Rug, faded red with a border.
  ctx.fillStyle = '#5a2320'; rr(430, 560, 420, 130, 8); ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3; rr(446, 574, 388, 102, 6); ctx.stroke();
  ctx.strokeStyle = 'rgba(201,168,106,0.5)'; ctx.lineWidth = 1.5; rr(462, 588, 356, 74, 4); ctx.stroke();
  // Framed portrait on the wall (the missing woman, in silhouette).
  ctx.fillStyle = '#6b5322'; rr(392, 90, 110, 140, 4); ctx.fill();
  ctx.fillStyle = '#1c1712'; rr(400, 98, 94, 124, 2); ctx.fill();
  ctx.fillStyle = '#c9a86a';
  ctx.beginPath(); ctx.arc(447, 152, 20, 0, Math.PI * 2); ctx.fill(); // head
  ctx.beginPath(); ctx.moveTo(415, 222); ctx.quadraticCurveTo(447, 168, 479, 222); ctx.closePath(); ctx.fill(); // shoulders
  ctx.fillStyle = '#8a6d2f'; ctx.fillRect(436, 128, 22, 8); // hair band
  text('E.', 447, 252, 15, '#c9a86a', 'center', 'italic ');
}

function paintWindow(t) {
  // Night window, moon, rain.
  ctx.fillStyle = '#0d1526'; rr(1000, 110, 200, 300, 6); ctx.fill();
  const mg = ctx.createRadialGradient(1140, 160, 4, 1140, 160, 90);
  mg.addColorStop(0, 'rgba(232,220,180,0.95)'); mg.addColorStop(0.25, 'rgba(232,220,180,0.25)'); mg.addColorStop(1, 'rgba(232,220,180,0)');
  ctx.fillStyle = mg; ctx.fillRect(1000, 110, 200, 300);
  ctx.fillStyle = '#e8dcb4'; ctx.beginPath(); ctx.arc(1140, 160, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0d1526'; ctx.beginPath(); ctx.arc(1130, 152, 22, 0, Math.PI * 2); ctx.fill();
  // Distant hills + the green signal lamp across the valley.
  ctx.fillStyle = '#131c2e';
  ctx.beginPath(); ctx.moveTo(1000, 410); ctx.quadraticCurveTo(1080, 330, 1200, 410); ctx.closePath(); ctx.fill();
  const pulse = 0.5 + 0.5 * Math.sin(t / 500);
  ctx.fillStyle = 'rgba(120,220,140,' + (0.5 + 0.5 * pulse) + ')';
  ctx.beginPath(); ctx.arc(1052, 352, 5, 0, Math.PI * 2); ctx.fill();
  // Rain streaks, drifting with time.
  ctx.strokeStyle = 'rgba(180,200,230,0.45)'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const d of rain) {
    const y = 110 + ((d.y - 110 + t * 0.25 * d.s) % 300);
    ctx.moveTo(d.x, y); ctx.lineTo(d.x - 3, y + d.l);
  }
  ctx.stroke();
  // Frame.
  ctx.strokeStyle = '#4a3419'; ctx.lineWidth = 10; rr(1000, 110, 200, 300, 6); ctx.stroke();
  ctx.strokeStyle = '#4a3419'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(1100, 110); ctx.lineTo(1100, 410); ctx.moveTo(1000, 260); ctx.lineTo(1200, 260); ctx.stroke();
  // Curtains.
  ctx.fillStyle = '#4a1f1c';
  ctx.beginPath(); ctx.moveTo(988, 96); ctx.lineTo(1024, 96); ctx.lineTo(1014, 420); ctx.lineTo(984, 420); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(1212, 96); ctx.lineTo(1176, 96); ctx.lineTo(1186, 420); ctx.lineTo(1216, 420); ctx.closePath(); ctx.fill();
}

function paintBookshelf() {
  ctx.fillStyle = '#3d2716'; rr(300, 120, 220, 400, 4); ctx.fill();
  const cols = ['#7a2e22', '#2e4a3a', '#31435e', '#6b5322', '#4a2e4a', '#8a6d2f', '#24382e'];
  for (let shelf = 0; shelf < 3; shelf++) {
    const y = 140 + shelf * 120;
    for (let i = 0; i < 9; i++) {
      const bx = 314 + i * 22, bh = 62 + ((i * 37 + shelf * 13) % 30);
      ctx.fillStyle = cols[(i + shelf * 3) % cols.length];
      ctx.fillRect(bx, y + 78 - bh, 18, bh);
      ctx.fillStyle = 'rgba(220,190,130,0.6)'; ctx.fillRect(bx + 2, y + 78 - bh + 8, 14, 2);
    }
    ctx.fillStyle = '#241a10'; ctx.fillRect(306, y + 78, 208, 8);
  }
  // A small brass telescope on top.
  ctx.fillStyle = '#8a6d2f'; ctx.fillRect(360, 104, 90, 10);
  ctx.fillStyle = '#c9a86a'; ctx.fillRect(446, 100, 14, 18);
}

function paintClock(t) {
  // Mantel clock over the desk, stopped at 11:47.
  ctx.fillStyle = '#2a1a0c'; rr(548, 96, 130, 150, 8); ctx.fill();
  ctx.strokeStyle = '#8a6d2f'; ctx.lineWidth = 3; rr(548, 96, 130, 150, 8); ctx.stroke();
  ctx.fillStyle = '#e8dcb4'; ctx.beginPath(); ctx.arc(613, 160, 46, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(613 + Math.cos(a) * 40, 160 + Math.sin(a) * 40);
    ctx.lineTo(613 + Math.cos(a) * 45, 160 + Math.sin(a) * 45);
    ctx.stroke();
  }
  const hourA = ((11 + 47 / 60) / 12) * Math.PI * 2 - Math.PI / 2;
  const minA = (47 / 60) * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = '#1a130c'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(613, 160); ctx.lineTo(613 + Math.cos(hourA) * 24, 160 + Math.sin(hourA) * 24); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(613, 160); ctx.lineTo(613 + Math.cos(minA) * 36, 160 + Math.sin(minA) * 36); ctx.stroke();
  ctx.fillStyle = '#8a6d2f'; ctx.beginPath(); ctx.arc(613, 160, 4, 0, Math.PI * 2); ctx.fill();
  text('11:47', 613, 268, 15, '#c9a86a', 'center', 'italic ');
}

function paintCoatStand() {
  ctx.fillStyle = '#2a1a0c'; ctx.fillRect(164, 150, 10, 380); // pole
  ctx.fillStyle = '#2a1a0c'; ctx.beginPath(); ctx.arc(169, 152, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(120, 522, 100, 10); // base
  // The coat, dark green, with a bulging pocket.
  ctx.fillStyle = '#24382e';
  ctx.beginPath();
  ctx.moveTo(150, 168); ctx.quadraticCurveTo(196, 150, 218, 178);
  ctx.lineTo(228, 420); ctx.lineTo(132, 420); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1c2a22'; ctx.fillRect(176, 176, 8, 240); // opening
  ctx.fillStyle = '#31483a'; rr(196, 330, 30, 34, 4); ctx.fill(); // pocket, bulging
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2; rr(196, 330, 30, 34, 4); ctx.stroke();
  // Hat on top.
  ctx.fillStyle = '#3a2c1e';
  ctx.beginPath(); ctx.ellipse(180, 158, 44, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(158, 128, 44, 32);
  ctx.fillStyle = '#6b5322'; ctx.fillRect(158, 152, 44, 6);
}

function paintDesk(t) {
  // Desk body + lamp glow.
  ctx.fillStyle = '#4a3018'; rr(740, 420, 300, 120, 6); ctx.fill();
  ctx.fillStyle = '#3a2410'; ctx.fillRect(740, 420, 300, 10);
  const lg = ctx.createRadialGradient(880, 380, 10, 880, 380, 260);
  lg.addColorStop(0, 'rgba(255,200,110,0.28)'); lg.addColorStop(1, 'rgba(255,200,110,0)');
  ctx.fillStyle = lg; ctx.fillRect(620, 140, 520, 480);
  // Drawer front, with a brass keyhole (or an open dark mouth).
  if (state.drawerOpen) {
    ctx.fillStyle = '#0d0805'; rr(800, 430, 210, 90, 4); ctx.fill();
    ctx.fillStyle = '#e8dcb4'; ctx.fillRect(820, 452, 60, 26); // the letter, peeking
    ctx.fillStyle = '#2e5a3a'; ctx.fillRect(820, 452, 60, 8);
  } else {
    ctx.fillStyle = '#5a3a1c'; rr(800, 430, 210, 90, 4); ctx.fill();
    ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = 2; rr(800, 430, 210, 90, 4); ctx.stroke();
    ctx.fillStyle = '#c9a86a'; ctx.beginPath(); ctx.arc(905, 475, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a1a0c'; ctx.fillRect(902, 475, 6, 12);
    ctx.fillStyle = '#c9a86a'; ctx.fillRect(880, 468, 50, 5); // handle
  }
  // Lamp.
  ctx.fillStyle = '#2a1a0c'; ctx.fillRect(872, 340, 8, 82);
  ctx.fillStyle = '#6b5322'; ctx.beginPath(); ctx.ellipse(876, 424, 34, 6, 0, 0, Math.PI * 2); ctx.fill();
  const flick = 0.9 + 0.1 * Math.sin(t / 130);
  ctx.fillStyle = 'rgba(255,214,140,' + flick + ')';
  ctx.beginPath(); ctx.moveTo(848, 344); ctx.lineTo(904, 344); ctx.lineTo(892, 306); ctx.lineTo(860, 306); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,230,170,0.9)'; ctx.beginPath(); ctx.arc(876, 330, 8, 0, Math.PI * 2); ctx.fill();
  // Inkwell, papers, a cold cup of tea.
  ctx.fillStyle = '#101418'; ctx.fillRect(770, 402, 22, 18);
  ctx.fillStyle = '#e8dcb4'; ctx.save(); ctx.translate(950, 404); ctx.rotate(-0.06); ctx.fillRect(0, 0, 70, 44); ctx.restore();
  ctx.strokeStyle = '#8a7a5a'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(956, 416); ctx.lineTo(1012, 414); ctx.moveTo(956, 428); ctx.lineTo(1004, 426); ctx.stroke();
  ctx.fillStyle = '#5a2320'; ctx.fillRect(1000, 398, 26, 22); // teacup
  ctx.fillStyle = 'rgba(220,200,180,0.35)';
  ctx.beginPath(); ctx.moveTo(1008, 396); ctx.quadraticCurveTo(1004, 384, 1012, 380); ctx.stroke();
}

function paintWren(t) {
  // Detective Wren Marlowe, standing by the desk, breathing, blinking.
  const bob = Math.sin(t / 700) * 2;
  const blink = (t % 4200) < 120 ? 0.4 : 1; // a blink every ~4s
  const x = 685, y = 250 + bob;
  // Trench coat.
  ctx.fillStyle = '#4a3a28';
  ctx.beginPath();
  ctx.moveTo(x - 34, y + 120); ctx.lineTo(x - 26, y + 40);
  ctx.quadraticCurveTo(x, y + 22, x + 26, y + 40);
  ctx.lineTo(x + 34, y + 120); ctx.lineTo(x + 18, y + 290); ctx.lineTo(x - 18, y + 290);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3a2c1e'; ctx.fillRect(x - 6, y + 40, 12, 250); // coat opening
  ctx.fillStyle = '#c9a86a'; // collar + buttons
  ctx.beginPath(); ctx.moveTo(x - 16, y + 34); ctx.lineTo(x, y + 52); ctx.lineTo(x + 16, y + 34); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x, y + 90 + i * 40, 3, 0, Math.PI * 2); ctx.fill(); }
  // Arms: one holding the magnifying glass, one at his side.
  ctx.strokeStyle = '#4a3a28'; ctx.lineWidth = 16; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 26, y + 60); ctx.lineTo(x - 52, y + 150); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 26, y + 60); ctx.lineTo(x + 56, y + 140); ctx.stroke();
  // Head + hat.
  ctx.fillStyle = '#d9b48f'; ctx.beginPath(); ctx.arc(x, y + 8, 20, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a130c';
  ctx.fillRect(x - 8, y + 2, 5, 3 * blink); ctx.fillRect(x + 4, y + 2, 5, 3 * blink);
  ctx.fillStyle = '#6b4a2a'; ctx.fillRect(x - 10, y + 14, 20, 3); // moustache
  ctx.fillStyle = '#3a2c1e';
  ctx.beginPath(); ctx.ellipse(x, y - 8, 34, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(x - 18, y - 34, 36, 28);
  ctx.fillStyle = '#6b5322'; ctx.fillRect(x - 18, y - 12, 36, 5);
  // Magnifying glass in his hand, glinting.
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x - 56, y + 128, 16, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 48, y + 142); ctx.lineTo(x - 36, y + 162); ctx.stroke();
  ctx.fillStyle = 'rgba(200,230,255,0.25)'; ctx.beginPath(); ctx.arc(x - 56, y + 128, 13, 0, Math.PI * 2); ctx.fill();
  // Soft shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x, y + 292, 44, 8, 0, 0, Math.PI * 2); ctx.fill();
}

/* ---------- hotspot glow + labels ---------- */
function paintHotspots(t) {
  HOTSPOTS.forEach((h, i) => {
    const isHover = state.hover === h.id;
    const isFocus = state.focus === i;
    const active = isHover || isFocus || (state.hint && !doneHint(h.id));
    if (!active && !state.hint) return;
    const pulse = 0.45 + 0.25 * Math.sin(t / 300);
    ctx.save();
    ctx.strokeStyle = isHover || isFocus
      ? 'rgba(255,214,140,' + (0.7 + 0.3 * Math.sin(t / 200)) + ')'
      : 'rgba(255,214,140,' + pulse * 0.5 + ')';
    ctx.lineWidth = isHover || isFocus ? 3 : 2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -t / 40;
    rr(h.x - 6, h.y - 6, h.w + 12, h.h + 12, 10); ctx.stroke();
    ctx.restore();
    if (isHover || isFocus) {
      ctx.font = 'italic 15px Georgia, serif';
      const label = h.label + (i < 9 ? '  [' + (i + 1) + ']' : '');
      const w = ctx.measureText(label).width + 18;
      const lx = Math.max(8, Math.min(W - w - 8, h.x + h.w / 2 - w / 2));
      const ly = Math.max(8, h.y - 30);
      ctx.fillStyle = 'rgba(20,14,8,0.92)'; rr(lx, ly, w, 24, 5); ctx.fill();
      ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 1; rr(lx, ly, w, 24, 5); ctx.stroke();
      text(label, lx + 9, ly + 17, 15, '#e8dcb4', 'left', 'italic ');
    }
  });
}
function doneHint(h) {
  if (h.id === 'coat') return state.hasKey;
  if (h.id === 'drawer') return state.drawerOpen;
  if (h.id === 'clock') return state.clockExamined;
  if (h.id === 'window') return state.windowExamined;
  if (h.id === 'wren') return state.wrenMet;
  return false;
}

/* ---------- UI: title, objective, dialogue, inventory ---------- */
function paintUI(t) {
  // Title + objective.
  ctx.fillStyle = 'rgba(12,9,6,0.55)'; ctx.fillRect(0, 0, W, 62);
  text('THE RAINY STUDY', 24, 30, 24, '#e8dcb4', 'left', '');
  ctx.font = 'italic 15px Georgia, serif';
  text('\u2014 a Wren Marlowe mystery \u2014', 268, 30, 15, '#c9a86a', 'left', 'italic ');
  text(objective(), 24, 52, 14, '#bfae8a', 'left', 'italic ');
  // Buttons top-right: hint, sound.
  drawButton(1080, 12, 82, 38, state.hint ? 'Hint: on' : 'Hint', 'hint');
  drawButton(1172, 12, 82, 38, muted ? 'Sound: off' : 'Sound: on', 'sound');
  // Dialogue bar.
  if (state.dialogue) {
    const d = state.dialogue;
    const full = d.text;
    const shown = full.slice(0, Math.min(full.length, d.shown));
    const lines = wrap(d.who + ':  ' + shown, 1120, 19);
    const bh = 30 + lines.length * 24;
    const top = 612 - bh - 8; // sits above the inventory strip, over the rug
    ctx.fillStyle = 'rgba(16,11,7,0.92)'; rr(60, top, 1160, bh + 8, 8); ctx.fill();
    ctx.strokeStyle = '#8a6d2f'; ctx.lineWidth = 1.5; rr(60, top, 1160, bh + 8, 8); ctx.stroke();
    lines.forEach((ln, i) => text(ln, 84, top + 30 + i * 24, 19, i === 0 ? '#e8dcb4' : '#d9cba6'));
    text('[ click / Enter to continue ]', 1140, top + bh + 2, 12, '#8a7a5a', 'right', 'italic ');
  }
  paintInventory(t);
  if (state.won) paintWin(t);
}
function drawButton(x, y, w, h, label, id) {
  ctx.fillStyle = 'rgba(40,28,14,0.9)'; rr(x, y, w, h, 6); ctx.fill();
  ctx.strokeStyle = '#8a6d2f'; ctx.lineWidth = 1.5; rr(x, y, w, h, 6); ctx.stroke();
  text(label, x + w / 2, y + 24, 15, '#e8dcb4', 'center');
}
function paintInventory(t) {
  const items = inventory();
  const y = 620, h = 84;
  ctx.fillStyle = 'rgba(16,11,7,0.92)'; rr(60, y, 1160, h, 8); ctx.fill();
  ctx.strokeStyle = '#8a6d2f'; ctx.lineWidth = 1.5; rr(60, y, 1160, h, 8); ctx.stroke();
  text('INVENTORY', 84, y + 28, 13, '#c9a86a', 'left', '');
  items.forEach((it, i) => {
    const x = 200 + i * 160;
    const sel = state.selected === it.id;
    ctx.fillStyle = sel ? 'rgba(201,168,106,0.35)' : 'rgba(60,44,24,0.9)';
    rr(x, y + 12, 150, 60, 6); ctx.fill();
    ctx.strokeStyle = sel ? '#ffd68c' : '#8a6d2f'; ctx.lineWidth = sel ? 3 : 1.5;
    rr(x, y + 12, 150, 60, 6); ctx.stroke();
    drawItemIcon(it.id, x + 28, y + 42);
    text(it.name, x + 50, y + 34, 13, '#e8dcb4');
    text(sel ? 'selected \u2014 click a hotspot' : 'click to select', x + 50, y + 56, 11, sel ? '#ffd68c' : '#8a7a5a', 'left', 'italic ');
  });
  for (let i = items.length; i < 3; i++) {
    const x = 200 + i * 160;
    ctx.strokeStyle = 'rgba(138,109,47,0.4)'; ctx.setLineDash([4, 4]);
    rr(x, y + 12, 150, 60, 6); ctx.stroke(); ctx.setLineDash([]);
  }
  text('Click a hotspot to examine it. Select an object, then click where to use it.', 700, y + 34, 13, '#8a7a5a', 'left', 'italic ');
  text('Keys 1\u20135 jump to hotspots \u00B7 Tab cycles \u00B7 Enter uses \u00B7 H hint \u00B7 M mute', 700, y + 58, 13, '#8a7a5a', 'left', 'italic ');
}
function drawItemIcon(id, cx, cy) {
  if (id === 'glass') {
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy - 4, 11, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 8, cy + 6); ctx.lineTo(cx + 16, cy + 16); ctx.stroke();
    ctx.fillStyle = 'rgba(200,230,255,0.3)'; ctx.beginPath(); ctx.arc(cx, cy - 4, 9, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'key') {
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx - 6, cy, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 2, cy); ctx.lineTo(cx + 18, cy); ctx.moveTo(cx + 12, cy); ctx.lineTo(cx + 12, cy + 7); ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + 18, cy + 7); ctx.stroke();
  } else if (id === 'letter') {
    ctx.fillStyle = '#e8dcb4'; ctx.fillRect(cx - 14, cy - 12, 28, 22);
    ctx.strokeStyle = '#8a7a5a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - 10, cy - 4); ctx.lineTo(cx + 10, cy - 4); ctx.moveTo(cx - 10, cy + 2); ctx.lineTo(cx + 6, cy + 2); ctx.stroke();
    ctx.fillStyle = '#2e5a3a'; ctx.beginPath(); ctx.arc(cx, cy + 4, 4, 0, Math.PI * 2); ctx.fill();
  }
}
function paintWin(t) {
  ctx.fillStyle = 'rgba(10,7,4,0.72)'; ctx.fillRect(0, 0, W, H);
  const glow = 0.6 + 0.4 * Math.sin(t / 400);
  ctx.fillStyle = 'rgba(20,14,8,0.97)'; rr(340, 170, 600, 330, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(201,168,106,' + glow + ')'; ctx.lineWidth = 2.5; rr(340, 170, 600, 330, 12); ctx.stroke();
  text('CASE CLOSED', 640, 240, 44, '#e8dcb4', 'center');
  text('\u201CThe Rainy Study\u201D', 640, 282, 20, '#c9a86a', 'center', 'italic ');
  const mins = Math.floor((Date.now() - state.startedAt) / 60000);
  const secs = Math.floor(((Date.now() - state.startedAt) / 1000) % 60);
  const lines = wrap('E. was never missing \u2014 she left on the 11:47 to the coast, and the stopped clock was her goodbye. Wren keeps it stopped, so the house believes she is still here.', 520, 18);
  lines.forEach((ln, i) => text(ln, 640, 330 + i * 26, 18, '#d9cba6', 'center'));
  text('Solved in ' + state.clicks + ' clicks \u00B7 ' + mins + 'm ' + String(secs).padStart(2, '0') + 's', 640, 330 + lines.length * 26 + 18, 15, '#8a7a5a', 'center', 'italic ');
  drawButton(560, 440, 160, 40, 'Play again', 'again');
}

/* ---------- input ---------- */
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
function hotspotAt(x, y) {
  for (const h of HOTSPOTS) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  return null;
}
function inventoryAt(x, y) {
  const items = inventory();
  for (let i = 0; i < items.length; i++) {
    const ix = 200 + i * 160, iy = 632;
    if (x >= ix && x <= ix + 150 && y >= iy && y <= iy + 60) return items[i];
  }
  return null;
}
function buttonAt(x, y) {
  if (state.won && x >= 560 && x <= 720 && y >= 440 && y <= 480) return 'again';
  if (x >= 1080 && x <= 1162 && y >= 12 && y <= 50) return 'hint';
  if (x >= 1172 && x <= 1254 && y >= 12 && y <= 50) return 'sound';
  return null;
}
canvas.addEventListener('mousemove', (e) => {
  const p = toGame(e);
  const h = hotspotAt(p.x, p.y);
  state.hover = h ? h.id : null;
  const it = inventoryAt(p.x, p.y);
  canvas.style.cursor = h || it || buttonAt(p.x, p.y) ? 'pointer' : 'default';
});
canvas.addEventListener('click', (e) => {
  const p = toGame(e);
  const b = buttonAt(p.x, p.y);
  if (b === 'again') { reset(); return; }
  if (b === 'hint') { state.hint = !state.hint; sfx.click(); return; }
  if (b === 'sound') { muted = !muted; state.muted = muted; sfx.click(); return; }
  if (state.dialogue) { advanceDialogue(); return; }
  const it = inventoryAt(p.x, p.y);
  if (it) { useInventory(it.id); return; }
  const h = hotspotAt(p.x, p.y);
  if (h) { sfx.click(); onHotspot(h.id); return; }
});
function advanceDialogue() {
  const d = state.dialogue;
  if (!d) return;
  if (d.shown < d.text.length) { d.shown = d.text.length; return; }
  state.dialogue = null;
}
function reset() {
  state.hasKey = false; state.drawerOpen = false; state.hasLetter = false; state.won = false;
  state.dialogue = null; state.selected = null; state.clicks = 0;
  state.clockExamined = false; state.windowExamined = false; state.coatExamined = false; state.wrenMet = false;
  state.startedAt = Date.now();
  say('Wren', '\u201CThe rain again. One locked drawer, one stopped clock, one missing woman. Let us start over \u2014 the room remembers everything.\u201D');
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { state.dialogue = null; state.selected = null; state.hint = false; return; }
  if (e.key === 'Enter' || e.key === ' ') {
    if (state.dialogue) { advanceDialogue(); e.preventDefault(); return; }
    if (state.won) { reset(); return; }
    onHotspot(HOTSPOTS[state.focus].id); e.preventDefault(); return;
  }
  if (e.key === 'Tab') {
    state.focus = (state.focus + (e.shiftKey ? HOTSPOTS.length - 1 : 1)) % HOTSPOTS.length;
    e.preventDefault(); return;
  }
  const n = Number(e.key);
  if (n >= 1 && n <= HOTSPOTS.length) { state.focus = n - 1; onHotspot(HOTSPOTS[n - 1].id); }
  if (e.key === 'h' || e.key === 'H') state.hint = !state.hint;
  if (e.key === 'm' || e.key === 'M') { muted = !muted; state.muted = muted; }
});

/* ---------- shot poses (deterministic, for screenshots) ---------- */
function applyShot() {
  if (SHOT === 'start') {
    say('Wren', '\u201CDetective Wren Marlowe. One locked drawer, one stopped clock, one missing woman, and a whole night of rain. Let us see what the room remembers.\u201D');
    state.dialogue.shown = state.dialogue.text.length;
    state.hover = 'drawer';
  } else if (SHOT === 'play') {
    state.hasKey = true; state.coatExamined = true; state.clockExamined = true;
    say('Wren', '\u201CA brass key, warm from the coat pocket. Small, old, recently oiled. Someone here still locks things up.\u201D');
    state.dialogue.shown = state.dialogue.text.length;
    state.hover = 'drawer'; state.focus = 2;
  } else if (SHOT === 'end') {
    state.hasKey = true; state.drawerOpen = true; state.hasLetter = true; state.won = true;
    state.dialogue = null;
  }
}

/* ---------- main loop ---------- */
let startT = null;
function frame(ts) {
  if (startT === null) startT = ts;
  const t = SHOT ? 1200 : ts - startT; // frozen time for screenshot poses
  if (state.dialogue && state.dialogue.shown < state.dialogue.text.length) {
    state.dialogue.shown = Math.min(state.dialogue.text.length, state.dialogue.shown + 1);
  }
  ctx.clearRect(0, 0, W, H);
  paintRoom(t);
  paintBookshelf();
  paintWindow(t);
  paintClock(t);
  paintCoatStand();
  paintDesk(t);
  paintWren(t);
  paintHotspots(t);
  paintUI(t);
  requestAnimationFrame(frame);
}
/* Debug/test hook: the live state, read-only for automated play-tests. */
window.__game = { state, inventory, HOTSPOTS, objective };

applyShot();
requestAnimationFrame(frame);
