// 3D replay of the last 20 seconds of one simulated fight, in real time at 1x.
// Rigged fighters move on the octagon from timeline.py's movement frames: animation clips for guard and
// strikes, planted feet that step one at a time, hand-authored joint poses for grappling, and IK so
// strikes meet the opponent. Everything on screen is a pure function of time `g` (seconds), so scrubbing
// is exact. The only physics (the KO ragdoll) is simulated once on load and replayed from a recording.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';
import { Fighter, JOINTS, LIMBS, MODEL_HEIGHT_CM, loadAssets } from './fighter.js';
import { CAGE_R, buildScene } from './octagon.js';

// ---------- timing (seconds, real time at 1x) ----------
const SPEEDS = [0.25, 0.5, 1];
const TICK = 0.4;                         // must match timeline.py
const STEP_TIME = 0.26;                   // how long a foot is in the air per step
const BOUNCE_HZ = 2.2, BOUNCE = 0.018;
const FADE_IN = 0.15, FADE_OUT = 0.25;    // crossfades between movements
const STRIKE_TIME = { jab: 0.65, cross: 0.8, hook: 0.75, kick: 0.95, leg_kick: 0.85, head_kick: 1.0, knee: 0.7,
                      gstrike_top: 0.5, gstrike_bottom: 0.5 };
// jab and hook use the lead hand, the cross the rear hand
const CLIP_STRIKE = { jab: 'fighting-right-jab', cross: 'fighting-left-jab', hook: 'fighting-right-jab', kick: 'kick-roundhouse',
                      leg_kick: 'kick-roundhouse', head_kick: 'kick-roundhouse' };
const TARGET = { jab: 'head', cross: 'head', hook: 'head', head_kick: 'head', kick: 'spine_02', leg_kick: 'thigh_r',
                 knee: 'spine_02' };
const FEINT_TIME = 0.45, FLINCH_TIME = 0.45, SHOOT_TIME = 0.9, KNOCKDOWN_TIME = 3;
const SUB_TIME = 2.5, TAKEDOWN_BLEND = 0.8, CLINCH_BLEND = 0.45;
const RAISE_DELAY = { 'KO/TKO': 2.5, 'Submission': 6.5, 'Decision': 1.5 };
const SUB_STANDUP = 5;                    // after the tap, both get up this many seconds later
const RAGDOLL_SECONDS = 6, RAGDOLL_HZ = 120;
// width of the body by division, relative to the model
const BULK = { Flyweight: 0.9, Bantamweight: 0.93, Featherweight: 0.95, Lightweight: 0.98, Welterweight: 1.01,
               Middleweight: 1.05, 'Light Heavyweight': 1.1, Heavyweight: 1.18 };

// ---------- scene ----------
const VIEW_H = 520;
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
  knee: P(CLINCH, { rHip: [0.05, 0.98, -0.10], rKnee: [0.45, 1.20, -0.05], rFoot: [0.15, 0.78, -0.08] }),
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
};

// ---------- small math helpers ----------
const clamp01 = t => Math.max(0, Math.min(1, t));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const other = c => (c === 'red' ? 'blue' : 'red');
const lerp = (a, b, t) => a + (b - a) * t;
const lerpRoot = (a, b, t) => ({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
                                 face: a.face + Math.atan2(Math.sin(b.face - a.face), Math.cos(b.face - a.face)) * t });
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- fight model ----------
let F = null;       // the loaded fight
let assets = null;  // model and clips, loaded once
const fighters = {};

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
        body: {}, hits: [] };
  for (const c of ['red', 'blue']) {
    const p = data.profiles[c], s = p.height / MODEL_HEIGHT_CM, bulk = BULK[p.weight_class.replace("Women's ", '')] || 1;
    const mirror = p.stance === 'southpaw' ? 1 : -1;       // the clips lead with the right, so orthodox is mirrored
    F.body[c] = { s, scale: [s * bulk * mirror, s, s * bulk], mirror, phase: c === 'red' ? 0 : 0.7 };
    fighters[c].setBody(F.body[c].scale);
  }

  const add = (who, t, dur, key, opts = {}) =>
    F.actions[who].push({ g: t, dur, key, ground: false, rise: Math.min(0.45, FADE_IN / dur),
                          fall: Math.min(0.55, FADE_OUT / dur), scale: 1, ...opts });
  // strikes are placed so that the moment of contact falls exactly on the event time
  const strike = (who, e, key, opts = {}) => {
    const dur = STRIKE_TIME[key], clip = CLIP_STRIKE[key];
    const contact = clip ? fighters[who].strikes[clip].at : 0.45;
    add(who, e.t - dur * contact, dur, key, { impact: e.t, contact, landed: e.landed, ...opts });
  };
  for (const e of events) {
    const a = e.actor, b = a && other(a), gi = F.groundAt(e.t + 0.01);
    if (STAND_STRIKES.includes(e.type)) {
      strike(a, e, e.type);
      if (e.landed) {
        const body = e.type === 'kick' || e.type === 'knee';
        add(b, e.t - 0.04, 0.55, body ? 'hit-chest' : 'hit-head', { scale: e.type === 'leg_kick' ? 0.45 : 1 });
        F.hits.push({ t: e.t, by: a, type: e.type });
      } else {
        add(b, e.t - 0.3, 0.7, 'defend', { scale: 0.85 });
      }
    } else if (e.type === 'ground_strike' && gi) {
      strike(a, e, a === gi.top ? 'gstrike_top' : 'gstrike_bottom', { ground: true });
    } else if (e.type === 'feint') {
      if (e.style === 'level') add(a, e.t, FEINT_TIME + 0.15, 'shoot', { scale: 0.4 });
      else add(a, e.t, FEINT_TIME, 'jab', { scale: 0.35, contact: fighters[a].strikes[CLIP_STRIKE.jab].at });
    } else if (e.type === 'flinch') {
      add(a, e.t, FLINCH_TIME, 'hit-head', { scale: 0.4 });
    } else if (e.type === 'takedown') {
      add(a, e.t - 0.35, SHOOT_TIME, 'shoot');
      if (!e.landed) add(b, e.t - 0.15, SHOOT_TIME, 'sprawl');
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

// Hip position on the mat at time g: a smooth curve through the timeline's movement frames.
function frameRoot(who, i) {
  const fr = F.data.frames[Math.max(0, Math.min(i, F.data.frames.length - 1))];
  return fr[who];
}
function rootAt(who, g) {
  const t = Math.min(g, F.win) / TICK, i = Math.floor(t), k = t - i;
  const p = [i - 1, i, i + 1, i + 2].map(n => frameRoot(who, n));
  // Catmull-Rom spline: continuous velocity, so fighters don't stop dead on every beat
  const at = d => 0.5 * (2 * p[1][d] + (p[2][d] - p[0][d]) * k + (2 * p[0][d] - 5 * p[1][d] + 4 * p[2][d] - p[3][d]) * k * k
                         + (3 * p[1][d] - p[0][d] - 3 * p[2][d] + p[3][d]) * k * k * k);
  return { x: at(0), z: at(1) };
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
  const s = F.body[gi.top].s;
  return who === gi.top ? { x: mx + Math.cos(a) * 0.35 * s, z: mz + Math.sin(a) * 0.35 * s, face: a + Math.PI }
                        : { x: mx, z: mz, face: a };
}

// Every action under way at g, oldest first, each with its crossfade weight and progress 0..1.
function activeActions(who, g) {
  const out = [];
  for (const a of F.actions[who]) {
    if (a.g > g) break;
    const p = (g - a.g) / a.dur;
    if (p > 1) continue;
    let w = p < a.rise ? smooth(p / a.rise) : p > 1 - a.fall ? smooth((1 - p) / a.fall) : 1;
    if (a.key === 'tap') w *= 0.5 + 0.5 * Math.abs(Math.sin(g * 9));
    out.push({ ...a, p, w: w * a.scale });
  }
  return out;
}

const blendIn = (iv, g, span) => (iv ? smooth(Math.min((g - iv.start) / span, (iv.end - g) / span)) : 0);
// 1 at the moment of contact, easing to 0 a short time either side
const around = (g, t, before = 0.16, after = 0.2) => smooth(1 - Math.abs(g - t) / (g < t ? before : after));

// [forward, up, left] pose of a 180 cm fighter -> the model's own frame
function jointTargets(pose) {
  const out = {};
  for (const j of JOINTS) out[j] = new THREE.Vector3(pose[j][2], pose[j][1] * 1.015, pose[j][0]);
  return out;
}

// Where the fighter stands, including the ground position, plus the step-in that closes distance for a strike.
function rootFor(who, g, acts, k, gi) {
  let root = standingAt(who, g);
  if (k > 0) root = lerpRoot(root, groundSpot(gi, who), k);
  const opp = rootAt(other(who), g), lunge = new THREE.Vector3();
  for (const a of acts) {
    if (a.impact === undefined || a.ground) continue;
    const dx = opp.x - root.x, dz = opp.z - root.z, d = Math.hypot(dx, dz) || 1;
    const ideal = (CLIP_STRIKE[a.key] || '').startsWith('kick') ? 1.15 : a.key === 'knee' ? 0.7 : 1.05;
    const step = Math.max(-0.1, Math.min(0.5, d - ideal * F.body[who].s)) * around(g, a.impact, 0.3, 0.35) * (1 - k);
    lunge.x += dx / d * step;
    lunge.z += dz / d * step;
  }
  return { root: { ...root, x: root.x + lunge.x, z: root.z + lunge.z }, lunge };
}

// Apply every layer of movement to one fighter at time g (everything except reaching for the opponent).
function pose(who, g) {
  const f = fighters[who], body = F.body[who];
  const acts = activeActions(who, g);
  const gi = F.groundAt(g), k = blendIn(gi, g, TAKEDOWN_BLEND);
  const { root, lunge } = rootFor(who, g, acts, k, gi);
  f.place(root);

  const idle = f.clips['fighting-idle'].duration;
  f.sample('fighting-idle', (g + body.phase) % idle, 1);

  const raiseAt = F.win + RAISE_DELAY[F.data.method];
  if (g > raiseAt) {
    const clip = who === F.winner ? 'victory' : 'idle-a';
    f.sample(clip, (g - raiseAt) % f.clips[clip].duration, smooth((g - raiseAt) / 0.6));
  }

  const kc = blendIn(F.clinchAt(g), g, CLINCH_BLEND);
  if (kc > 0) f.matchJoints(jointTargets(CLINCH), kc);
  if (k > 0) f.matchJoints(jointTargets(who === gi.top ? TOP : BOTTOM), k);

  let legBusy = 0;
  for (const a of acts) {
    const w = a.w * (a.ground ? k : 1 - k);
    if (w <= 0) continue;
    if (CLIP_STRIKE[a.key]) {
      const name = CLIP_STRIKE[a.key], dur = f.clips[name].duration;
      f.sample(name, a.p * dur, w);
    } else if (f.clips[a.key]) {
      f.sample(a.key, a.p * f.clips[a.key].duration, w);
    } else {
      f.matchJoints(jointTargets(POSES[a.key]), w);
    }
    if (LEG_ACTIONS.includes(a.key)) legBusy = Math.max(legBusy, w);
  }

  const plant = (1 - k) * (1 - legBusy) * (g < F.win + RAISE_DELAY[F.data.method] ? 1 : 0);
  if (plant > 0) {
    // a light bounce on the balls of the feet while the feet themselves stay put
    if (g < F.win) f.bones.pelvis.position.z -= BOUNCE * plant * (0.5 + 0.5 * Math.sin(2 * Math.PI * BOUNCE_HZ * g + body.phase * 4));
    // the lead (right, before mirroring) foot steps in with a strike and the rear foot follows
    for (const [foot, share] of [['rFoot', 1], ['lFoot', 0.65]]) {
      f.reach(foot[0] + 'Leg', plantedFoot(who, foot, g).addScaledVector(lunge, share), plant, true);
    }
  }
  return acts.map(a => ({ ...a, w: a.w * (a.ground ? k : 1 - k) }));
}

// Bring fist, shin or knee onto the opponent at the moment of contact.
function strikeReach(who, g, acts) {
  const f = fighters[who], opp = fighters[other(who)];
  for (const a of acts) {
    if (a.impact === undefined || a.ground) continue;
    const w = around(g, a.impact) * a.w;
    if (w <= 0) continue;
    const limb = a.key === 'knee' ? null : f.strikes[CLIP_STRIKE[a.key]].limb;
    if (!limb) continue;
    const target = opp.worldPos(TARGET[a.key]);
    if (TARGET[a.key] === 'head') target.y += 0.06;
    const from = f.worldPos(LIMBS[limb][0]);
    const toward = target.clone().sub(from).normalize();
    target.addScaledVector(toward, -0.1);          // stop at the surface, not the centre
    if (!a.landed) target.y += 0.22;                       // a miss sails past
    if (a.key === 'hook') {                                // swing round from the outside
      const outward = from.clone().sub(f.worldPos('spine_03')).setY(0).normalize();
      target.addScaledVector(outward, g < a.impact ? 0.45 * smooth((a.impact - g) / 0.16) + 0.08 : 0.08);
    }
    f.reach(limb, target, w * (limb.endsWith('Leg') ? 0.85 : 0.95));
  }
}

function poseBoth(g) {
  const acts = {};
  for (const c of ['red', 'blue']) {
    if (F.ragdoll && c === F.loser && g >= F.win) applyRagdoll(g);
    else acts[c] = pose(c, g);
  }
  for (const c of ['red', 'blue']) if (acts[c]) strikeReach(c, g, acts[c]);
}

// Where each foot is planted after every beat. A foot only moves when the fighter steps:
// on each beat with movement, one foot (alternating) steps to its new stance spot.
function plantFeet(who) {
  const f = fighters[who], frames = F.data.frames, out = [];
  let lead = 'lFoot', last = null;
  for (let i = 0; i < frames.length; i++) {
    f.place(standingAt(who, i * TICK));
    const ideal = { lFoot: f.model.localToWorld(f.stanceFeet.lFoot.clone()), rFoot: f.model.localToWorld(f.stanceFeet.rFoot.clone()) };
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

function plantedFoot(who, foot, g) {
  const plants = F.plants[who], t = Math.min(g, F.win) / TICK, i = Math.min(Math.floor(t), plants.length - 1);
  const next = plants[Math.min(i + 1, plants.length - 1)];
  const cur = plants[i][foot].clone();
  if (!next.moving.includes(foot) || i + 1 >= plants.length) return cur;
  const p = smooth((t - i) * TICK / STEP_TIME);
  const pos = cur.lerp(next[foot], p);
  pos.y += 0.07 * Math.sin(Math.PI * p);
  return pos;
}

// KO: the loser becomes a ragdoll (spheres at the joints held together by distance constraints).
// Simulated once from the exact pose at impact, recorded at RAGDOLL_HZ, then replayed so scrubbing is exact.
function recordRagdoll() {
  const g0 = F.win, back = 0.1;
  const joints = g => {
    const acts = {};
    for (const c of ['red', 'blue']) acts[c] = pose(c, g);
    for (const c of ['red', 'blue']) strikeReach(c, g, acts[c]);
    return fighters[F.loser].worldJoints();
  };
  const p0 = joints(g0 - back), p1 = joints(g0 - 1e-3);
  const start = { root: fighters[F.loser].model.position.clone(), turn: fighters[F.loser].model.rotation.y };
  const win = standingAt(F.winner, g0), lose = standingAt(F.loser, g0);
  const push = new THREE.Vector3(lose.x - win.x, 0, lose.z - win.z).normalize();

  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 30;
  world.defaultContactMaterial.friction = 0.9;
  world.defaultContactMaterial.restitution = 0.02;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), collisionFilterGroup: 1 });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);

  const bodies = {};
  for (const j of JOINTS) {
    const upper = ['head', 'neck', 'lSh', 'rSh'].includes(j);
    const radius = j === 'head' ? 0.12 : /Sh|Hip|neck/.test(j) ? 0.11 : 0.06;
    const v = p1[j].clone().sub(p0[j]).multiplyScalar(0.4 / back).addScaledVector(push, upper ? 1.4 : 0.35);
    const body = new CANNON.Body({
      mass: j === 'head' ? 3 : 1.5, shape: new CANNON.Sphere(radius),
      position: new CANNON.Vec3(p1[j].x, Math.max(p1[j].y, radius), p1[j].z),
      velocity: new CANNON.Vec3(v.x, v.y, v.z), linearDamping: 0.4,
      collisionFilterGroup: 2, collisionFilterMask: 1,       // joints only collide with the mat
    });
    world.addBody(body);
    bodies[j] = body;
  }
  for (const [a, b] of [...BONES, ...BRACES]) world.addConstraint(new CANNON.DistanceConstraint(bodies[a], bodies[b]));

  const frames = [];
  const snap = () => frames.push(JOINTS.map(j => bodies[j].position.clone()));
  snap();
  const fence = CAGE_R * Math.cos(Math.PI / 8) - 0.12;    // the cage stops the body sliding out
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
  return { frames, start };
}

function applyRagdoll(g) {
  const { frames, start } = F.ragdoll, f = fighters[F.loser];
  const x = clamp01((g - F.win) / RAGDOLL_SECONDS) * (frames.length - 1);
  const i = Math.floor(x), t = x - i, a = frames[i], b = frames[Math.min(i + 1, frames.length - 1)];
  f.model.position.copy(start.root);
  f.model.rotation.y = start.turn;
  f.model.updateMatrixWorld(true);
  const target = {};
  JOINTS.forEach((j, n) => {
    target[j] = f.model.worldToLocal(new THREE.Vector3(lerp(a[n].x, b[n].x, t), lerp(a[n].y, b[n].y, t), lerp(a[n].z, b[n].z, t)));
  });
  f.sample('fighting-idle', 0, 1);
  f.matchJoints(target, 1);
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
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ICONS = `<span class="swap" aria-hidden="true">
  <svg class="i-pause" viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>
  <svg class="i-play" viewBox="0 0 16 16"><path d="M5 3l8 5-8 5z" fill="currentColor"/></svg></span>`;

function buildViewer(host) {
  host.innerHTML = `
    <section class="viewer">
      <div id="fv">
        <div class="hud clock"></div>
        <table class="hud stats"></table>
        <div class="tag red"></div><div class="tag blue"></div>
        <div class="hud hint">Drag to orbit, double-click to follow</div>
      </div>
      <div id="fc">
        <input type="range" class="scrub" min="0" step="0.01" value="0" aria-label="Fight time">
        <button class="pp playing" aria-label="Pause">${ICONS}</button>
        ${SPEEDS.map(s => `<button class="speed" data-speed="${s}" aria-pressed="false">${s}x</button>`).join('')}
        <button class="replay">Replay</button>
        <span class="seed"></span>
      </div>
      <div id="fr">
        <span>Enjoy this fight?</span>
        <button class="rate" data-rating="1" aria-pressed="false">Like</button>
        <button class="rate" data-rating="-1" aria-pressed="false">Dislike</button>
        <button class="reset">Reset my taste</button>
      </div>
    </section>
    <div id="cards"></div>`;
  const box = host.querySelector('#fv');

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  box.prepend(renderer.domElement);
  const { scene, cull } = buildScene(renderer);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0.6, 1.9, 5.2);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.95, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.minDistance = 2;
  controls.maxDistance = 14;

  for (const c of ['red', 'blue']) scene.add(fighters[c].model);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
  scene.add(flash);

  V = { host, box, renderer, scene, cull, camera, controls, flash, follow: true, playing: true, speed: 1, g: 0, zoom: 0,
        clock: box.querySelector('.clock'), stats: box.querySelector('.stats'),
        tags: { red: box.querySelector('.tag.red'), blue: box.querySelector('.tag.blue') },
        scrub: host.querySelector('.scrub'), pp: host.querySelector('.pp'),
        seed: host.querySelector('.seed'), last: performance.now() };

  const resize = () => {
    const w = V.box.clientWidth, h = Math.min(VIEW_H, Math.max(320, w * 0.62));
    V.renderer.setSize(w, h);
    V.camera.aspect = w / h;
    V.camera.fov = w < 600 ? 50 : 38;
    V.camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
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
    const rating = b.classList.contains('on') ? 0 : +b.dataset.rating;     // clicking the active button removes it
    sendFeedback({ ...watched(), seed: F.data.seed, rating });
  }));
  host.querySelector('.reset').addEventListener('click', () => sendFeedback({ ...watched(), action: 'reset' }));
  host.querySelector('#cards').addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (b) location.href = `/?${new URLSearchParams({ f1: b.dataset.a, f2: b.dataset.b, autoplay: 1 })}`;
  });
  setSpeed(1);
  requestAnimationFrame(tick);
}

function setPlaying(on) {
  V.playing = on;
  V.pp.classList.toggle('playing', on);
  V.pp.setAttribute('aria-label', on ? 'Pause' : 'Play');
}
function setSpeed(s) {
  V.speed = s;
  V.host.querySelectorAll('.speed').forEach(b => {
    b.classList.toggle('on', +b.dataset.speed === s);
    b.setAttribute('aria-pressed', +b.dataset.speed === s);
  });
}

// The finish gets a brief slow motion and push-in, unless the viewer has taken the camera or prefers less motion.
const cinematic = g => (V.follow && !reducedMotion.matches && F.data.method !== 'Decision'
  ? smooth(Math.min((g - (F.win - 0.9)) / 0.4, (F.win + 1.6 - g) / 0.8)) : 0);

function drawFlash(g) {
  const hit = F.hits.find(h => g >= h.t && g < h.t + 0.16);
  V.flash.visible = !!hit && !reducedMotion.matches;
  if (!V.flash.visible) return;
  const p = (g - hit.t) / 0.16;
  const limb = hit.type === 'knee' ? 'lLeg' : fighters[hit.by].strikes[CLIP_STRIKE[hit.type]].limb;
  V.flash.position.copy(fighters[hit.by].worldPos(LIMBS[limb][hit.type === 'knee' ? 1 : 2]));
  V.flash.scale.setScalar(0.07 + 0.12 * p);
  V.flash.material.opacity = 0.55 * (1 - p);
}

function frame(g) {
  poseBoth(g);
  drawFlash(g);
  const red = fighters.red.worldPos('pelvis'), blue = fighters.blue.worldPos('pelvis');
  if (V.follow) {
    const want = red.clone().add(blue).multiplyScalar(0.5);
    want.y = 0.95;
    const step = want.sub(V.controls.target).multiplyScalar(0.06);
    V.controls.target.add(step);
    V.camera.position.add(step);
  }
  const push = 1 - 0.22 * cinematic(g);
  const offset = V.camera.position.clone().sub(V.controls.target);
  V.camera.position.copy(V.controls.target).addScaledVector(offset, push / (1 - V.zoom));
  V.zoom = 1 - push;
  V.controls.update();
  V.cull(V.camera);
  V.renderer.render(V.scene, V.camera);
  drawTags();
}

function drawTags() {
  const w = V.renderer.domElement.clientWidth, h = V.renderer.domElement.clientHeight;
  for (const c of ['red', 'blue']) {
    const p = fighters[c].worldPos('head_leaf');
    p.y += 0.2;
    p.project(V.camera);
    const el = V.tags[c];
    el.hidden = p.z > 1;
    el.style.transform = `translate(${(p.x + 1) / 2 * w}px, ${(1 - p.y) / 2 * h}px) translate(-50%, -100%)`;
    const last = F.data.fighters[c].split(' ').slice(-1)[0];
    if (el.textContent !== last) el.textContent = last;
  }
}

function tick(now) {
  if (!V) return;
  // rAF's timestamp can be slightly earlier than the performance.now() taken when the viewer was built
  const dt = Math.max(0, Math.min(0.1, (now - V.last) / 1000));
  V.last = now;
  if (F) {
    if (V.playing) {
      V.g += dt * V.speed * (1 - 0.6 * cinematic(V.g));
      if (V.g >= F.end) { V.g = F.end; setPlaying(false); }
    }
    frame(V.g);
    if (document.activeElement !== V.scrub) V.scrub.value = V.g;
    updateHud();
  }
  requestAnimationFrame(tick);
}

function updateHud() {
  const s = windowCounts(V.g), d = F.data;
  const clock = clockText(V.g);
  if (V.clock.textContent !== clock) V.clock.textContent = clock;
  const head = c => `<th class="${c}">${esc(d.fighters[c].split(' ').slice(-1)[0])}</th>`;
  const rows = ['Strikes', 'Takedowns', 'Knockdowns', 'Sub attempts'];
  const html = `<tr><th></th>${head('red')}${head('blue')}</tr>` +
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
  V.host.querySelectorAll('.rate').forEach(b => {
    b.classList.toggle('on', +b.dataset.rating === data.rating);
    b.setAttribute('aria-pressed', +b.dataset.rating === data.rating);
  });
  const cards = data.recommendations.map((r, i) => `
    <article class="card" style="--i:${i}">
      <h3><span class="red">${esc(r.fighter_a)}</span> vs <span class="blue">${esc(r.fighter_b)}</span></h3>
      <p>${esc(r.division)}. ${esc(r.winner)} wins ${Math.round(r.probability * 100)}%</p>
      <p class="muted">${r.tags_a.map(esc).join(', ')} against ${r.tags_b.map(esc).join(', ')}</p>
      <p class="muted">${esc(r.why)}</p>
      <button data-a="${esc(r.fighter_a)}" data-b="${esc(r.fighter_b)}">Watch this matchup</button>
    </article>`).join('');
  const html = cards ? `<h2>Recommended for you</h2><div class="grid">${cards}</div>` : '';
  if (V.cardsHtml !== html) { V.host.querySelector('#cards').innerHTML = html; V.cardsHtml = html; }   // only animate new picks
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

async function ensureAssets() {
  if (assets) return;
  assets = await loadAssets();
  for (const c of ['red', 'blue']) fighters[c] = new Fighter(assets, c);
}

function showMessage(host, text, kind = 'error') {
  host.innerHTML = `<p class="${kind}" role="status">${esc(text)}</p>`;
  V = null;
  F = null;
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
  try {
    if (!assets) showMessage(host, 'Loading the fighters', 'muted');
    await ensureAssets();
    const res = await fetch(`/timeline?${params}`);
    const data = await res.json();
    if (!res.ok) return showMessage(host, data.error || 'Could not load this fight. Try Simulate again.');
    if (!V || !host.contains(V.box)) buildViewer(host);
    load(data);
    host.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  } catch (err) {
    console.error(err);
    showMessage(host, 'Could not load the fight viewer. Reload the page and try again.');
  }
});

// Arriving from a recommendation card: play the most likely outcome (the first row) straight away.
const pageParams = new URLSearchParams(location.search);
if (pageParams.has('autoplay')) {
  pageParams.delete('autoplay');
  history.replaceState(null, '', `?${pageParams}`);
  document.querySelector('button.play')?.click();
}
