// 3D replay of the last 20 seconds of one simulated fight, in real time at 1x.
// Stick figures with red/blue joint markers move on the octagon from timeline.py's movement frames:
// feet stay planted and step one at a time, fighters bounce in rhythm, then burst into exchanges.
// Everything on screen is a pure function of time `g` (seconds), so scrubbing is exact.
// The only physics (the KO ragdoll) is simulated once on load and replayed from a recording.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';

// ---------- timing (seconds, real time at 1x) ----------
const SPEEDS = [0.25, 0.5, 1];
const TICK = 0.4;                         // must match timeline.py
const STEP_TIME = 0.24;                   // how long a foot is in the air per step
const BOUNCE_HZ = 2.2, BOUNCE = 0.025;
const STRIKE_TIME = { jab: 0.35, cross: 0.45, hook: 0.5, kick: 0.7, leg_kick: 0.6, head_kick: 0.8, knee: 0.6,
                      gstrike_top: 0.45, gstrike_bottom: 0.45 };
const REACT_TIME = 0.5, FEINT_TIME = 0.35, FLINCH_TIME = 0.4, SHOOT_TIME = 0.8, KNOCKDOWN_TIME = 3;
const SUB_TIME = 2.5, TAKEDOWN_BLEND = 0.8, CLINCH_BLEND = 0.4;
const RAISE_DELAY = { 'KO/TKO': 2.5, 'Submission': 6.5, 'Decision': 1.5 };
const SUB_STANDUP = 5;                    // after the tap, both get up this many seconds later
const RAGDOLL_SECONDS = 6, RAGDOLL_HZ = 120;

// ---------- scene ----------
const CAGE_R = 4.5, VIEW_H = 480;
const COLORS = { red: 0xe53935, blue: 0x1e88e5 };
const JOINTS = ['head', 'neck', 'lSh', 'rSh', 'lEl', 'rEl', 'lFist', 'rFist',
                'lHip', 'rHip', 'lKnee', 'rKnee', 'lFoot', 'rFoot'];
const BONES = [['head', 'neck'], ['neck', 'lSh'], ['neck', 'rSh'], ['lSh', 'lEl'], ['lEl', 'lFist'],
               ['rSh', 'rEl'], ['rEl', 'rFist'], ['lSh', 'lHip'], ['rSh', 'rHip'], ['lHip', 'rHip'],
               ['lHip', 'lKnee'], ['lKnee', 'lFoot'], ['rHip', 'rKnee'], ['rKnee', 'rFoot']];
const BRACES = [['lSh', 'rHip'], ['rSh', 'lHip'], ['head', 'lSh'], ['head', 'rSh'], ['neck', 'lHip'], ['neck', 'rHip']];
const STAND_STRIKES = ['jab', 'cross', 'hook', 'kick', 'leg_kick', 'head_kick', 'knee'];
const LEG_ACTIONS = ['kick', 'leg_kick', 'head_kick', 'knee', 'shoot', 'sprawl', 'down'];

// ---------- poses: joint -> [forward, up, left] in metres for a 180 cm orthodox fighter ----------
const P = (base, o) => ({ ...base, ...o });
const STANCE = {
  head: [0.05, 1.68, 0], neck: [0.02, 1.50, 0],
  lSh: [0.08, 1.45, 0.17], rSh: [-0.05, 1.45, -0.17],
  lEl: [0.20, 1.20, 0.20], rEl: [0.08, 1.18, -0.22],
  lFist: [0.35, 1.45, 0.12], rFist: [0.20, 1.48, -0.10],
  lHip: [0.05, 0.95, 0.12], rHip: [-0.05, 0.95, -0.12],
  lKnee: [0.25, 0.52, 0.15], rKnee: [-0.15, 0.50, -0.15],
  lFoot: [0.30, 0.05, 0.15], rFoot: [-0.30, 0.05, -0.18],
};
const RELAX = {
  head: [0, 1.70, 0], neck: [0, 1.52, 0], lSh: [0, 1.47, 0.17], rSh: [0, 1.47, -0.17],
  lEl: [0, 1.20, 0.22], rEl: [0, 1.20, -0.22], lFist: [0.02, 0.95, 0.20], rFist: [0.02, 0.95, -0.20],
  lHip: [0, 0.97, 0.12], rHip: [0, 0.97, -0.12], lKnee: [0.06, 0.52, 0.13], rKnee: [-0.06, 0.52, -0.13],
  lFoot: [0.05, 0.05, 0.12], rFoot: [-0.05, 0.05, -0.12],
};
const BOTTOM = {
  head: [-0.68, 0.14, 0], neck: [-0.50, 0.12, 0], lSh: [-0.45, 0.12, 0.18], rSh: [-0.45, 0.12, -0.18],
  lEl: [-0.30, 0.30, 0.30], rEl: [-0.30, 0.30, -0.30], lFist: [-0.15, 0.45, 0.15], rFist: [-0.15, 0.45, -0.15],
  lHip: [0, 0.12, 0.12], rHip: [0, 0.12, -0.12], lKnee: [0.25, 0.45, 0.30], rKnee: [0.25, 0.45, -0.30],
  lFoot: [0.55, 0.25, 0.20], rFoot: [0.55, 0.25, -0.20],
};
const TOP = {
  head: [0.55, 0.98, 0], neck: [0.42, 0.88, 0], lSh: [0.40, 0.85, 0.18], rSh: [0.40, 0.85, -0.18],
  lEl: [0.55, 0.60, 0.25], rEl: [0.55, 0.60, -0.25], lFist: [0.68, 0.35, 0.15], rFist: [0.68, 0.35, -0.15],
  lHip: [-0.05, 0.52, 0.13], rHip: [-0.05, 0.52, -0.13], lKnee: [0.15, 0.08, 0.20], rKnee: [0.15, 0.08, -0.20],
  lFoot: [-0.30, 0.05, 0.20], rFoot: [-0.30, 0.05, -0.20],
};
const CLINCH = P(STANCE, {
  head: [0.18, 1.62, 0.08], neck: [0.12, 1.47, 0.04], lSh: [0.15, 1.42, 0.17], rSh: [0.05, 1.42, -0.17],
  lEl: [0.32, 1.35, 0.25], rEl: [0.28, 1.35, -0.25], lFist: [0.45, 1.55, 0.06], rFist: [0.45, 1.55, -0.06],
});
const POSES = {
  jab: P(STANCE, { head: [0.08, 1.66, -0.02], lSh: [0.15, 1.45, 0.14], lEl: [0.43, 1.47, 0.10], lFist: [0.70, 1.50, 0.05] }),
  cross: P(STANCE, { head: [0.10, 1.65, 0.02], lSh: [0.0, 1.45, 0.17], rSh: [0.12, 1.45, -0.10],
    rEl: [0.40, 1.47, -0.06], rFist: [0.68, 1.52, 0], lFist: [0.22, 1.48, 0.12],
    rHip: [0.03, 0.95, -0.12], rKnee: [-0.08, 0.50, -0.15] }),
  hook: P(STANCE, { lSh: [0.12, 1.45, 0.17], rSh: [-0.08, 1.45, -0.15], lEl: [0.30, 1.42, 0.35], lFist: [0.52, 1.48, 0.10] }),
  kick: P(STANCE, { head: [-0.10, 1.62, 0.05], neck: [-0.08, 1.45, 0.02], lSh: [-0.02, 1.40, 0.17], rSh: [-0.12, 1.40, -0.15],
    lEl: [0.08, 1.18, 0.22], lFist: [0.20, 1.42, 0.12], rEl: [-0.25, 1.20, -0.25], rFist: [-0.40, 1.05, -0.20],
    rHip: [0.05, 0.98, -0.10], rKnee: [0.40, 0.95, -0.15], rFoot: [0.80, 1.05, 0],
    lKnee: [0.15, 0.50, 0.12], lFoot: [0.20, 0.05, 0.12] }),
  leg_kick: P(STANCE, { head: [-0.02, 1.66, 0.03], rEl: [-0.15, 1.20, -0.25], rFist: [-0.30, 1.10, -0.20],
    rHip: [0.05, 0.95, -0.10], rKnee: [0.35, 0.62, -0.10], rFoot: [0.70, 0.38, 0.05] }),
  head_kick: P(STANCE, { head: [-0.15, 1.58, 0.05], neck: [-0.12, 1.42, 0.02], lSh: [-0.06, 1.38, 0.17], rSh: [-0.16, 1.38, -0.15],
    lEl: [0.05, 1.18, 0.22], lFist: [0.15, 1.40, 0.12], rEl: [-0.30, 1.20, -0.25], rFist: [-0.45, 1.00, -0.20],
    rHip: [0.05, 1.00, -0.10], rKnee: [0.35, 1.25, -0.12], rFoot: [0.75, 1.55, 0],
    lKnee: [0.12, 0.50, 0.12], lFoot: [0.15, 0.05, 0.12] }),
  knee: P(CLINCH, { rHip: [0.05, 0.98, -0.10], rKnee: [0.45, 1.20, -0.05], rFoot: [0.15, 0.78, -0.08] }),
  react: P(STANCE, { head: [-0.12, 1.62, 0.02], neck: [-0.08, 1.47, 0], lSh: [0, 1.44, 0.17], rSh: [-0.12, 1.44, -0.17] }),
  shoot: {
    head: [0.55, 1.05, 0], neck: [0.40, 1.00, 0], lSh: [0.40, 0.98, 0.18], rSh: [0.38, 0.98, -0.18],
    lEl: [0.62, 0.80, 0.25], rEl: [0.60, 0.80, -0.25], lFist: [0.80, 0.75, 0.15], rFist: [0.80, 0.75, -0.15],
    lHip: [0.05, 0.55, 0.13], rHip: [-0.05, 0.55, -0.13], lKnee: [0.35, 0.15, 0.15], rKnee: [-0.40, 0.35, -0.15],
    lFoot: [-0.10, 0.05, 0.15], rFoot: [-0.80, 0.05, -0.15] },
  sprawl: {
    head: [0.20, 1.10, 0], neck: [0.15, 0.98, 0], lSh: [0.18, 0.95, 0.17], rSh: [0.18, 0.95, -0.17],
    lEl: [0.35, 0.75, 0.20], rEl: [0.35, 0.75, -0.20], lFist: [0.45, 0.55, 0.12], rFist: [0.45, 0.55, -0.12],
    lHip: [-0.35, 0.55, 0.12], rHip: [-0.35, 0.55, -0.12], lKnee: [-0.75, 0.30, 0.15], rKnee: [-0.75, 0.30, -0.15],
    lFoot: [-1.15, 0.05, 0.18], rFoot: [-1.15, 0.05, -0.18] },
  down: {
    head: [-0.42, 0.78, 0], neck: [-0.35, 0.62, 0], lSh: [-0.30, 0.58, 0.17], rSh: [-0.30, 0.58, -0.17],
    lEl: [-0.45, 0.35, 0.25], rEl: [-0.45, 0.35, -0.25], lFist: [-0.55, 0.10, 0.25], rFist: [-0.55, 0.10, -0.25],
    lHip: [-0.10, 0.15, 0.12], rHip: [-0.10, 0.15, -0.12], lKnee: [0.30, 0.40, 0.15], rKnee: [0.30, 0.40, -0.15],
    lFoot: [0.55, 0.05, 0.15], rFoot: [0.55, 0.05, -0.15] },
  gstrike_top: P(TOP, { head: [0.68, 0.92, 0], neck: [0.55, 0.85, 0], lSh: [0.50, 0.82, 0.18], rSh: [0.55, 0.80, -0.18],
    rEl: [0.72, 0.55, -0.22], rFist: [0.88, 0.30, -0.05] }),
  gstrike_bottom: P(BOTTOM, { rEl: [-0.25, 0.45, -0.20], rFist: [-0.05, 0.75, -0.05] }),
  sub_top: P(TOP, { head: [0.80, 0.40, 0.15], neck: [0.65, 0.45, 0.05], lSh: [0.60, 0.45, 0.22], rSh: [0.62, 0.42, -0.15],
    lEl: [0.85, 0.25, 0.30], rEl: [0.85, 0.25, -0.25], lFist: [1.0, 0.18, 0.05], rFist: [1.0, 0.18, -0.05],
    lHip: [0.05, 0.55, 0.13], rHip: [0.05, 0.55, -0.13] }),
  sub_bottom: P(BOTTOM, { lKnee: [0.35, 0.50, 0.20], rKnee: [0.35, 0.50, -0.20], lFoot: [0.30, 0.80, 0.15],
    rFoot: [0.25, 0.75, -0.15], lFist: [0.15, 0.60, 0.05], rFist: [0.15, 0.60, -0.05] }),
  tap: P(BOTTOM, { lEl: [-0.35, 0.15, 0.35], lFist: [-0.30, 0.05, 0.45] }),
  raise: P(RELAX, { rEl: [-0.02, 1.75, -0.22], rFist: [-0.02, 2.03, -0.22] }),
};

// ---------- small math helpers ----------
const clamp01 = t => Math.max(0, Math.min(1, t));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const other = c => (c === 'red' ? 'blue' : 'red');
const lerp = (a, b, t) => a + (b - a) * t;
const lerpRoot = (a, b, t) => ({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
                                 face: a.face + Math.atan2(Math.sin(b.face - a.face), Math.cos(b.face - a.face)) * t });
function lerpPose(a, b, t) {
  if (t <= 0) return a;
  const out = {};
  for (const j of JOINTS) out[j] = [lerp(a[j][0], b[j][0], t), lerp(a[j][1], b[j][1], t), lerp(a[j][2], b[j][2], t)];
  return out;
}
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- fight model ----------
let F = null;  // the loaded fight

function prepare(data) {
  const win = data.window, end = data.window + data.aftermath, events = data.events;
  const intervals = (openType, closeType, openIf = () => true) => {
    const list = [];
    let open = null;
    for (const e of events) {
      if (e.type === openType && !open && openIf(e)) list.push(open = { start: e.t, end: Infinity, top: e.actor });
      else if (e.type === closeType && open) { open.end = e.t; open = null; }
    }
    return { list, open };
  };
  const ground = intervals('takedown', 'standup', e => e.landed);
  if (ground.open) ground.open.end = win + SUB_STANDUP;
  const clinch = intervals('clinch', 'break');
  if (clinch.open) clinch.open.end = win;
  const at = list => g => list.find(i => g >= i.start && g <= i.end) || null;

  F = { data, win, end, events, groundAt: at(ground.list), clinchAt: at(clinch.list),
        winner: data.winner, loser: other(data.winner), actions: { red: [], blue: [] }, ragdoll: null,
        body: {} };
  for (const c of ['red', 'blue']) {
    const p = data.profiles[c];
    F.body[c] = { scale: p.height / 180, mirror: p.stance === 'southpaw' ? -1 : 1, phase: c === 'red' ? 0 : 1.3 };
  }

  const add = (who, t, dur, key, opts = {}) =>
    F.actions[who].push({ g: t, dur, key, ground: false, rise: 0.4, fall: 0.6, scale: 1, ...opts });
  const strike = (who, t, key, opts) => {
    const dur = STRIKE_TIME[key];
    add(who, t - dur * 0.4, dur, key, opts);            // impact lands at t
  };
  for (const e of events) {
    const a = e.actor, b = a && other(a), gi = F.groundAt(e.t + 0.01);
    if (STAND_STRIKES.includes(e.type)) {
      strike(a, e.t, e.type);
      if (e.landed) add(b, e.t, REACT_TIME, 'react', { rise: 0.2, fall: 0.8, scale: e.type === 'leg_kick' ? 0.4 : 1 });
    } else if (e.type === 'ground_strike' && gi) {
      strike(a, e.t, a === gi.top ? 'gstrike_top' : 'gstrike_bottom', { ground: true });
    } else if (e.type === 'feint') {
      if (e.style === 'level') add(a, e.t, FEINT_TIME + 0.15, 'shoot', { scale: 0.4, rise: 0.4, fall: 0.6 });
      else add(a, e.t, FEINT_TIME, 'jab', { scale: 0.35 });
    } else if (e.type === 'flinch') {
      add(a, e.t, FLINCH_TIME, 'react', { scale: 0.6, rise: 0.25, fall: 0.75 });
    } else if (e.type === 'takedown') {
      add(a, e.t - 0.3, SHOOT_TIME, 'shoot');
      if (!e.landed) add(b, e.t - 0.1, SHOOT_TIME, 'sprawl');
    } else if (e.type === 'knockdown') {
      add(b, e.t, KNOCKDOWN_TIME, 'down', { rise: 0.1, fall: 0.35 });
    } else if (e.type === 'sub_attempt' && gi) {
      add(a, e.t, SUB_TIME, a === gi.top ? 'sub_top' : 'sub_bottom', { ground: true, rise: 0.3, fall: 0.3 });
    } else if (e.type === 'finish_sub') {
      add(a, e.t - 1.5, SUB_STANDUP + 1, 'sub_top', { ground: true, rise: 0.15, fall: 0.1 });
      add(b, e.t - 0.5, SUB_STANDUP - 0.5, 'tap', { ground: true, rise: 0.1, fall: 0.1 });
    }
  }
  for (const c of ['red', 'blue']) F.actions[c].sort((x, y) => x.g - y.g);

  F.plants = { red: plantFeet('red'), blue: plantFeet('blue') };
  if (data.method === 'KO/TKO') F.ragdoll = recordRagdoll();
}

// Hip position on the mat at time g: smooth, beat-by-beat movement between the timeline frames.
function frameRoot(who, i) {
  const fr = F.data.frames[Math.max(0, Math.min(i, F.data.frames.length - 1))];
  return { x: fr[who][0], z: fr[who][1] };
}
function rootAt(who, g) {
  const t = Math.min(g, F.win) / TICK, i = Math.floor(t);
  const a = frameRoot(who, i), b = frameRoot(who, i + 1), k = smooth(t - i);
  return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k) };
}
function standingAt(who, g) {
  const me = rootAt(who, g), opp = rootAt(other(who), g);
  return { ...me, face: Math.atan2(opp.z - me.z, opp.x - me.x) };
}

// Bottom fighter on his back where the takedown happened, top fighter kneeling in his guard.
function groundSpot(gi, who) {
  const top = standingAt(gi.top, gi.start), bot = standingAt(other(gi.top), gi.start);
  const mx = (top.x + bot.x) / 2, mz = (top.z + bot.z) / 2;
  const a = Math.atan2(top.z - bot.z, top.x - bot.x);
  const s = F.body[gi.top].scale;
  return who === gi.top ? { x: mx + Math.cos(a) * 0.35 * s, z: mz + Math.sin(a) * 0.35 * s, face: a + Math.PI }
                        : { x: mx, z: mz, face: a };
}

function activeAction(who, g) {
  let best = null;
  for (const a of F.actions[who]) {
    if (a.g > g) break;
    const p = (g - a.g) / a.dur;
    if (p <= 1) best = { a, p };
  }
  if (!best) return null;
  const { a, p } = best;
  let w = p < a.rise ? smooth(p / a.rise) : p > 1 - a.fall ? smooth((1 - p) / a.fall) : 1;
  if (a.key === 'tap') w *= 0.5 + 0.5 * Math.abs(Math.sin(g * 9));
  return { key: a.key, ground: a.ground, w: w * a.scale };
}

const blendIn = (iv, g, span) => (iv ? smooth(Math.min((g - iv.start) / span, (iv.end - g) / span)) : 0);

// Pose in the fighter's own frame (before planted feet), plus where and how it stands.
function fighterPose(who, g) {
  let root = standingAt(who, g);
  let pose = STANCE;

  const raiseAt = F.win + RAISE_DELAY[F.data.method];
  if (g > raiseAt) pose = lerpPose(STANCE, who === F.winner ? POSES.raise : RELAX, smooth((g - raiseAt) / 1.2));

  const kc = blendIn(F.clinchAt(g), g, CLINCH_BLEND);
  if (kc > 0) pose = lerpPose(pose, CLINCH, kc);

  const gi = F.groundAt(g);
  const k = blendIn(gi, g, TAKEDOWN_BLEND);
  if (k > 0) {
    root = lerpRoot(root, groundSpot(gi, who), k);
    pose = lerpPose(pose, who === gi.top ? TOP : BOTTOM, k);
  }

  const act = activeAction(who, g);
  let legAction = 0;
  if (act) {
    const w = act.w * (act.ground ? k : 1 - k);
    pose = lerpPose(pose, POSES[act.key], w);
    if (LEG_ACTIONS.includes(act.key)) legAction = w;
  }
  const bounce = g < F.win ? BOUNCE * (1 - k) * (0.5 + 0.5 * Math.sin(2 * Math.PI * BOUNCE_HZ * g + F.body[who].phase)) : 0;
  return { root, pose, plant: (1 - k) * (1 - legAction), bounce };
}

// Local [forward, up, left] -> world, after height scaling and southpaw mirroring.
function toWorldPoint(root, [x, y, z], body) {
  const s = body.scale, fx = Math.cos(root.face), fz = Math.sin(root.face);
  x *= s; y *= s; z *= s * body.mirror;
  return new THREE.Vector3(root.x + x * fx + z * fz, y, root.z + x * fz - z * fx);
}

// Where each foot is planted after every beat. A foot only moves when the fighter steps:
// on each beat with movement, one foot (alternating) steps to its new stance spot.
function plantFeet(who) {
  const body = F.body[who], frames = F.data.frames, out = [];
  let lead = 'lFoot', last = null;
  for (let i = 0; i < frames.length; i++) {
    const root = standingAt(who, i * TICK);
    const ideal = { lFoot: toWorldPoint(root, STANCE.lFoot, body), rFoot: toWorldPoint(root, STANCE.rFoot, body) };
    if (!last) { out.push({ ...ideal, moving: [] }); last = { ...ideal }; continue; }
    const drift = foot => ideal[foot].distanceTo(last[foot]);
    const moving = [];
    if (Math.max(drift('lFoot'), drift('rFoot')) > 0.06) {
      const first = drift(lead) >= drift(other2(lead)) ? lead : other2(lead);
      moving.push(first);
      lead = other2(first);
    }
    // a badly stretched stance, or the last beat, brings the other foot along too
    for (const foot of ['lFoot', 'rFoot']) {
      if (!moving.includes(foot) && (drift(foot) > 0.2 || (i === frames.length - 1 && drift(foot) > 0.02))) moving.push(foot);
    }
    for (const foot of moving) last = { ...last, [foot]: ideal[foot] };
    out.push({ ...last, moving });
  }
  return out;
}
const other2 = foot => (foot === 'lFoot' ? 'rFoot' : 'lFoot');
const KNEE_FOR = { lFoot: ['lHip', 'lKnee'], rFoot: ['rHip', 'rKnee'] };

function plantedFoot(who, foot, g) {
  const plants = F.plants[who], t = Math.min(g, F.win) / TICK, i = Math.min(Math.floor(t), plants.length - 1);
  const next = plants[Math.min(i + 1, plants.length - 1)];
  const cur = plants[i][foot].clone();
  if (!next.moving.includes(foot) || i + 1 >= plants.length) return cur;
  const p = smooth((t - i) * TICK / STEP_TIME);
  const pos = cur.lerp(next[foot], p);
  pos.y += 0.08 * Math.sin(Math.PI * p);
  return pos;
}

// Two-bone leg: put the knee where thigh and shin lengths meet, bending forward.
function solveKnee(hip, foot, forward, len) {
  const d = foot.clone().sub(hip), dist = Math.min(d.length(), 2 * len - 1e-3);
  const dir = d.normalize(), a = dist / 2, h = Math.sqrt(Math.max(0, len * len - a * a));
  const bend = forward.clone().addScaledVector(dir, -forward.dot(dir)).normalize();
  return hip.clone().addScaledVector(dir, a).addScaledVector(bend, h);
}

function jointsAt(who, g) {
  if (F.ragdoll && who === F.loser && g >= F.win) return ragdollJoints(g);
  const body = F.body[who], { root, pose, plant, bounce } = fighterPose(who, g);
  const out = {};
  for (const j of JOINTS) {
    out[j] = toWorldPoint(root, pose[j], body);
    if (j !== 'lFoot' && j !== 'rFoot') out[j].y -= bounce * (j.includes('Knee') ? 0.5 : 1);
  }
  if (plant > 0) {
    const forward = new THREE.Vector3(Math.cos(root.face), 0, Math.sin(root.face));
    const len = 0.47 * body.scale;
    for (const foot of ['lFoot', 'rFoot']) {
      const [hip, knee] = KNEE_FOR[foot];
      const planted = plantedFoot(who, foot, g);
      out[foot].lerp(planted, plant);
      out[knee].lerp(solveKnee(out[hip], out[foot], forward, len), plant);
    }
  }
  return out;
}

// KO: the loser becomes a ragdoll (joint spheres held together by distance constraints).
// Simulated once, recorded at RAGDOLL_HZ, then replayed so scrubbing is exact.
function recordRagdoll() {
  const g0 = F.win, back = 0.1;
  const p1 = jointsAt(F.loser, g0 - 1e-3), p0 = jointsAt(F.loser, g0 - back);
  const win = standingAt(F.winner, g0), lose = standingAt(F.loser, g0);
  const push = new THREE.Vector3(lose.x - win.x, 0, lose.z - win.z).normalize();

  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 20;
  world.defaultContactMaterial.friction = 0.9;
  world.defaultContactMaterial.restitution = 0.05;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);

  const bodies = {};
  for (const j of JOINTS) {
    const upper = ['head', 'neck', 'lSh', 'rSh'].includes(j);
    const v = p1[j].clone().sub(p0[j]).multiplyScalar(0.5 / back).addScaledVector(push, upper ? 1.4 : 0.4);
    const body = new CANNON.Body({
      mass: j === 'head' ? 3 : 1.5, shape: new CANNON.Sphere(j === 'head' ? 0.11 : 0.05),
      position: new CANNON.Vec3(p1[j].x, Math.max(p1[j].y, 0.06), p1[j].z),
      velocity: new CANNON.Vec3(v.x, v.y, v.z), linearDamping: 0.4,
    });
    world.addBody(body);
    bodies[j] = body;
  }
  for (const [a, b] of [...BONES, ...BRACES]) world.addConstraint(new CANNON.DistanceConstraint(bodies[a], bodies[b]));

  const frames = [];
  const snap = () => frames.push(JOINTS.map(j => bodies[j].position.clone()));
  snap();
  const fence = CAGE_R * Math.cos(Math.PI / 8) - 0.1;    // the cage stops the body sliding out
  for (let i = 0; i < RAGDOLL_SECONDS * RAGDOLL_HZ; i++) {
    world.step(1 / RAGDOLL_HZ);
    for (const b of Object.values(bodies)) {
      const r = Math.hypot(b.position.x, b.position.z);
      if (r > fence) {
        b.position.x *= fence / r; b.position.z *= fence / r;
        const out = (b.velocity.x * b.position.x + b.velocity.z * b.position.z) / fence;
        if (out > 0) { b.velocity.x -= out * b.position.x / fence; b.velocity.z -= out * b.position.z / fence; }
      }
    }
    snap();
  }
  return frames;
}

function ragdollJoints(g) {
  const f = clamp01((g - F.win) / RAGDOLL_SECONDS) * (F.ragdoll.length - 1);
  const i = Math.floor(f), t = f - i, a = F.ragdoll[i], b = F.ragdoll[Math.min(i + 1, F.ragdoll.length - 1)];
  const out = {};
  JOINTS.forEach((j, n) => { out[j] = new THREE.Vector3(lerp(a[n].x, b[n].x, t), lerp(a[n].y, b[n].y, t), lerp(a[n].z, b[n].z, t)); });
  return out;
}

// ---------- HUD ----------
function clockText(g) {
  const d = F.data, at = d.clock_end - F.win + Math.min(g, F.win);
  if (g >= F.win) return `FINAL · ${d.fighters[F.winner]} wins by ${d.method} · R${d.round} ${fmt(d.clock_end)}`;
  return `Round ${d.round} · ${fmt(at)}`;
}

function windowCounts(g) {
  const s = { red: [0, 0, 0, 0], blue: [0, 0, 0, 0] };
  for (const e of F.events) {
    if (e.t > g) break;
    if (!e.actor || !e.landed) continue;
    if (STAND_STRIKES.includes(e.type) || e.type === 'ground_strike') s[e.actor][0]++;
    if (e.type === 'takedown') s[e.actor][1]++;
    if (e.type === 'knockdown') s[e.actor][2]++;
    if (e.type === 'sub_attempt') s[e.actor][3]++;
  }
  return s;
}

// ---------- viewer (built once, reused for every fight) ----------
let V = null;

function buildViewer(host) {
  host.innerHTML = `
    <style>
      #fv { position: relative; margin-top: 24px; border-radius: 8px; overflow: hidden; background: #15171c; }
      #fv canvas { display: block; }
      #fv .hud { position: absolute; color: #eee; font: 13px/1.4 system-ui, sans-serif; pointer-events: none;
                 background: rgba(0,0,0,.45); padding: 6px 10px; border-radius: 6px; }
      #fv .clock { top: 10px; left: 10px; font-weight: 600; font-size: 15px; }
      #fv .stats { top: 10px; right: 10px; width: auto; border-collapse: collapse; }
      #fv .stats td, #fv .stats th { padding: 1px 6px; border: 0; text-align: right; vertical-align: top; }
      #fv .stats th:first-child, #fv .stats td:first-child { text-align: left; }
      #fv .stats .tags { font-weight: 400; font-size: 11px; opacity: .8; }
      #fv .hint { bottom: 10px; right: 10px; opacity: .7; }
      #fc { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 10px 0; }
      #fc button { font-size: 14px; padding: 5px 10px; margin: 0; }
      #fc button.on { background: #333; color: #fff; }
      #fc input[type=range] { flex: 1 1 100%; margin: 4px 0; }
      #fc .seed { margin-left: auto; color: #666; font-size: 13px; }
      #fr { display: flex; gap: 6px; align-items: center; }
      #fr button, #cards button { font-size: 14px; padding: 5px 10px; margin: 0; }
      #fr button.on { background: #333; color: #fff; }
      #fr .reset { margin-left: auto; }
      #cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; margin: 12px 0 40px; }
      #cards h3 { grid-column: 1 / -1; margin: 4px 0 0; font-size: 16px; }
      #cards .card { border: 1px solid #ddd; border-radius: 8px; padding: 12px; font-size: 13px; line-height: 1.5; }
      #cards .card b { display: block; font-size: 15px; }
      #cards .card button { margin-top: 8px; }
    </style>
    <div id="fv">
      <div class="hud clock"></div>
      <table class="hud stats"></table>
      <div class="hud hint">Drag to orbit · double-click to follow</div>
    </div>
    <div id="fc">
      <input type="range" class="scrub" min="0" step="0.01" value="0">
      <button class="pp">Pause</button>
      ${SPEEDS.map(s => `<button class="speed" data-speed="${s}">${s}x</button>`).join('')}
      <button class="replay">Replay</button>
      <span class="seed"></span>
    </div>
    <div id="fr">
      <span>Enjoy this fight?</span>
      <button class="rate" data-rating="1">👍 Like</button>
      <button class="rate" data-rating="-1">👎 Dislike</button>
      <button class="reset">Reset my taste</button>
    </div>
    <div id="cards"></div>`;
  const box = host.querySelector('#fv');
  const width = box.clientWidth;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(width, VIEW_H);
  box.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171c);
  const camera = new THREE.PerspectiveCamera(45, width / VIEW_H, 0.1, 100);
  camera.position.set(0, 2.6, 5);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.minDistance = 2;
  controls.maxDistance = 20;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x333333, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(3, 8, 5);
  scene.add(sun);

  // Octagon: mat, wire fence, posts (one red corner, one blue corner).
  const mat = new THREE.Mesh(new THREE.CylinderGeometry(CAGE_R, CAGE_R, 0.1, 8),
                             new THREE.MeshStandardMaterial({ color: 0x3a3f47 }));
  mat.position.y = -0.05;
  scene.add(mat);
  const fence = new THREE.Mesh(new THREE.CylinderGeometry(CAGE_R, CAGE_R, 1.8, 8, 6, true),
    new THREE.MeshBasicMaterial({ color: 0x8a9099, wireframe: true, transparent: true, opacity: 0.35 }));
  fence.position.y = 0.9;
  scene.add(fence);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const color = i === 2 ? COLORS.blue : i === 6 ? COLORS.red : 0x22252b;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 8),
                                new THREE.MeshStandardMaterial({ color }));
    post.position.set(CAGE_R * Math.sin(a), 0.95, CAGE_R * Math.cos(a));
    scene.add(post);
  }

  // Stick figures: white bones, joint spheres in corner colour.
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xdddddd });
  const boneGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  const figures = {};
  for (const c of ['red', 'blue']) {
    const jointMat = new THREE.MeshStandardMaterial({ color: COLORS[c], emissive: COLORS[c], emissiveIntensity: 0.35 });
    const spheres = JOINTS.map(j => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(j === 'head' ? 0.11 : 0.045, 16, 12), jointMat);
      scene.add(m);
      return m;
    });
    const bones = BONES.map(() => { const m = new THREE.Mesh(boneGeo, boneMat); scene.add(m); return m; });
    figures[c] = { spheres, bones };
  }

  V = { host, box, renderer, scene, camera, controls, figures, follow: true, playing: true, speed: 1, g: 0,
        clock: box.querySelector('.clock'), stats: box.querySelector('.stats'),
        scrub: host.querySelector('.scrub'), pp: host.querySelector('.pp'),
        seed: host.querySelector('.seed'), last: performance.now() };

  renderer.domElement.addEventListener('pointerdown', () => { V.follow = false; });
  renderer.domElement.addEventListener('dblclick', () => { V.follow = true; });
  V.pp.addEventListener('click', () => {
    if (!V.playing && V.g >= F.end) V.g = 0;
    setPlaying(!V.playing);
  });
  host.querySelector('.replay').addEventListener('click', () => { V.g = 0; setPlaying(true); });
  host.querySelectorAll('.speed').forEach(b => b.addEventListener('click', () => setSpeed(+b.dataset.speed)));
  V.scrub.addEventListener('input', () => { V.g = +V.scrub.value; });
  host.querySelectorAll('.rate').forEach(b => b.addEventListener('click', () => {
    const rating = b.classList.contains('on') ? 0 : +b.dataset.rating;     // clicking the active thumb removes it
    sendFeedback({ ...watched(), seed: F.data.seed, rating });
  }));
  host.querySelector('.reset').addEventListener('click', () => sendFeedback({ ...watched(), action: 'reset' }));
  host.querySelector('#cards').addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (b) location.href = `/?${new URLSearchParams({ f1: b.dataset.a, f2: b.dataset.b, autoplay: 1 })}`;
  });
  window.addEventListener('resize', () => {
    const w = V.box.clientWidth;
    V.renderer.setSize(w, VIEW_H);
    V.camera.aspect = w / VIEW_H;
    V.camera.updateProjectionMatrix();
  });
  setSpeed(1);
  requestAnimationFrame(tick);
}

function setPlaying(on) { V.playing = on; V.pp.textContent = on ? 'Pause' : 'Play'; }
function setSpeed(s) {
  V.speed = s;
  V.host.querySelectorAll('.speed').forEach(b => b.classList.toggle('on', +b.dataset.speed === s));
}

const UP = new THREE.Vector3(0, 1, 0);
function drawFigure(fig, joints) {
  JOINTS.forEach((j, i) => fig.spheres[i].position.copy(joints[j]));
  BONES.forEach(([a, b], i) => {
    const m = fig.bones[i], dir = joints[b].clone().sub(joints[a]), len = dir.length();
    m.position.copy(joints[a]).addScaledVector(dir, 0.5);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(UP, dir.divideScalar(len || 1));
  });
}

function tick(now) {
  if (!V) return;
  // rAF's timestamp can be slightly earlier than the performance.now() taken when the viewer was built
  const dt = Math.max(0, Math.min(0.1, (now - V.last) / 1000));
  V.last = now;
  if (F) {
    if (V.playing) {
      V.g += dt * V.speed;
      if (V.g >= F.end) { V.g = F.end; setPlaying(false); }
    }
    const red = jointsAt('red', V.g), blue = jointsAt('blue', V.g);
    drawFigure(V.figures.red, red);
    drawFigure(V.figures.blue, blue);

    if (V.follow) {
      const want = red.lHip.clone().add(red.rHip).add(blue.lHip).add(blue.rHip).multiplyScalar(0.25);
      want.y = 0.9;
      const step = want.sub(V.controls.target).multiplyScalar(0.06);
      V.controls.target.add(step);
      V.camera.position.add(step);
    }
    if (document.activeElement !== V.scrub) V.scrub.value = V.g;
    updateHud();
  }
  V.controls.update();
  V.renderer.render(V.scene, V.camera);
  requestAnimationFrame(tick);
}

function updateHud() {
  const s = windowCounts(V.g), d = F.data;
  const clock = clockText(V.g);
  if (V.clock.textContent !== clock) V.clock.textContent = clock;
  const head = c => `${esc(d.fighters[c])}<div class="tags">${d.profiles[c].tags.map(esc).join(' · ')}</div>`;
  const rows = ['Strikes', 'Takedowns', 'Knockdowns', 'Sub attempts'];
  const html = `<tr><th></th><th style="color:#ef5350">${head('red')}</th><th style="color:#42a5f5">${head('blue')}</th></tr>` +
    rows.map((r, i) => `<tr><td>${r}</td><td>${s.red[i]}</td><td>${s.blue[i]}</td></tr>`).join('');
  if (V.statsHtml !== html) { V.stats.innerHTML = html; V.statsHtml = html; }
}

// ---------- ratings and recommendations ----------
const watched = () => ({ f1: F.data.fighters.red, f2: F.data.fighters.blue, method: F.data.method, round: F.data.round });

async function showTaste(request) {
  const fight = F;
  const res = await request;
  const data = await res.json();
  if (!V || F !== fight || !res.ok) return;      // another fight was loaded meanwhile, or the request failed
  V.host.querySelectorAll('.rate').forEach(b => b.classList.toggle('on', +b.dataset.rating === data.rating));
  const cards = data.recommendations.map(r => `
    <div class="card">
      <b>${esc(r.fighter_a)} vs ${esc(r.fighter_b)}</b>
      <div>${esc(r.division)} · ${esc(r.winner)} ${Math.round(r.probability * 100)}%</div>
      <div>${r.tags_a.map(esc).join(' · ')}<br>vs ${r.tags_b.map(esc).join(' · ')}</div>
      <div><i>${esc(r.why)}</i></div>
      <button data-a="${esc(r.fighter_a)}" data-b="${esc(r.fighter_b)}">Watch this matchup</button>
    </div>`).join('');
  V.host.querySelector('#cards').innerHTML = cards ? `<h3>Recommended for you</h3>${cards}` : '';
}
const sendFeedback = body => showTaste(fetch('/feedback', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));

function load(data) {
  prepare(data);
  showTaste(fetch(`/recommend?${new URLSearchParams(watched())}`));
  V.g = 0;
  V.follow = true;
  V.scrub.max = F.end;
  V.seed.textContent = `Seed ${data.seed}`;
  setPlaying(true);
}

document.addEventListener('click', async ev => {
  const btn = ev.target.closest('button.play');
  if (!btn) return;
  const host = document.getElementById('viewer');
  const params = new URLSearchParams({
    f1: document.querySelector('input[name=f1]').value, f2: document.querySelector('input[name=f2]').value,
    winner: btn.dataset.winner, method: btn.dataset.method, round: btn.dataset.round,
    seed: Math.floor(Math.random() * 1e6),
  });
  const res = await fetch(`/timeline?${params}`);
  const data = await res.json();
  if (!res.ok) {
    host.innerHTML = `<p class="error">${esc(data.error || 'Could not load fight')}</p>`;
    V = null;
    return;
  }
  if (!V || !host.contains(V.box)) buildViewer(host);
  load(data);
  host.scrollIntoView({ behavior: 'smooth' });
});

// Arriving from a recommendation card: play the most likely outcome (the first row) straight away.
const pageParams = new URLSearchParams(location.search);
if (pageParams.has('autoplay')) {
  pageParams.delete('autoplay');
  history.replaceState(null, '', `?${pageParams}`);
  document.querySelector('button.play')?.click();
}
