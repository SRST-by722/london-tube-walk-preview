import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
export function createPassengers(scene,D,vehicles){
const PAL = [[[0.86, 0.33, 0.12], [0.20, 0.20, 0.24]], [[0.92, 0.70, 0.12], [0.30, 0.22, 0.16]], [[0.78, 0.12, 0.16], [0.12, 0.12, 0.14]], [[0.10, 0.45, 0.80], [0.82, 0.80, 0.74]],
  [[0.08, 0.62, 0.56], [0.18, 0.20, 0.30]], [[0.36, 0.72, 0.30], [0.24, 0.24, 0.26]], [[0.45, 0.45, 0.48], [0.15, 0.15, 0.18]], [[0.55, 0.38, 0.62], [0.22, 0.22, 0.26]],
  [[0.85, 0.85, 0.82], [0.25, 0.30, 0.45]], [[0.30, 0.30, 0.34], [0.40, 0.33, 0.25]], [[0.62, 0.52, 0.40], [0.18, 0.18, 0.20]], [[0.20, 0.30, 0.25], [0.15, 0.15, 0.15]]];
const SKIN = [[0.87, 0.69, 0.55], [0.62, 0.45, 0.33], [0.45, 0.31, 0.22], [0.95, 0.80, 0.68], [0.74, 0.55, 0.40]];
const HAIR = [[0.10, 0.08, 0.07], [0.35, 0.22, 0.12], [0.62, 0.50, 0.30], [0.18, 0.14, 0.12], [0.55, 0.55, 0.55]];
const ell = (rx, ry, rz, cy, cz = 0) => { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(rx, ry, rz); g.translate(0, cy, cz); return g; };
const rod = (r, len, x2 = 0, z2 = 0) => { const g = new THREE.CylinderGeometry(r, r, len, 10); g.translate(0, -len / 2, 0); return g; };
const PARTS = {   // geometry in the joint's frame; colour source
  top: [ell(0.20, 0.27, 0.115, 1.155), 'top'], neck: [(() => { const g = new THREE.CylinderGeometry(0.053, 0.053, 0.12, 10); g.translate(0, 1.45, 0); return g; })(), 'skin'],
  head: [ell(0.10, 0.136, 0.10, 1.59), 'skin'], hair: [ell(0.102, 0.075, 0.104, 1.67, -0.015), 'hair'], bag: [(() => { const g = new THREE.BoxGeometry(0.30, 0.38, 0.14); g.translate(0, 1.17, -0.17); return g; })(), 'bag'],
  thigh: [rod(0.065, 0.44), 'legs'], shin: [rod(0.047, 0.41), 'legs'], shoe: [ell(0.066, 0.044, 0.13, -0.445, 0.05), 'shoe'], sleeve: [rod(0.047, 0.29), 'top'], fore: [(() => { const g = mergeGeometries([rod(0.037, 0.24), ell(0.039, 0.055, 0.027, -0.28, 0.02)]); g.translate(0, -0.29, 0); return g; })(), 'skin'],
};
const CAP=2600;const inst={};
for (const [k, [g, src]] of Object.entries(PARTS)) {
  const n = ['thigh', 'shin', 'shoe', 'sleeve', 'fore'].includes(k) ? 2 : 1;
  for (let s = 0; s < n; s++) { const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.8 }), CAP); im.count = 0; im.frustumCulled = false; im.setColorAt(0, new THREE.Color()); scene.add(im); inst[k + (n > 1 ? (s ? 'R' : 'L') : '')] = { im, src }; }
}
const SEATED = { hip: -85 * Math.PI / 180, knee: 85 * Math.PI / 180, sh: -25 * Math.PI / 180 };
const _c = new THREE.Color(), _base = new THREE.Matrix4(), _j = new THREE.Matrix4(), _k = new THREE.Matrix4(), _r = new THREE.Matrix4();
let nPeople = 0, nPeopleLeftOut = 0;
function putPart(key, M, col) { const it = inst[key]; const i = it.im.count++; it.im.setMatrixAt(i, M); it.im.setColorAt(i, _c.setRGB(...col)); }
function drawPerson(W, scale, style, bag, pose, tagged) {   // W: world matrix of the feet point, facing +Z; pose: {hipL,hipR,kneeL,kneeR,shL,shR}
  if (nPeople >= CAP) { nPeopleLeftOut++; return; }                                    // never beyond the meshes' capacity (does not happen: CAP is the most that can be present)
  const top = tagged ? [0.90, 0.08, 0.10] : PAL[style % 12][0], legs = PAL[style % 12][1], skin = SKIN[style % 5], hair = HAIR[(style * 2 + 1) % 5];
  _base.copy(W).multiply(_r.makeScale(scale, scale, scale));
  putPart('top', _base, top); putPart('neck', _base, skin); putPart('head', _base, skin); putPart('hair', _base, hair);
  if (bag) putPart('bag', _base, [0.12, 0.12, 0.14]);
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    _j.copy(_base).multiply(_r.makeTranslation(0.09 * s, 0.94, 0)).multiply(_k.makeRotationX(pose['hip' + side]));
    putPart('thigh' + side, _j, legs);
    _j.multiply(_r.makeTranslation(0.01 * s, -0.44, 0)).multiply(_k.makeRotationX(pose['knee' + side]));
    putPart('shin' + side, _j, legs); putPart('shoe' + side, _j, [0.10, 0.10, 0.11]);
    _j.copy(_base).multiply(_r.makeTranslation(0.18 * s, 1.37, 0)).multiply(_k.makeRotationX(pose['sh' + side]));
    putPart('sleeve' + side, _j, top); putPart('fore' + side, _j, skin);
  }
  nPeople++;
}
const gait = (phase, amp) => { const o = {}; for (const [side, ps] of [['L', phase], ['R', phase + 0.5]]) { const w = 2 * Math.PI * ps; o['hip' + side] = -0.419 * amp * Math.sin(w); o['knee' + side] = 0.733 * amp * Math.max(0, Math.cos(w)) ** 1.5; o['sh' + side] = 0.314 * amp * Math.sin(w); } return o; };
const STAND = gait(0, 0);
const GEOM = D.pax.geom, geomOfPlatform = (i) => GEOM[D.pax.platform_geom[i]], geomOfTrain = (ty) => GEOM[ty.key === 'sub' ? 'cut' : 'deep'];
const floorY = (z, G) => { const th = G.thresh_z; return z > th + 0.06 ? G.car_y : z < th - 0.06 ? G.plat_y : G.plat_y + (G.car_y - G.plat_y) * (z - (th - 0.06)) / 0.12; };
function legState(p, t) {
  for (const L of p.legs) {
    if (t > L[2] + 1e-9) continue; if (t < L[1] - 0.002) return null;
    if (L[0] === 'h') return { x: L[4], y: L[5], z: L[6], yaw: L[7] * Math.PI / 180, frame: L[3], speed: 0, dist: 0, type: 'h' };
    const a = L[4], n = a.length / 3; let tot = 0; const seg = [];
    for (let i = 1; i < n; i++) { const l = Math.hypot(a[3 * i] - a[3 * i - 3], (a[3 * i + 1] || 0) - (a[3 * i - 2] || 0), a[3 * i + 2] - a[3 * i - 1]); seg.push(l); tot += l; }
    const v = tot / Math.max(1e-6, L[2] - L[1]); let s = Math.max(0, t - L[1]) * v;
    for (let i = 1; i < n; i++) { if (s <= seg[i - 1] || i === n - 1) { const u = seg[i - 1] ? Math.min(1, s / seg[i - 1]) : 0; const x0 = a[3 * i - 3], y0 = a[3 * i - 2], z0 = a[3 * i - 1], x1 = a[3 * i], y1 = a[3 * i + 1], z1 = a[3 * i + 2];
      return { x: x0 + (x1 - x0) * u, y: y0 == null ? null : y0 + (y1 - y0) * u, z: z0 + (z1 - z0) * u, yaw: Math.atan2(x1 - x0, z1 - z0), frame: L[3], speed: v, dist: Math.max(0, t - L[1]) * v, type: L[0] }; } s -= seg[i - 1]; }
  }
  return null;
}

const _m=new THREE.Matrix4(), _p=new THREE.Vector3();
const people=[];const J=D.pax.journey;const tagP=D.pax.tag[1];let visibleIds=new Set();
let sourceRows=[], traveller=null;
function install(records){
 sourceRows=records;
 people.length=0;const seen=new Set();
 for(const [index,p] of [...records,D.pax.tag]){if(seen.has(index))continue;seen.add(index);p.t0=p.legs[0][1];p.t1=p.legs.at(-1)[2];people.push(p);}
 if(traveller)people.push(traveller);
 people.sort((a,b)=>a.t0-b.t0);
}
install([]);
const tag={ok:false,pos:new THREE.Vector3(),fwd:new THREE.Vector3()};
function paint(t,frames,allowStreet,travellerFrame,platformCamera){
 for(const it of Object.values(inst))it.im.count=0;
 nPeople=0;nPeopleLeftOut=0;tag.ok=false;tag.carriage=null;
 for(const [id,det] of vehicles.detailed()){
  const R=D.pax.riders[id]||[];
  for(const [x,zz,st,sc] of R){
   const c=det.cars.find(c=>x>=c.xa&&x<=c.xb);if(!c)continue;
   _m.copy(c.car.matrix).multiply(_r.makeTranslation(x-c.xc,det.ty.floor+.47-.94*sc,zz)).multiply(_k.makeRotationY(zz<0?0:Math.PI));
   drawPerson(_m,sc,st,0,{hipL:SEATED.hip,hipR:SEATED.hip,kneeL:SEATED.knee,kneeR:SEATED.knee,shL:SEATED.sh,shR:SEATED.sh});
  }
 }
 const detMap=vehicles.detailed();
 for(const p of people){
  if(p.t0>t)break; const selected=traveller?p===traveller:!!p.tag;const held=selected&&t>p.t1&&t<=p.t1+4;
  if(t>p.t1&&!held)continue;
  const st=legState(p,held?p.t1:t);if(!st)continue;
  let F,G;
  if(st.frame>=0){const group=frames.get(st.frame) || (selected && travellerFrame?.(st.frame));if(!group)continue;
   if(st.y!=null&&!allowStreet(st,group))continue;
   F=group.matrixWorld;G=geomOfPlatform(st.frame);
  }else{const det=detMap.get(p.trip);if(!det)continue;const c=det.cars.find(c=>st.x>=c.xa-.3&&st.x<=c.xb+.3);if(!c)continue;
   if(selected)tag.carriage=c;
   F=_base.copy(c.car.matrix).multiply(_r.makeTranslation(-c.xc,0,0));G=geomOfTrain(det.ty);}
  const y=st.y==null?floorY(st.z,G):st.y;
  _m.copy(F).multiply(_r.makeTranslation(st.x,y,st.z)).multiply(_k.makeRotationY(st.yaw));
  if(platformCamera&&!selected&&st.frame>=0){
    // Keep nearby crowd geometry from passing through the stationary platform camera.
    _p.setFromMatrixPosition(_m);
    const eyeHeight=platformCamera.eye.y-_p.y;
    if(eyeHeight>-.25&&eyeHeight<2.15&&Math.hypot(platformCamera.eye.x-_p.x,platformCamera.eye.z-_p.z)<platformCamera.clearance)continue;
  }
  if(selected){tag.ok=true;tag.pos.setFromMatrixPosition(_m);tag.fwd.set(0,0,1).transformDirection(_m);tag.frame=st.frame;tag.type=st.type;}
  const amp=st.type==='e' ||held ?0:Math.min(1,st.speed/1.2);
  drawPerson(_m,p.s,p.c,p.b,amp>.05?gait(st.dist/1.5,amp):STAND,selected);
 }
 for(const {im} of Object.values(inst)){im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;}
 return {count:nPeople,overflow:nPeopleLeftOut,tag};
}
return {install,paint,setTraveller(person){traveller=person;install(sourceRows);},journey:J,tag,tagState:t=>legState(traveller??tagP,t)};
}
