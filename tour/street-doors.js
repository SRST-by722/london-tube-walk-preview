const DOOR_CAMERA_LAG_S = 2.7;
export function doorSetup(pid,i,group,rows,tag,d) {
 if(!d)return null;
 const C=d.centre,u=d.way_out_unit,r=d.right_unit,cross=[];
 const people=[...rows.map(row=>row[1]),tag];
  for (const p of people) for (const Lg of p.legs) { if (Lg[3] !== i || Lg[0] === 'h') continue; const a = Lg[4], n = a.length / 3; let tot = 0; const seg = []; for (let k = 1; k < n; k++) { const l = Math.hypot(a[3 * k] - a[3 * k - 3], (a[3 * k + 1] || 0) - (a[3 * k - 2] || 0), a[3 * k + 2] - a[3 * k - 1]); seg.push(l); tot += l; }
    let acc = 0; for (let k = 1; k < n; k++) { const s0 = (a[3 * k - 3] - C[0]) * u[0] + (a[3 * k - 1] - C[2]) * u[2], s1 = (a[3 * k] - C[0]) * u[0] + (a[3 * k + 2] - C[2]) * u[2];
      if ((s0 < 0) !== (s1 < 0) && Math.abs(a[3 * k - 2] - C[1]) < 0.5) { const f = s0 / (s0 - s1), x = a[3 * k - 3] + (a[3 * k] - a[3 * k - 3]) * f, z = a[3 * k - 1] + (a[3 * k + 2] - a[3 * k - 1]) * f, off = (x - C[0]) * r[0] + (z - C[2]) * r[2];
        if (Math.abs(off) < 2) { const tc = Lg[1] + (acc + seg[k - 1] * f) / Math.max(1e-9, tot) * (Lg[2] - Lg[1]); cross.push({ t: tc, off, out: s1 > 0, tag: !!p.tag }); if (p.tag) cross.push({ t: tc + DOOR_CAMERA_LAG_S, off, out: s1 > 0, tag: false, camera: true }); } } acc += seg[k - 1]; } }
  cross.sort((x, y) => x.t - y.t); const leaves=[];
 group.traverse(o=>{const m=/door_leaf_(left|right)$/.exec(o.name||'');if(m&&!/door_leaf_/.test(o.parent?.name||'')){
 const side=m[1]==='left'?-1:1;leaves.push([o,r[0]*side,r[2]*side]);}});
 return {times:Float64Array.from(cross.map(c=>c.t)),leaves,d};}
const sm = (x) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
function doorOpening(dr, tt) {   // 0 closed .. 1 fully open, at clock time tt
  const T = dr.d.timing, a0 = T.starts_to_open_before_a_crossing_s, a1 = T.fully_open_before_a_crossing_s, b0 = T.stays_open_after_a_crossing_s, b1 = T.closed_after_a_crossing_s, ts = dr.times; let lo = 0, hi = ts.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < tt - b1) lo = m + 1; else hi = m; } let f = 0;
  for (let k = lo; k < ts.length && ts[k] <= tt + a0; k++) { const dt = tt - ts[k]; f = Math.max(f, dt < -a1 ? sm((dt + a0) / (a0 - a1)) : dt <= b0 ? 1 : 1 - sm((dt - b0) / (b1 - b0))); if (f >= 1) break; }
  return f; }
export function moveDoor(dr,t){const f=doorOpening(dr,t)*dr.d.leaf_travel_m;for(const [node,sx,sz] of dr.leaves)node.position.set(sx*f,0,sz*f);}
