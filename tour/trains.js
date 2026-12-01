import {distantStock} from './rolling-stock.js';
import * as THREE from 'three';
export function createTrains(D, scene, templates) {
const V=(e,n,z)=>new THREE.Vector3(e,z,-n);
const lineInfo=Object.fromEntries(D.net.lines.map(l=>[l.id,l]));
class Path {
  constructor(pts) {
    this.p = pts; const c = [0];
    for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    this.c = c; this.L = c[c.length - 1];
  }
  at(d) {
    const c = this.c; d = Math.max(0, Math.min(this.L, d)); let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= d) lo = m; else hi = m; }
    const u = (d - c[lo]) / ((c[hi] - c[lo]) || 1), a = this.p[lo], b = this.p[hi];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  }
}
const patterns = {}; for (const p of D.pilot.patterns) patterns[p.id] = { ...p, P: new Path(p.path) };
function headAt(tr, t) {
  const S = tr.segs; let lo = 0, hi = S.length - 1;
  if (t <= S[0][0]) return S[0][2];
  while (hi > lo) { const m = (lo + hi + 1) >> 1; if (S[m][0] <= t) lo = m; else hi = m - 1; }
  const [a, b, s0, v0, acc] = S[lo]; const tau = Math.min(t, b) - a; return s0 + v0 * tau + 0.5 * acc * tau * tau;
}
const HEAD_AHEAD = D.pilot.rule.head_ahead_of_centre_m;

const plats=D.pilot.platforms;const isCut=i=>plats[i]?.template==='open_cutting';
const zonesByPattern = {}; for (const [i, pf] of plats.entries()) for (const pid of (pf.patterns || [pf.pattern])) (zonesByPattern[pid] ||= []).push({ s: pf.s_c_by_pattern ? pf.s_c_by_pattern[pid] : pf.s_c_m, i, rev: !!(pf.travel_sign_by_pattern && pf.travel_sign_by_pattern[pid] === -1) });   // rev: this service runs against the platform's reference direction (a terminal track is used both ways)
const trips = D.pilot.trips; const nTrips = trips.length;
const tripIndex = new Map(trips.map((trip, i) => [trip.id, i]));
const evByTripPlat = {}; for (const [i, e] of D.events.entries()) evByTripPlat[e.trip + '|' + e.platform] = i;
// two train assets: 'deep' and 'sub' (sub-surface). An asset's moving door leaves are on its -z side, so a train runs with its +x end
// trailing where the platform is on the right of travel, and leading where it is on the left.
const TT = {}; for (const [k, info] of Object.entries(D.trains)) TT[k] = { key: k, tpl: null, cars: info.cars, slide: info.leaf_slide_m ?? 0.71, floor: info.floor_y_m ?? 0.80, pool: [] };
const backwardAt = (i) => (i >= 0 ? plats[i].platform_side_of_travel === 'right' : true);
const trainTypeOfZone = (i) => (i >= 0 && (plats[i].train_type ? plats[i].train_type === 'sub' : isCut(i)) ? 'sub' : 'deep');   // an open-air platform can serve the tube-size train
const activeDetailed = new Map();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _p = new THREE.Vector3();
function frameAt(P, d, backward) {   // car frame at path distance d: local +x along the path (or against it), +y up
  const a = P.at(d - 8), b = P.at(d + 8), c = P.at(d);
  _x.set(b[0] - a[0], b[2] - a[2], -(b[1] - a[1])).normalize(); if (backward) _x.negate();
  _y.set(0, 1, 0); _z.crossVectors(_x, _y).normalize(); _y.crossVectors(_z, _x).normalize();
  return new THREE.Matrix4().makeBasis(_x, _y, _z).setPosition(V(c[0], c[1], c[2]));
}
const doorOffset = (t, o, c, W) => { const e = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); }; if (t <= o[0] || t >= c[1]) return 0; if (t < o[1]) return W * e((t - o[0]) / (o[1] - o[0])); if (t <= c[0]) return W; return W * (1 - e((t - c[0]) / (c[1] - c[0]))); };
function getDetailed(type) {
  const ty = TT[type]; let it = ty.pool.pop(); if (it) { it.root.visible = true; return it; }
  const root = new THREE.Group(); const cars = [];
  for (const ci of ty.cars) {
    const src = ty.tpl.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(ci.node)); const car = new THREE.Group(); const inner = src.clone(true); inner.position.set(-(ci.x_from_m + ci.x_to_m) / 2, 0, 0); car.add(inner); car.matrixAutoUpdate = false; root.add(car);
    const leaves = []; inner.traverse((o) => { if (o !== inner && /leaf_(east|west)$/.test(o.name)) leaves.push([o, o.name.endsWith('east') ? 1 : -1]); });
    cars.push({ car, leaves, xc: (ci.x_from_m + ci.x_to_m) / 2, xa: ci.x_from_m, xb: ci.x_to_m });
  }
  scene.add(root); return { root, cars, ty };
}
const release = (k, det) => { det.root.visible = false; det.ty.pool.push(det); activeDetailed.delete(k); };

for (const [k,template] of Object.entries(templates)) TT[k].tpl=template;
const distant = Object.fromEntries(Object.entries(TT).map(([key,ty])=>[key,distantStock(scene,ty.tpl,ty.cars,nTrips)]));
function nearestPlatform(zones,centre) {
  let best=null;
  for(const zone of zones||[]) if(!best||Math.abs(centre-zone.s)<Math.abs(centre-best.s))best=zone;
  return best;
}
function paint(t,selected,followTrip=null,extra=[]) {
for(const stock of Object.values(distant))stock.clear(); const want=new Map(); const stats={doorsOpen:0,trains:0};
  for (let k = 0; k < nTrips; k++) {
    const tr = trips[k]; if (t < tr.show[0] || t > tr.show[1]) continue;
    const pat = patterns[tr.pattern], P = pat.P; const W = headAt(tr, t), cen = W - HEAD_AHEAD;
    if (W < 0 || W - 101.5 > P.L) continue;
    stats.trains++;
    const z = zonesByPattern[tr.pattern]; let zone = null;
    if (z && selected >= 0) for (const q of z) if ((q.i === selected||extra.includes(q.i)) && Math.abs(cen - q.s) < 350 && (!zone || Math.abs(cen - q.s) < Math.abs(cen - zone.s))) zone = q;
    if(!zone&&followTrip===tr.id){const ref=nearestPlatform(z,cen);if(ref)zone={...ref,s:cen};}
    if (zone) { want.set(k, { cen, P, zone }); continue; }
    const reference=nearestPlatform(z,cen);
    const type=reference?trainTypeOfZone(reference.i):(lineInfo[tr.line]?.kind==='subsurface'?'sub':'deep');
    distant[type].place(P,cen,reference?(backwardAt(reference.i)!==!!reference.rev):true,frameAt);
  }
  for (const [k, det] of activeDetailed) if (!want.has(k) || det.ty.key !== trainTypeOfZone(want.get(k).zone.i)) release(k, det);
  for (const [k, w] of want) {
    let det = activeDetailed.get(k); if (!det) { det = getDetailed(trainTypeOfZone(w.zone.i)); activeDetailed.set(k, det); }
    const ty = det.ty; const tr = trips[k]; const ev = evByTripPlat[tr.id + '|' + w.zone.i]; const E = ev != null ? D.events[ev] : null;
    const off = E ? doorOffset(t, E.open, E.close, ty.slide) : 0; if (off > ty.slide - 0.01) stats.doorsOpen++; const back = backwardAt(w.zone.i) !== !!w.zone.rev;
    for (const c of det.cars) {
      const d = back ? w.cen - c.xc : w.cen + c.xc; c.car.visible = d >= 0 && d <= w.P.L; c.car.matrix.copy(frameAt(w.P, d, back)); c.car.matrixWorldNeedsUpdate = true;
      for (const [leaf, side] of c.leaves) leaf.position.x = side * off;
    }
  }
for(const stock of Object.values(distant))stock.finish();
return stats;
}
function carriage(tripId) {
  const train = activeDetailed.get(tripIndex.get(tripId));
  return train ? train.cars[Math.floor(train.cars.length / 2)].car : null;
}
return {paint,carriage,train:id=>activeDetailed.get(tripIndex.get(id)),detailed:()=>new Map([...activeDetailed].map(([k,v])=>[trips[k].id,v]))};
}
