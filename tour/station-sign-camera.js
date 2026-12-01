import * as THREE from 'three';

const up = new THREE.Vector3(0, 1, 0);
const down = new THREE.Vector3(0, -1, 0);
const stations = new WeakMap();

function isNameFace(mesh) {
  const material = mesh.material.name || '';
  if (material === 'name board' || material.startsWith('station name sign,')) return true;
  if (!material.startsWith('station name board') || material.includes('track wall')) return false;
  // The direction board uses the very same atlas. Only this parent contains
  // station names. The far track wall is hidden by a berthed train.
  for (let p = mesh; p; p = p.parent) if (/name_boards/.test(p.name)) return true;
  return false;
}

function stationGeometry(group) {
  if (stations.has(group)) return stations.get(group);
  group.updateWorldMatrix(true, true);
  const inverse = group.matrixWorld.clone().invert();
  const signs = [], solids = [], floors = [];
  group.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    solids.push({mesh, box:geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)});
    if (/station\.?platform\.?floor/.test(mesh.name) || /^shell.*platform(?:_\d+)?$/.test(mesh.name)) floors.push(mesh);
    if (!isNameFace(mesh)) return;
    const transform = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const points = [];
    const attr = geometry.attributes.position;
    for (let i = 0; i < attr.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(attr, i).applyMatrix4(transform));
    points.sort((a,b) => a.x-b.x);
    // Each mesh batches several separated signs. A board is at most 3 m
    // across, with a gap of several metres to the next physical board.
    const clusters = [];
    for (const p of points) {
      const last = clusters.at(-1);
      if (!last || p.x-last.at(-1).x > 3.3) clusters.push([p]);
      else last.push(p);
    }
    for (const cluster of clusters) {
      const box = new THREE.Box3().setFromPoints(cluster), centre = box.getCenter(new THREE.Vector3());
      const left = cluster[0];
      const right = cluster.reduce((best, p) => Math.hypot(p.x-left.x,p.z-left.z) > Math.hypot(best.x-left.x,best.z-left.z) ? p : best,left);
      const across = new THREE.Vector3(right.x-left.x, 0, right.z-left.z);
      if (across.length() < .4 || box.max.y-box.min.y < .13) continue;
      const height = box.max.y-box.min.y;
      const corners = [-.5,.5].flatMap(u => [-.5,.5].map(v => centre.clone().addScaledVector(across,u).addScaledVector(up,v*height)));
      const normal = new THREE.Vector3(-across.z,0,across.x).normalize();
      // Wall boards face the track. The deep hanging nameplate is printed
      // on its +x/+z face only. Projecting open-platform signs print both sides.
      if (normal.z < 0) normal.negate();
      const twoFaces = mesh.material.name.startsWith('station name sign,');
      signs.push({centre,corners,normal,twoFaces,mesh});
    }
  });
  const result = {signs,solids,floors};
  stations.set(group,result);
  return result;
}

function composition(eye, target, points, width, height) {
  const f = target.clone().sub(eye).normalize(), r = f.clone().cross(up).normalize(), u = r.clone().cross(f);
  const focal = height / (2*Math.tan(25*Math.PI/180));
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for (const point of points) {
    const delta = point.clone().sub(eye), depth = delta.dot(f);
    if (depth <= .15) return null;
    const x = width/2 + focal*delta.dot(r)/depth, y = height/2 - focal*delta.dot(u)/depth;
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  if (x0<5 || x1>width-5 || y0<8 || y1>height-45) return null;
  return {x0,x1,y0,y1,width:x1-x0,height:y1-y0};
}

// Plan in platform metres using physical sign faces and actual service doors.
// Project first and ray-test only the best candidates, once per service.
export function stationNameShot(group, standing, doors, threshold, viewport) {
  const {signs,solids,floors} = stationGeometry(group);
  if (!signs.length) return null;
  const {width,height} = viewport;
  const {bounds,localFoot} = standing.audit;
  const y=localFoot[1], z0=bounds.min[2]+.44, z1=bounds.max[2]-.45;
  const ray = new THREE.Raycaster();
  const world = p => group.localToWorld(p.clone());
  function clear(eye, point, ignore=null) {
    const delta=point.clone().sub(eye);
    ray.near=.02;ray.far=delta.length()-.08;ray.set(eye,delta.normalize());
    for (const {mesh,box} of solids) {
      if (mesh===ignore || box.distanceToPoint(eye)>ray.far || !ray.ray.intersectsBox(box)) continue;
      if (ray.intersectObject(mesh,false).length) return false;
    }
    return true;
  }
  function solve(withDoors) {
    const ranked=[];
    for (const sign of signs) {
      const options=withDoors?doors.filter(d=>Math.abs(d.x-sign.centre.x)<15):[null];
      for (const door of options) {
        const x = door?.x ?? sign.centre.x;
        const lane = new THREE.Vector3(x,y+1.0,threshold-.2);
        const board = sign.centre;
        for (const offset of [-9,-6,-4,-2,0,2,4,6,9]) {
          const eyeX = (board.x + (door?x:board.x))*.5 + offset;
          if (eyeX<bounds.min[0]+.5 || eyeX>bounds.max[0]-.5) continue;
          for (const frac of [.14,.55,.92]) {
            const eye=new THREE.Vector3(eyeX,y+1.6,z0+frac*(z1-z0));
            const front = eye.clone().sub(board).normalize().dot(sign.normal);
            if ((sign.twoFaces?Math.abs(front):front)<.24) continue;
            for (const blend of door?[.34,.52,.68]:[0]) {
              const target=board.clone().lerp(lane,blend);
              const rect=composition(eye,target,sign.corners,width,height);
              if(!rect || rect.width<46 || rect.height<9) continue;
              let laneRect=null;
              if(door){
                laneRect=composition(eye,target,[
                  new THREE.Vector3(x-.45,y+.18,threshold-.38),new THREE.Vector3(x+.45,y+1.85,threshold+.12)
                ],width,height);
                if(!laneRect || laneRect.height<43) continue;
              }
              // The browse card occupies the upper-left of a wide screen.
              const boardUnderPanel=width>720 && rect.x0<450 && rect.y0<430;
              const doorUnderPanel=laneRect && width>720 && laneRect.x0<450 && laneRect.y0<430;
              const score=Math.min(rect.width,235)*.5 + Math.min(rect.height,52)
                + (laneRect?Math.min(laneRect.height,185)*.20:0)
                + (door?.alight && door?.board?18:0) - (boardUnderPanel?60:0) - (doorUnderPanel?24:0)
                - Math.abs(eye.x - (door?x:localFoot[0]))*.10;
              ranked.push({score,eye,target,sign,door,lane,rect});
            }
          }
        }
      }
    }
    ranked.sort((a,b)=>b.score-a.score);
    for (const shot of ranked) {
      const {eye,target,sign,door,lane,rect}=shot;
      const eyeWorld=world(eye);ray.near=0;ray.far=1.9;ray.set(eyeWorld,down);
      const floor=ray.intersectObjects(floors,false)[0];
      if(!floor || Math.abs(eyeWorld.y-floor.point.y-1.6)>.22) continue;
      // Test near both ends of the lettering as well as its centre.
      if(![sign.centre,...sign.corners.map(c=>c.clone().lerp(sign.centre,.22))].every(p=>clear(eyeWorld,world(p),sign.mesh))) continue;
      if(door && ![lane,lane.clone().addScaledVector(up,.53),lane.clone().addScaledVector(up,-.48)].every(p=>clear(eyeWorld,world(p)))) continue;
      if(![new THREE.Vector3(1,0,0),new THREE.Vector3(-1,0,0),new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1),up].every(d=>clear(eyeWorld,world(eye.clone().addScaledVector(d,.38))))) continue;
      return {eye:eyeWorld,target:world(target),nameSign:{node:sign.mesh.name,local:sign.centre.toArray(),widthPx:Math.round(rect.width),heightPx:Math.round(rect.height)},
        doorX:door?.x??null,alighting:door?.alight??0,boarding:door?.board??0};
    }
    return null;
  }
  return (doors.length && solve(true)) || solve(false);
}
