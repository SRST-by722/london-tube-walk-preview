import * as THREE from 'three';
import {stationNameShot} from './station-sign-camera.js?v=stationboard1';

function doorwayX(person, threshold) {
  for (const [type, , , platform, path] of person.legs) {
    if (type !== 'w' || platform < 0) continue;
    for (let i = 3; i < path.length; i += 3) {
      const before = path[i - 1], after = path[i + 2];
      const crosses = person.r === 0 ? before > threshold && after <= threshold
                                    : before < threshold && after >= threshold;
      if (crosses) return path[i - 3] + (path[i] - path[i - 3]) * (threshold - before) / (after - before);
    }
  }
  return null;
}

function occupiedDoors(people, threshold) {
  const doors = [];
  for (const person of people) {
    if (person.r !== 0 && person.r !== 1) continue;
    const x = doorwayX(person, threshold);
    if (x === null) continue;
    // Multiple people use slightly different lanes within the same opening.
    let door = doors.find(other => Math.abs(other.x - x) < .85);
    if (!door) { door = {x, alight:0, board:0}; doors.push(door); }
    const n = door.alight + door.board;
    door.x = (door.x * n + x) / (n + 1);
    if (person.r === 0) door.alight++; else door.board++;
  }
  if (!doors.some(d => d.alight && d.board)) {
    // When the directions use neighbouring openings, frame the pair if possible.
    const pairs = [];
    for (const a of doors.filter(d => d.alight)) for (const b of doors.filter(d => d.board)) {
      if (Math.abs(a.x-b.x) < 4) pairs.push({x:(a.x+b.x)/2, alight:a.alight, board:b.board});
    }
    doors.push(...pairs);
  }
  return doors.sort((a,b) => Math.min(b.board,b.alight)-Math.min(a.board,a.alight)
    || b.board+b.alight-a.board-a.alight || Math.abs(a.x)-Math.abs(b.x));
}

// Coordinates are local to the registered station. The floor hit and the
// sightlines are tested against the actual loaded geometry once per stop.
export function platformBoardingCamera(group, standing, eventRows, threshold = -1.4) {
  const doors = occupiedDoors(eventRows, threshold);
  const nameShot = stationNameShot(group, standing, doors, threshold, {width:innerWidth,height:innerHeight});
  if (nameShot?.doorX != null || !doors.length) return nameShot;
  const meshes=[], floors=[];
  group.updateMatrixWorld(true);
  group.traverse(obj => {
    if (!obj.isMesh) return;
    for (let ancestor=obj; ancestor!==group; ancestor=ancestor.parent) if (!ancestor.visible) return;
    meshes.push(obj);
    if (/station\.?platform\.?floor/.test(obj.name) || /^shell.*platform(?:_\d+)?$/.test(obj.name)) floors.push(obj);
  });
  const ray = new THREE.Raycaster(), up = new THREE.Vector3(0,1,0), down = new THREE.Vector3(0,-1,0);
  const world = (x,y,z) => group.localToWorld(new THREE.Vector3(x,y,z));
  const {min,max} = standing.audit.bounds, floorY=standing.audit.localFoot[1];
  const backZ = Math.max(min[2]+.55, Math.min(max[2]-.55,threshold-4));
  for (const door of doors) {
    const x = door.x;
    const aim = world(x,floorY+.9,threshold-.15);
    const towardMiddle = x>=0 ? -1 : 1;
    // Offset along the platform so the boarding lane, the door and the exterior
    // of the carriage stay in view together on both wide and narrow screens.
    for (const offset of [4.6,-4.6,6.2,-6.2,3.2,-3.2]) {
      const eyeX=x+offset*towardMiddle;
      if(eyeX<min[0]+.6||eyeX>max[0]-.6)continue;
      ray.set(world(eyeX,max[1]+1,backZ),down);ray.far=max[1]-min[1]+1.3;
      const foot=ray.intersectObjects(floors,false)[0]?.point;
      if(!foot)continue;
      const eye=foot.clone().addScaledVector(up,1.6);
      const samples=[aim,world(x,floorY+.45,threshold-.55),world(x,floorY+1.5,threshold+.15)];
      if(!samples.every(point=>{
        const sight=point.clone().sub(eye);
        ray.far=sight.length()-.1;ray.set(eye,sight.normalize());
        return !ray.intersectObjects(meshes,false).length;
      }))continue;
      let clear=true;
      for(const direction of [up,down,new THREE.Vector3(1,0,0),new THREE.Vector3(-1,0,0),new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1)]){
        ray.set(eye,direction);ray.far=.3;
        if(ray.intersectObjects(meshes,false).length){clear=false;break;}
      }
      if(clear){
        const boarding={eye,target:aim,doorX:x,alighting:door.alight,boarding:door.board};
        return nameShot ? {...nameShot,boardingShot:boarding} : boarding;
      }
    }
  }
  return nameShot;
}
