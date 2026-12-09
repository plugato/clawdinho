import * as THREE from 'three';

// estado que o balão mexe e a animação lê
export const state = { cursor: { x: 0, y: 0 }, thinking: false, talkUntil: 0, sleeping: false, anim: null };

// --- reações: animações curtas por cima do movimento normal ---
// cada uma devolve um ajuste da pose (p = 0..1 do progresso, t = segundos): y/x deslocam, sx/sy esticam,
// ry gira, rz inclina, armL/armR levantam os bracinhos, eyeY abre/fecha os olhos, eyeRz inclina (bravo)
const arc = p => Math.sin(Math.PI * p);
const ANIMS = {
  jump:    { dur: 600,  pose: p => ({ y: arc(p) * 0.5, sy: 1 + arc(p) * 0.08 - Math.max(0, 1 - p * 7) * 0.12 }) },
  alert:   { dur: 1500, pose: (p, t) => ({ y: Math.abs(Math.sin(p * Math.PI * 3)) * 0.32, armL: 0.35, armR: 0.35, ry: Math.sin(t * 30) * 0.12, eyeY: 1.2 }) },
  happy:   { dur: 1900, pose: (p, t) => ({ y: Math.abs(Math.sin(p * Math.PI * 4)) * 0.2, rz: Math.sin(p * Math.PI * 4) * 0.07, eyeY: 0.3, armL: Math.sin(t * 25) * 0.12, armR: -Math.sin(t * 25) * 0.12 }) },
  angry:   { dur: 1300, pose: (p, t) => ({ x: Math.sin(t * 60) * 0.06 * (1 - p), sx: 1.05, eyeRz: 0.45, eyeY: 0.8 }) },
  yawn:    { dur: 2400, pose: p => ({ sy: 1 + arc(p) * 0.1, armL: arc(p) * 0.3, armR: arc(p) * 0.3, eyeY: 1 - arc(p) * 0.85 }) },
  stretch: { dur: 1900, pose: p => ({ y: arc(p) * 0.07, sy: 1 + arc(p) * 0.14, sx: 1 - arc(p) * 0.05, armL: arc(p) * 0.4, armR: arc(p) * 0.4 }) },
  wave:    { dur: 1700, pose: (p, t) => ({ armR: 0.4 * Math.min(1, p * 6) + Math.sin(t * 18) * 0.15, ry: 0.35 * arc(p) }) },
  spin:    { dur: 900,  pose: p => ({ ry: p * Math.PI * 2, y: arc(p) * 0.2 }) },
  look:    { dur: 2600, pose: p => ({ ry: Math.sin(p * Math.PI * 2) * 0.8 * arc(p) }) },
};
export const react = (name, dur) => {
  const a = ANIMS[name];
  if (a) state.anim = { ...a, start: performance.now(), dur: dur || a.dur };
};

const canvas = document.getElementById('avatar');

// --- cena 3D com fundo transparente ---
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(200, 200, false);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
camera.position.set(0, 0, 6);
scene.add(new THREE.HemisphereLight(0xffffff, 0x553322, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 3, 4); scene.add(sun);

// Clawdinho: bloco laranja com olhos, bracinhos e 4 patinhas (estilo voxel)
const orange = new THREE.MeshStandardMaterial({ color: 0xd77757, roughness: 0.6, flatShading: true });
const black = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.3 });
const box = (w, h, d, mat, x, y, z, parent) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); parent.add(m); return m;
};
const body = new THREE.Group(); scene.add(body);
box(2.2, 1.3, 1.0, orange, 0, 0.2, 0, body);                       // tronco
const arms = [-1, 1].map(s => box(0.35, 0.35, 0.6, orange, s * 1.27, 0.1, 0, body));
const legs = [-0.8, -0.3, 0.3, 0.8].map(x => box(0.22, 0.5, 0.5, orange, x, -0.7, 0, body));
const eyes = [-0.5, 0.5].map(x => box(0.18, 0.4, 0.05, black, x, 0.35, 0.52, body));

// --- animação ---
const rect = () => canvas.getBoundingClientRect();
let followY = 0; // para onde o corpo gira para olhar o cursor (a reação gira por cima disso)
function frame(t) {
  t /= 1000;
  const { cursor, thinking, sleeping } = state;
  const talking = performance.now() < state.talkUntil;

  // reação em andamento -> ajuste da pose; dormindo -> pose de soneca
  let P = {};
  if (sleeping) {
    const b = Math.sin(t * 1.3);
    P = { y: -0.14 + b * 0.025, sy: 0.96 + b * 0.015, eyeY: 0.1, armL: -0.1, armR: -0.1 };
  } else if (state.anim) {
    const p = (performance.now() - state.anim.start) / state.anim.dur;
    if (p >= 1) state.anim = null; else P = state.anim.pose(p, t);
  }
  const { y = 0, x = 0, sx = 1, sy = 1, ry = 0, rz = 0, armL = 0, armR = 0, eyeY = 1, eyeRz = 0 } = P;

  // patinhas andam quando fala/pensa
  legs.forEach((l, i) => l.position.y = -0.7 + ((talking || thinking) && !sleeping ? Math.max(0, Math.sin(t * 14 + i * Math.PI / 2)) * 0.12 : 0));
  arms.forEach((a, i) => a.position.y = 0.1 + Math.sin(t * (thinking ? 10 : 2) + i * Math.PI) * 0.06 + (i ? armR : armL));

  // olhar para o cursor (posição global da tela); dormindo olha para frente
  const r = rect();
  const dx = sleeping ? 0 : (cursor.x - (r.left + r.width / 2)) / 600;
  const dy = sleeping ? 0 : (cursor.y - (r.top + r.height / 2)) / 600;
  const lx = Math.max(-1, Math.min(1, dx)), ly = Math.max(-1, Math.min(1, dy));
  followY += ((thinking ? Math.sin(t * 6) * 0.4 : lx * 0.5) - followY) * 0.1;
  body.rotation.y = followY + ry;
  body.rotation.x += (ly * 0.3 - body.rotation.x) * 0.1;
  body.rotation.z = rz;
  eyes.forEach((e, i) => {
    e.position.x = (i ? 0.5 : -0.5) + lx * 0.12; e.position.y = 0.35 - ly * 0.1;
    e.scale.y = (t % 4 < 0.12 && !sleeping) ? 0.15 : eyeY; // piscar
    e.rotation.z = (i ? 1 : -1) * eyeRz;
  });

  body.position.set(x, Math.sin(t * 2) * 0.05 + (talking ? Math.abs(Math.sin(t * 15)) * 0.15 : 0) + y, 0);
  body.scale.set(sx, sy, sx);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
