// 3D replay of one simulated fight: stick figures with red/blue joint markers in an octagon.
// Everything on screen is a pure function of fight time `g` (seconds), so scrubbing is exact.
// The only physics (the KO ragdoll) is simulated once on load and replayed from a recording.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';

// ---------- timing (fight seconds) ----------
const FIGHT_PER_REAL = 10;            // at 1x a 5-minute round plays in 30 s
const SPEEDS = [0.25, 0.5, 1, 2, 4];
const INTRO = 10, BREAK = 30, OUTRO = 50;
const STRIKE_TIME = 4, REACT_TIME = 2.5, SHOOT_TIME = 4, KNOCKDOWN_TIME = 12, SUB_TIME = 6, SUB_HOLD = 12;
const TAKEDOWN_BLEND = 3, CORNER_WALK = 8;
const RAISE_DELAY = { 'KO/TKO': 15, 'Submission': SUB_HOLD + 3, 'Decision': 8 };
const RAGDOLL_SECONDS = 4, RAGDOLL_HZ = 120;

// ---------- scene ----------
const CAGE_R = 4.5, CORNER_R = 3.7, VIEW_H = 480;
const COLORS = { red: 0xe53935, blue: 0x1e88e5 };
const CORNERS = { red: { x: -CORNER_R, z: 0 }, blue: { x: CORNER_R, z: 0 } };
const JOINTS = ['head', 'neck', 'lSh', 'rSh', 'lEl', 'rEl', 'lFist', 'rFist',
                'lHip', 'rHip', 'lKnee', 'rKnee', 'lFoot', 'rFoot'];
const BONES = [['head', 'neck'], ['neck', 'lSh'], ['neck', 'rSh'], ['lSh', 'lEl'], ['lEl', 'lFist'],
               ['rSh', 'rEl'], ['rEl', 'rFist'], ['lSh', 'lHip'], ['rSh', 'rHip'], ['lHip', 'rHip'],
               ['lHip', 'lKnee'], ['lKnee', 'lFoot'], ['rHip', 'rKnee'], ['rKnee', 'rFoot']];
const BRACES = [['lSh', 'rHip'], ['rSh', 'lHip'], ['head', 'lSh'], ['head', 'rSh'], ['neck', 'lHip'], ['neck', 'rHip']];
const STAND_STRIKES = ['jab', 'cross', 'hook', 'kick', 'knee'];
const STRIKE_TYPES = [...STAND_STRIKES, 'ground_strike'];
const STRIKE_NAMES = { jab: 'a jab', cross: 'a right hand', hook: 'a left hook', kick: 'a body kick', knee: 'a knee' };

// ---------- poses: joint -> [forward, up, left] in metres, fighter facing +forward ----------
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
  knee: P(STANCE, { head: [0.15, 1.62, 0], lEl: [0.35, 1.35, 0.20], rEl: [0.35, 1.35, -0.20],
    lFist: [0.55, 1.55, 0.10], rFist: [0.55, 1.55, -0.10],
    rHip: [0.05, 0.98, -0.10], rKnee: [0.45, 1.25, -0.05], rFoot: [0.15, 0.80, -0.08] }),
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
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, t) => a + (b - a) * t;
const lerpRoot = (a, b, t) => ({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), face: a.face + wrapAngle(b.face - a.face) * t });
function lerpPose(a, b, t) {
  if (t <= 0) return a;
  const out = {};
  for (const j of JOINTS) out[j] = [lerp(a[j][0], b[j][0], t), lerp(a[j][1], b[j][1], t), lerp(a[j][2], b[j][2], t)];
  return out;
}
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- fight model: everything is a function of fight time g ----------
let F = null;  // the loaded fight

function prepare(data) {
  const lens = data.round_lengths, n = lens.length, starts = [];
  let acc = INTRO;
  lens.forEach((len, i) => { starts.push(acc); acc += len + (i < n - 1 ? BREAK : 0); });
  const finishG = starts[n - 1] + data.finish_time;
  const events = data.events.map(e => ({ ...e, g: starts[e.round - 1] + e.t }));

  const grounds = [];
  let open = null;
  for (const e of events) {
    if (e.type === 'takedown' && e.landed && !open) grounds.push(open = { start: e.g, end: Infinity, top: e.actor });
    else if (e.type === 'standup' && open) { open.end = e.g; open = null; }
  }
  if (open) open.end = finishG + SUB_HOLD;
  const groundAt = g => grounds.find(i => g >= i.start && g <= i.end) || null;

  const actions = { red: [], blue: [] };
  const add = (who, g, dur, key, opts = {}) =>
    actions[who].push({ g, dur, key, ground: false, rise: 0.35, fall: 0.65, ...opts });
  const strike = (who, g, key, opts) => add(who, g - STRIKE_TIME * 0.35, STRIKE_TIME, key, opts);  // impact at g
  for (const e of events) {
    const a = e.actor, b = a && other(a), gi = groundAt(e.g + 0.01);
    if (STAND_STRIKES.includes(e.type)) {
      strike(a, e.g, e.type);
      if (e.landed) add(b, e.g, REACT_TIME, 'react', { rise: 0.2, fall: 0.8 });
    } else if (e.type === 'ground_strike' && gi) {
      strike(a, e.g, a === gi.top ? 'gstrike_top' : 'gstrike_bottom', { ground: true });
    } else if (e.type === 'takedown' && !e.landed) {
      add(a, e.g - 1, SHOOT_TIME, 'shoot');
      add(b, e.g - 0.5, SHOOT_TIME, 'sprawl');
    } else if (e.type === 'knockdown') {
      strike(a, e.g, 'hook');
      add(b, e.g, KNOCKDOWN_TIME, 'down', { rise: 0.1, fall: 0.4 });
    } else if (e.type === 'sub_attempt' && gi) {
      add(a, e.g, SUB_TIME, a === gi.top ? 'sub_top' : 'sub_bottom', { ground: true, rise: 0.3, fall: 0.3 });
    } else if (e.type === 'finish_ko') {
      strike(a, e.g, 'hook');
    } else if (e.type === 'finish_sub') {
      add(a, e.g - 1, SUB_HOLD, 'sub_top', { ground: true, rise: 0.1, fall: 0.1 });
      add(b, e.g, SUB_HOLD - 3, 'tap', { ground: true, rise: 0.1, fall: 0.1 });
    }
  }
  for (const c of ['red', 'blue']) actions[c].sort((x, y) => x.g - y.g);

  F = { data, lens, starts, n, finishG, total: finishG + OUTRO, events, grounds, groundAt, actions,
        winner: data.winner, loser: other(data.winner), ragdoll: null };
  if (data.method === 'KO/TKO') F.ragdoll = recordRagdoll();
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
  if (a.key === 'tap') w *= 0.5 + 0.5 * Math.abs(Math.sin(g * 2.5));
  return { key: a.key, ground: a.ground, w };
}

function strikeReach(g) {
  let r = 0;
  for (const c of ['red', 'blue']) {
    const a = activeAction(c, g);
    if (a && STAND_STRIKES.includes(a.key)) r = Math.max(r, a.w);
  }
  return r;
}

// Where both fighters stand while trading on the feet: they circle a drifting midpoint.
function standing(gRaw, withReach = true) {
  const g = Math.min(gRaw, F.finishG);
  const mx = 1.2 * Math.sin(0.011 * g), mz = 1.0 * Math.sin(0.017 * g + 1);
  const th = 0.6 * Math.sin(0.009 * g) + 0.004 * g;
  const d = 1.05 - (withReach ? 0.25 * strikeReach(g) : 0);
  const ux = Math.cos(th), uz = Math.sin(th);
  return { red: { x: mx - ux * d / 2, z: mz - uz * d / 2, face: th },
           blue: { x: mx + ux * d / 2, z: mz + uz * d / 2, face: th + Math.PI } };
}

// Bottom fighter on his back where the takedown happened, top fighter kneeling in his guard.
function groundSpot(gi, who) {
  const s = standing(gi.start, false), top = s[gi.top], bot = s[other(gi.top)];
  const mx = (top.x + bot.x) / 2, mz = (top.z + bot.z) / 2;
  const a = Math.atan2(top.z - bot.z, top.x - bot.x);
  return who === gi.top ? { x: mx + Math.cos(a) * 0.35, z: mz + Math.sin(a) * 0.35, face: a + Math.PI }
                        : { x: mx, z: mz, face: a };
}

function cornerWeight(g) {
  if (g < INTRO) return smooth((INTRO - g) / (INTRO - 2));
  for (let i = 0; i < F.n - 1; i++) {
    const a = F.starts[i] + F.lens[i], b = a + BREAK;
    if (g >= a && g <= b) return smooth(Math.min((g - a) / CORNER_WALK, (b - g) / CORNER_WALK));
  }
  return 0;
}

function fighterPose(who, g) {
  let root = standing(g)[who];
  let pose = STANCE;

  const raiseAt = F.finishG + RAISE_DELAY[F.data.method];
  if (g > raiseAt) pose = lerpPose(STANCE, who === F.winner ? POSES.raise : RELAX, smooth((g - raiseAt) / 3));

  const c = cornerWeight(g);
  if (c > 0) {
    const cp = CORNERS[who];
    root = lerpRoot(root, { ...cp, face: Math.atan2(-cp.z, -cp.x) }, c);
    pose = lerpPose(pose, RELAX, c);
  }

  const gi = F.groundAt(g);
  let k = 0;
  if (gi) {
    k = smooth(Math.min((g - gi.start) / TAKEDOWN_BLEND, (gi.end - g) / TAKEDOWN_BLEND));
    root = lerpRoot(root, groundSpot(gi, who), k);
    pose = lerpPose(pose, who === gi.top ? TOP : BOTTOM, k);
  }

  const act = activeAction(who, g);
  if (act) pose = lerpPose(pose, POSES[act.key], act.w * (act.ground ? k : 1 - k));
  return { root, pose };
}

function toWorld({ root, pose }) {
  const fx = Math.cos(root.face), fz = Math.sin(root.face);
  const out = {};
  for (const j of JOINTS) {
    const [x, y, z] = pose[j];
    out[j] = new THREE.Vector3(root.x + x * fx + z * fz, y, root.z + x * fz - z * fx);
  }
  return out;
}

// KO: the loser becomes a ragdoll (joint spheres held together by distance constraints).
// Simulated once, recorded at RAGDOLL_HZ, then replayed so scrubbing is exact.
function recordRagdoll() {
  const g0 = F.finishG, back = 0.5;
  const p1 = toWorld(fighterPose(F.loser, g0)), p0 = toWorld(fighterPose(F.loser, g0 - back));
  const win = standing(g0)[F.winner], lose = standing(g0)[F.loser];
  const push = new THREE.Vector3(lose.x - win.x, 0, lose.z - win.z).normalize();

  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.solver.iterations = 20;
  world.defaultContactMaterial.friction = 0.6;
  world.defaultContactMaterial.restitution = 0.05;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);

  const bodies = {};
  for (const j of JOINTS) {
    const upper = ['head', 'neck', 'lSh', 'rSh'].includes(j);
    const v = p1[j].clone().sub(p0[j]).multiplyScalar(0.3 * FIGHT_PER_REAL / back)
      .addScaledVector(push, upper ? 2.5 : 0.8);
    const body = new CANNON.Body({
      mass: j === 'head' ? 3 : 1.5, shape: new CANNON.Sphere(j === 'head' ? 0.11 : 0.05),
      position: new CANNON.Vec3(p1[j].x, Math.max(p1[j].y, 0.06), p1[j].z),
      velocity: new CANNON.Vec3(v.x, v.y, v.z), linearDamping: 0.2,
    });
    world.addBody(body);
    bodies[j] = body;
  }
  for (const [a, b] of [...BONES, ...BRACES]) world.addConstraint(new CANNON.DistanceConstraint(bodies[a], bodies[b]));

  const frames = [];
  const snap = () => frames.push(JOINTS.map(j => bodies[j].position.clone()));
  snap();
  for (let i = 0; i < RAGDOLL_SECONDS * RAGDOLL_HZ; i++) { world.step(1 / RAGDOLL_HZ); snap(); }
  return frames;
}

function ragdollJoints(g) {
  const f = clamp01((g - F.finishG) / FIGHT_PER_REAL / RAGDOLL_SECONDS) * (F.ragdoll.length - 1);
  const i = Math.floor(f), t = f - i, a = F.ragdoll[i], b = F.ragdoll[Math.min(i + 1, F.ragdoll.length - 1)];
  const out = {};
  JOINTS.forEach((j, n) => { out[j] = new THREE.Vector3(lerp(a[n].x, b[n].x, t), lerp(a[n].y, b[n].y, t), lerp(a[n].z, b[n].z, t)); });
  return out;
}

function jointsAt(who, g) {
  if (F.ragdoll && who === F.loser && g >= F.finishG) return ragdollJoints(g);
  return toWorld(fighterPose(who, g));
}

// ---------- HUD text ----------
function describe(e) {
  const name = F.data.fighters[e.actor], opp = e.actor && F.data.fighters[other(e.actor)];
  if (STAND_STRIKES.includes(e.type)) return e.landed ? `${name} lands ${STRIKE_NAMES[e.type]}` : null;
  switch (e.type) {
    case 'takedown': return e.landed ? `${name} takes ${opp} down` : `${opp} stuffs a takedown from ${name}`;
    case 'standup': return 'Back to the feet';
    case 'knockdown': return `${name} drops ${opp}!`;
    case 'sub_attempt': return `${name} attempts a submission`;
    case 'bell': return `End of round ${e.round}`;
    case 'finish_ko': return `${name} knocks out ${opp}!`;
    case 'finish_sub': return `${opp} taps! ${name} wins by submission`;
    case 'decision': return `${name} wins by decision`;
  }
  return null;
}

function clockText(g) {
  if (g >= F.finishG) {
    return `FINAL · ${F.data.fighters[F.winner]} wins by ${F.data.method} · R${F.n} ${fmt(F.data.finish_time)}`;
  }
  if (g < INTRO) return 'Round 1 · 0:00';
  for (let i = 0; i < F.n; i++) {
    const s = F.starts[i], len = F.lens[i];
    if (g < s + len) return `Round ${i + 1} · ${fmt(Math.max(0, g - s))}`;
    if (g < s + len + BREAK) return `Between rounds ${i + 1} and ${i + 2}`;
  }
  return '';
}

function hudStats(g) {
  const s = { red: [0, 0, 0, 0], blue: [0, 0, 0, 0] };
  const ticker = [];
  for (const e of F.events) {
    if (e.g > g) break;
    if (e.actor && e.landed) {
      if (STRIKE_TYPES.includes(e.type) || e.type === 'finish_ko') s[e.actor][0]++;
      if (e.type === 'takedown') s[e.actor][1]++;
      if (e.type === 'knockdown') s[e.actor][2]++;
      if (e.type === 'sub_attempt') s[e.actor][3]++;
    }
    const text = e.type !== 'ground_strike' && describe(e);
    if (text) ticker.push(`R${e.round} ${fmt(e.t)} — ${text}`);
  }
  return { s, ticker: ticker.slice(-5).reverse() };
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
      #fv .stats td, #fv .stats th { padding: 1px 6px; border: 0; text-align: right; }
      #fv .stats th:first-child, #fv .stats td:first-child { text-align: left; }
      #fv .ticker { bottom: 10px; left: 10px; max-width: 70%; }
      #fv .ticker div:first-child { font-weight: 600; }
      #fv .hint { bottom: 10px; right: 10px; opacity: .7; }
      #fc { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 10px 0 40px; }
      #fc button { font-size: 14px; padding: 5px 10px; margin: 0; }
      #fc button.on { background: #333; color: #fff; }
      #fc input[type=range] { flex: 1 1 100%; margin: 4px 0; }
      #fc .seed { margin-left: auto; color: #666; font-size: 13px; }
    </style>
    <div id="fv">
      <div class="hud clock"></div>
      <table class="hud stats"></table>
      <div class="hud ticker"></div>
      <div class="hud hint">Drag to orbit · double-click to follow</div>
    </div>
    <div id="fc">
      <input type="range" class="scrub" min="0" step="0.1" value="0">
      <button class="pp">Pause</button>
      ${SPEEDS.map(s => `<button class="speed" data-speed="${s}">${s}x</button>`).join('')}
      <span class="jumps"></span>
      <span class="seed"></span>
    </div>`;
  const box = host.querySelector('#fv');
  const width = box.clientWidth;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(width, VIEW_H);
  box.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171c);
  const camera = new THREE.PerspectiveCamera(45, width / VIEW_H, 0.1, 100);
  camera.position.set(0, 4, 8);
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
        clock: box.querySelector('.clock'), stats: box.querySelector('.stats'), ticker: box.querySelector('.ticker'),
        scrub: host.querySelector('.scrub'), pp: host.querySelector('.pp'),
        jumps: host.querySelector('.jumps'), seed: host.querySelector('.seed'), last: performance.now() };

  renderer.domElement.addEventListener('pointerdown', () => { V.follow = false; });
  renderer.domElement.addEventListener('dblclick', () => { V.follow = true; });
  V.pp.addEventListener('click', () => {
    if (!V.playing && V.g >= F.total) V.g = 0;
    setPlaying(!V.playing);
  });
  host.querySelectorAll('.speed').forEach(b => b.addEventListener('click', () => setSpeed(+b.dataset.speed)));
  V.scrub.addEventListener('input', () => { V.g = +V.scrub.value; });
  V.jumps.addEventListener('click', ev => { if (ev.target.dataset.g) V.g = +ev.target.dataset.g; });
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
  const dt = Math.min(0.1, (now - V.last) / 1000);
  V.last = now;
  if (F) {
    if (V.playing) {
      V.g += dt * V.speed * FIGHT_PER_REAL;
      if (V.g >= F.total) { V.g = F.total; setPlaying(false); }
    }
    const red = jointsAt('red', V.g), blue = jointsAt('blue', V.g);
    drawFigure(V.figures.red, red);
    drawFigure(V.figures.blue, blue);

    if (V.follow) {
      const want = red.lHip.clone().add(red.rHip).add(blue.lHip).add(blue.rHip).multiplyScalar(0.25);
      want.y = 0.9;
      const step = want.sub(V.controls.target).multiplyScalar(0.08);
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
  const { s, ticker } = hudStats(V.g);
  const names = F.data.fighters;
  const clock = clockText(V.g);
  if (V.clock.textContent !== clock) V.clock.textContent = clock;
  const rows = ['Strikes', 'Takedowns', 'Knockdowns', 'Sub attempts'];
  const html = `<tr><th></th><th style="color:#ef5350">${names.red}</th><th style="color:#42a5f5">${names.blue}</th></tr>` +
    rows.map((r, i) => `<tr><td>${r}</td><td>${s.red[i]}</td><td>${s.blue[i]}</td></tr>`).join('');
  if (V.statsHtml !== html) { V.stats.innerHTML = html; V.statsHtml = html; }
  const tickHtml = ticker.map(t => `<div>${t}</div>`).join('');
  if (V.tickHtml !== tickHtml) { V.ticker.innerHTML = tickHtml; V.tickHtml = tickHtml; }
  V.ticker.style.display = ticker.length ? '' : 'none';
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function load(data) {
  data.fighters = { red: esc(data.fighters.red), blue: esc(data.fighters.blue) };
  prepare(data);
  V.g = 0;
  V.follow = true;
  V.scrub.max = F.total;
  V.jumps.innerHTML = F.starts.map((s, i) => `<button data-g="${s}">R${i + 1}</button>`).join('') +
    `<button data-g="${Math.max(0, F.finishG - 15)}">Finish</button>`;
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
