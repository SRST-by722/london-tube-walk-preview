import * as THREE from 'three';

const inverse = new THREE.Matrix4();
const local = new THREE.Vector3();
const ray = new THREE.Raycaster();
const poses = new WeakMap();
const crowdMeshes = new WeakMap();

function locateCar(tag, train) {
  const exact = tag.carriage;
  if (exact?.car.visible && train.cars.includes(exact)) {
    inverse.copy(exact.car.matrix).invert();
    return {entry:exact, feet:tag.pos.clone().applyMatrix4(inverse), half:(exact.xb-exact.xa)/2};
  }
  for (const entry of train.cars) {
    if (!entry.car.visible) continue;
    inverse.copy(entry.car.matrix).invert();
    local.copy(tag.pos).applyMatrix4(inverse);
    const half = (entry.xb - entry.xa) / 2;
    if (Math.abs(local.x) <= half + .02 && Math.abs(local.z) <= 1.5 &&
        local.y >= train.ty.floor - .25 && local.y <= train.ty.floor + 2) {
      return {entry, feet: local.clone(), half};
    }
  }
  return null;
}

function neighbouringRiders(scene, carInverse, feet, half) {
  const neighbours = [];
  if (!scene) return neighbours;
  let torso = crowdMeshes.get(scene);
  if (!torso) {
    // The articulated crowd shares a torso instance mesh, centered at 1.155 m.
    torso = scene.children.find(mesh => {
      if (!mesh.isInstancedMesh || !mesh.instanceColor) return false;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      return Math.abs(box.min.y - .885) < .002 && Math.abs(box.max.y - 1.425) < .002;
    });
    if (torso) crowdMeshes.set(scene, torso);
  }
  if (!torso) return neighbours;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < torso.count; i++) {
    torso.getMatrixAt(i, matrix);
    const p = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(carInverse);
    if (Math.abs(p.x) > half || Math.abs(p.z) > 1.35 ||
        Math.abs(p.y - feet.y) > .7 || p.distanceToSquared(feet) < .04) continue;
    neighbours.push(p);
  }
  return neighbours;
}

function hasClearView(car, meshes, from, to) {
  const eye = from.clone().applyMatrix4(car.matrix);
  const direction = to.clone().applyMatrix4(car.matrix).sub(eye);
  ray.set(eye, direction.clone().normalize());
  ray.near = .02;
  ray.far = direction.length() - .04;
  return ray.intersectObjects(meshes, false).length === 0;
}

function chooseAislePosition(tag, train, found, aspect) {
  const {entry, feet, half} = found;
  const car = entry.car;
  const carInverse = new THREE.Matrix4().copy(car.matrix).invert();
  const facing = tag.fwd.clone().transformDirection(carInverse);
  const preferred = facing.x >= 0 ? 1 : -1;
  const floor = train.ty.floor;
  const target = feet.clone().add(new THREE.Vector3(0, 1.04, 0));
  const lookHeight = floor + 1.55;
  const distance = aspect < .85 ? 3.25 : 2.85;
  const crowd = neighbouringRiders(train.root.parent, carInverse, feet, half);
  const meshes = [];
  car.updateWorldMatrix(true, true);
  car.traverseVisible(node => { if (node.isMesh) meshes.push(node); });
  let best = null;
  let minimumObstructions = Infinity;
  for (const sign of [preferred, -preferred]) {
    for (const aisleZ of [.24, -.18, .44]) {
      // The deep stock is 2.63 m wide. Both this camera and its near plane
      // remain in the centre aisle, well away from its doors and end bulkheads.
      const x = THREE.MathUtils.clamp(feet.x + sign * distance, -half + .55, half - .55);
      if (Math.abs(x - feet.x) < 1.95) continue;
      const eye = new THREE.Vector3(x, lookHeight, aisleZ);
      if (!hasClearView(car, meshes, eye, target) ||
          !hasClearView(car, meshes, eye, feet.clone().add(new THREE.Vector3(0, 1.62, 0)))) continue;
      const sight = new THREE.Line3(eye, target);
      let obstructed = 0;
      for (const person of crowd) {
        const chest = person.clone().add(new THREE.Vector3(0, 1.28, 0));
        if (sight.closestPointToPoint(chest, true, new THREE.Vector3()).distanceTo(chest) < .36) obstructed++;
      }
      if (obstructed === 0) return eye;
      if (obstructed < minimumObstructions) { minimumObstructions = obstructed; best = eye; }
    }
  }
  if (best) return best;

  // A bulkhead or crowd beside an end door can hide all the regular poses.
  // Close up from the same car's central aisle instead of retaining an old camera.
  const towardMiddle = feet.x >= 0 ? -1 : 1;
  for (const offset of [1.65, 1.15, .85]) {
    for (const z of [.05, -.35, .45]) {
      const x = THREE.MathUtils.clamp(feet.x + towardMiddle * offset, -half + .55, half - .55);
      const eye = new THREE.Vector3(x, lookHeight, z);
      if (hasClearView(car, meshes, eye, target)) return eye;
    }
  }
  const x = THREE.MathUtils.clamp(feet.x + towardMiddle * 1.15, -half + .55, half - .55);
  return new THREE.Vector3(x, lookHeight, .05);
}

// car.matrix already contains the moving carriage's complete world transform.
// Cache the local eye only while the same passenger is stationary in that car.
export function passengerCabinCamera(tag, train, aspect) {
  if (!tag?.ok || tag.frame >= 0 || !train) return null;
  const found = locateCar(tag, train);
  if (!found) return null;
  const {entry, feet} = found;
  let pose = poses.get(entry.car);
  if (!pose || pose.feet.distanceToSquared(feet) > .01 || Math.abs(pose.aspect - aspect) > .05) {
    const eye = chooseAislePosition(tag, train, found, aspect);
    if (!eye) return null;
    pose = {eye, feet, aspect};
    poses.set(entry.car, pose);
  }
  return {
    eye: pose.eye.clone().applyMatrix4(entry.car.matrix),
    target: feet.add(new THREE.Vector3(0, 1.04, 0)).applyMatrix4(entry.car.matrix),
  };
}
