// A rigged human fighter that can be posed three ways, all as pure functions (so scrubbing is exact):
// sampling animation clips, matching hand-authored joint positions, and two-bone IK on arms and legs.
// "Model space" is the character's own frame: x = its left, y = up, z = forward.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = '/static/assets/human';
// the "fighting" clips and the roundhouse share one stance: right foot leading
const STRIKE_CLIPS = ['fighting-right-jab', 'fighting-left-jab', 'kick-roundhouse'];
const CLIP_NAMES = ['fighting-idle', ...STRIKE_CLIPS,
                    'defend', 'hit-head', 'hit-chest', 'victory', 'idle-a'];
export const MODEL_HEIGHT_CM = 183;
export const CORNER = { red: 0xd72638, blue: 0x1565d8 };
const SKIN = 0xb98a6a, HAIR = 0x2a211c;

export const JOINTS = ['head', 'neck', 'lSh', 'rSh', 'lEl', 'rEl', 'lFist', 'rFist',
                       'lHip', 'rHip', 'lKnee', 'rKnee', 'lFoot', 'rFoot'];
const JOINT_BONE = { neck: 'neck_01', lSh: 'upperarm_l', rSh: 'upperarm_r', lEl: 'lowerarm_l', rEl: 'lowerarm_r',
                     lFist: 'hand_l', rFist: 'hand_r', lHip: 'thigh_l', rHip: 'thigh_r', lKnee: 'calf_l',
                     rKnee: 'calf_r', lFoot: 'foot_l', rFoot: 'foot_r' };
export const LIMBS = { lArm: ['upperarm_l', 'lowerarm_l', 'hand_l'], rArm: ['upperarm_r', 'lowerarm_r', 'hand_r'],
                       lLeg: ['thigh_l', 'calf_l', 'foot_l'], rLeg: ['thigh_r', 'calf_r', 'foot_r'] };

// ---------- loading ----------
export async function loadAssets() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [files, red, blue] = await Promise.all([
    Promise.all(CLIP_NAMES.map(n => loader.loadAsync(`${BASE}/anim/${n}.glb`))),
    loader.loadAsync(`${BASE}/model.glb`), loader.loadAsync(`${BASE}/model.glb`),
  ]);
  const clips = {};
  CLIP_NAMES.forEach((name, i) => {
    const clip = files[i].animations[0];
    const tracks = [];
    for (const track of clip.tracks) {
      const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
      // bone lengths stay as modelled: only rotations, plus the pelvis and root travel
      if (propertyName === 'quaternion' || (propertyName === 'position' && /^(pelvis|root)$/.test(nodeName))) {
        tracks.push({ bone: nodeName, prop: propertyName, at: track.createInterpolant() });
      }
    }
    clips[name] = { duration: clip.duration, tracks };
  });
  return { clips, models: { red: red.scene, blue: blue.scene } };
}

// ---------- appearance ----------
const component = (attr, i, k) => [attr.getX, attr.getY, attr.getZ, attr.getW][k].call(attr, i);

// Trunks, gloves and hair painted on the single-material model in the shader, so the hems stay crisp.
function dress(model, corner) {
  const gear = new THREE.Color(CORNER[corner]);
  model.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const geo = o.geometry, pos = geo.attributes.position, idx = geo.attributes.skinIndex, w = geo.attributes.skinWeight;
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox;
    const parts = new Float32Array(pos.count * 4);   // trunk bone, glove, head bone, height 0..1
    for (let i = 0; i < pos.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (component(w, i, k) > component(w, i, best)) best = k;
      const bone = o.skeleton.bones[component(idx, i, best)].name;
      parts.set([/pelvis|spine_01|thigh/.test(bone) ? 1 : 0, /^(hand|index|middle|ring|pinky|thumb)/.test(bone) ? 1 : 0,
                 /head/.test(bone) ? 1 : 0, (pos.getY(i) - min.y) / (max.y - min.y)], i * 4);
    }
    geo.setAttribute('part', new THREE.BufferAttribute(parts, 4));
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { skinTone: { value: new THREE.Color(SKIN) }, hairTone: { value: new THREE.Color(HAIR) },
                                       gearTone: { value: gear } });
      shader.vertexShader = 'attribute vec4 part;\nvarying vec4 vPart;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part;');
      shader.fragmentShader = 'uniform vec3 skinTone;\nuniform vec3 hairTone;\nuniform vec3 gearTone;\nvarying vec4 vPart;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `
          vec3 tone = skinTone;
          if (vPart.z > 0.5 && vPart.w > 0.955) tone = hairTone;
          if (vPart.x > 0.5 && vPart.w > 0.405 && vPart.w < 0.575) tone = gearTone;
          if (vPart.x > 0.5 && vPart.w > 0.560 && vPart.w < 0.575) tone = vec3(0.9);
          if (vPart.y > 0.5) tone = gearTone;
          diffuseColor.rgb = tone;`);
    };
    mat.customProgramCacheKey = () => `fighter-${corner}`;
    o.material = mat;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  const leather = new THREE.MeshStandardMaterial({ color: gear, roughness: 0.4 });
  for (const side of ['l', 'r']) {
    const glove = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.045, 6, 14), leather);
    glove.position.set(0, 0.075, 0.008);
    glove.scale.set(1.05, 1, 0.9);
    glove.castShadow = true;
    model.getObjectByName(`hand_${side}`).add(glove);
  }
}

// ---------- fighter ----------
const V3 = () => new THREE.Vector3();

export class Fighter {
  constructor(assets, corner) {
    this.clips = assets.clips;
    this.model = assets.models[corner];
    dress(this.model, corner);
    this.bones = {};
    this.model.traverse(o => { if (o.isBone) this.bones[o.name] = o; });
    this.rest = this.readJoints();                       // bind pose, model at the origin
    this.restQ = {};
    this.restP = {};
    for (const [name, bone] of Object.entries(this.bones)) {
      this.restQ[name] = this.modelQ(bone);
      this.restP[name] = this.modelPos(name);
    }
    this.sample('fighting-idle', 0, 1);
    this.stanceFeet = { lFoot: this.modelPos('foot_l'), rFoot: this.modelPos('foot_r') };
    this.strikes = Object.fromEntries(STRIKE_CLIPS.map(n => [n, this.findContact(n)]));
  }

  // scale: [x, y, z]; a negative x mirrors the fighter (southpaw)
  setBody(scale) { this.model.scale.set(...scale); }
  place(root) {
    this.model.position.set(root.x, 0, root.z);
    this.model.rotation.y = Math.PI / 2 - root.face;     // face: angle of "forward" in the x-z plane
    this.model.updateMatrixWorld(true);
  }

  modelQ(bone) {
    const q = bone.quaternion.clone();
    for (let p = bone.parent; p && p !== this.model; p = p.parent) q.premultiply(p.quaternion);
    return q;
  }
  modelPos(name) {
    this.model.updateMatrixWorld(true);
    return this.model.worldToLocal(this.bones[name].getWorldPosition(V3()));
  }
  worldPos(name) {
    this.model.updateMatrixWorld(true);
    return this.bones[name].getWorldPosition(V3());
  }
  setModelQ(bone, q, weight) {
    const local = this.modelQ(bone.parent).invert().multiply(q);
    bone.quaternion.slerp(local, weight);
  }

  // The 14 joints used by the hand-authored poses and the ragdoll, in model space.
  readJoints() {
    const out = {};
    for (const j of JOINTS) if (j !== 'head') out[j] = this.modelPos(JOINT_BONE[j]);
    out.head = this.modelPos('head').add(this.modelPos('head_leaf')).multiplyScalar(0.5);
    return out;
  }
  worldJoints() {
    const out = this.readJoints();
    for (const j of JOINTS) this.model.localToWorld(out[j]);
    return out;
  }

  // Blend the current pose toward a clip at `time` by `weight`.
  sample(name, time, weight) {
    if (weight <= 0) return;
    const clip = this.clips[name], t = Math.max(0, Math.min(clip.duration - 1e-4, time));
    const q = new THREE.Quaternion(), p = V3();
    for (const track of clip.tracks) {
      const bone = this.bones[track.bone], v = track.at.evaluate(t);
      if (!bone) continue;
      if (track.prop === 'quaternion') bone.quaternion.slerp(q.fromArray(v).normalize(), Math.min(1, weight));
      else bone.position.lerp(p.fromArray(v), Math.min(1, weight));
    }
  }

  // Blend the current pose toward target joint positions (model space) by `weight`.
  matchJoints(t, weight) {
    if (weight <= 0) return;
    const r = this.rest;
    const basis = (j, left, right) => {
      const hips = j.lHip.clone().add(j.rHip).multiplyScalar(0.5);
      const up = j.neck.clone().sub(hips).normalize();
      const side = j[left].clone().sub(j[right]);
      side.addScaledVector(up, -side.dot(up)).normalize();
      const fwd = side.clone().cross(up);
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, fwd));
    };
    const turn = (left, right) => basis(t, left, right).multiply(basis(r, left, right).invert());
    const pelvis = turn('lHip', 'rHip'), chest = turn('lSh', 'rSh');
    const apply = (name, delta) => this.setModelQ(this.bones[name], delta.clone().multiply(this.restQ[name]), weight);
    const aim = (name, parentDelta, from, to) => {
      const was = r[to].clone().sub(r[from]).normalize().applyQuaternion(parentDelta);
      const delta = new THREE.Quaternion().setFromUnitVectors(was, t[to].clone().sub(t[from]).normalize()).multiply(parentDelta);
      apply(name, delta);
      return delta;
    };

    const hips = j => j.lHip.clone().add(j.rHip).multiplyScalar(0.5);
    const where = this.restP.pelvis.clone().sub(hips(r)).applyQuaternion(pelvis).add(hips(t));
    const bone = this.bones.pelvis;
    this.model.updateMatrixWorld(true);
    bone.position.lerp(bone.parent.worldToLocal(this.model.localToWorld(where)), weight);

    apply('pelvis', pelvis);
    ['spine_01', 'spine_02', 'spine_03'].forEach((n, i) => apply(n, pelvis.clone().slerp(chest, (i + 1) / 3)));
    apply('clavicle_l', chest);
    apply('clavicle_r', chest);
    const neck = aim('neck_01', chest, 'neck', 'head');
    apply('head', neck);
    for (const [s, S] of [['l', 'l'], ['r', 'r']]) {
      const upper = aim(`upperarm_${s}`, chest, `${S}Sh`, `${S}El`);
      apply(`hand_${s}`, aim(`lowerarm_${s}`, upper, `${S}El`, `${S}Fist`));
      const thigh = aim(`thigh_${s}`, pelvis, `${S}Hip`, `${S}Knee`);
      aim(`calf_${s}`, thigh, `${S}Knee`, `${S}Foot`);
      apply(`foot_${s}`, pelvis);
    }
  }

  // Bend a limb so its end reaches `target` (world space), blended by `weight`.
  reach(limb, target, weight, keepEndTurn = false) {
    if (weight <= 0) return;
    const [upper, lower, end] = LIMBS[limb];
    const a = this.modelPos(upper), b = this.modelPos(lower), c = this.modelPos(end);
    const endQ = this.modelQ(this.bones[end]);
    const goal = c.clone().lerp(this.model.worldToLocal(target.clone()), Math.min(1, weight));
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    const to = goal.clone().sub(a);
    const dist = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, to.length()));
    const dir = to.normalize();
    const pole = b.clone().sub(a);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(0, limb.endsWith('Leg') ? 0 : -1, limb.endsWith('Leg') ? 1 : 0);
    pole.normalize();
    const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const knee = a.clone().addScaledVector(dir, x).addScaledVector(pole, h);
    const swing = (name, from, toward) => {
      const q = new THREE.Quaternion().setFromUnitVectors(from.normalize(), toward.normalize());
      this.setModelQ(this.bones[name], q.multiply(this.modelQ(this.bones[name])), 1);
    };
    swing(upper, b.clone().sub(a), knee.clone().sub(a));
    const b2 = this.modelPos(lower);
    swing(lower, this.modelPos(end).sub(b2), a.clone().addScaledVector(dir, dist).sub(b2));
    if (keepEndTurn) this.setModelQ(this.bones[end], endQ, 1);
  }

  // When (0..1 through the clip) and with which limb a strike clip lands: the furthest forward reach.
  findContact(name) {
    let best = { z: -Infinity };
    for (let i = 0; i <= 40; i++) {
      this.sample('fighting-idle', 0, 1);
      this.sample(name, (i / 40) * this.clips[name].duration, 1);
      for (const limb of name.startsWith('kick') ? ['lLeg', 'rLeg'] : ['lArm', 'rArm']) {
        const z = this.modelPos(LIMBS[limb][2]).z;
        if (z > best.z) best = { z, at: i / 40, limb };
      }
    }
    return best;
  }
}
