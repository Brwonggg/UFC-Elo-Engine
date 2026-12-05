// The scene: canvas mat, chain-link octagon with padded rails and corner posts, and overhead light.
import * as THREE from 'three';
import { CORNER } from './fighter.js';

export const CAGE_R = 4.5;

export function buildScene(renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101828);
  scene.fog = new THREE.Fog(0x101828, 9, 22);

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2620, 0.9));
  const key = new THREE.SpotLight(0xfff2dd, 120, 25, 0.75, 0.6);
  key.position.set(2.5, 7, 3.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0002;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb3ff, 1.4);
  rim.position.set(-4, 4, -5);
  scene.add(rim);

  const mat = new THREE.Mesh(new THREE.CylinderGeometry(CAGE_R, CAGE_R, 0.12, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.95 }));
  mat.position.y = -0.06;
  mat.receiveShadow = true;
  scene.add(mat);

  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#aab2c0';
  g.lineWidth = 3;
  for (const [x1, y1, x2, y2] of [[0, 0, 64, 64], [64, 0, 0, 64]]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  const links = new THREE.CanvasTexture(c);
  links.wrapS = links.wrapT = THREE.RepeatWrapping;

  const side = 2 * CAGE_R * Math.sin(Math.PI / 8), apothem = CAGE_R * Math.cos(Math.PI / 8);
  links.repeat.set(side / 0.14, 1.8 / 0.14);
  const wire = new THREE.MeshBasicMaterial({ map: links, transparent: true, opacity: 0.35, side: THREE.BackSide, depthWrite: false });
  const padding = new THREE.MeshStandardMaterial({ color: 0x151a22, roughness: 0.6 });
  const nearSide = [];     // rails and posts hidden while between the camera and the mat
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(side, 1.8), wire);
    panel.position.set(apothem * Math.sin(a), 0.9, apothem * Math.cos(a));
    panel.rotation.y = a;
    const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, side - 0.1, 4, 10), padding);
    rail.position.set(panel.position.x, 1.82, panel.position.z);
    rail.rotation.set(0, a, Math.PI / 2);
    const p = i * Math.PI / 4;
    const color = i === 6 ? CORNER.red : i === 2 ? CORNER.blue : 0x151a22;
    const post = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.75, 6, 14),
                                new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
    post.position.set(CAGE_R * Math.sin(p), 0.96, CAGE_R * Math.cos(p));
    scene.add(panel, rail, post);
    nearSide.push({ mesh: rail, a, r: apothem }, { mesh: post, a: p, r: CAGE_R });
  }
  const cull = camera => {
    for (const h of nearSide) h.mesh.visible = camera.position.x * Math.sin(h.a) + camera.position.z * Math.cos(h.a) < h.r - 0.3;
  };
  return { scene, cull };
}
