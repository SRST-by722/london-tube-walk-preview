import * as THREE from 'three';

// Train templates share materials. Tint only the exterior meshes of the ridden
// instance, restoring the originals before a pooled train is used for another trip.
export function createJourneyVisual(marker, map) {
  let markedRoot = null;
  let markedTrip = null;
  const originals = new Map();
  const tints = new Map();
  const point = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const worldToCar = new THREE.Matrix4();
  let hasPoint = false;

  function resetTint() {
    if (markedRoot) delete markedRoot.userData.journeyHighlight;
    for (const [mesh, material] of originals) mesh.material = material;
    for (const material of tints.values()) material.dispose();
    originals.clear();
    tints.clear();
  }
  function tint(material) {
    if (!material?.emissive || !/side livery|car roof|cab front|car end|body white|body skirt|^roof$/i.test(material.name)) return material;
    if (!tints.has(material)) {
      const copy = material.clone();
      copy.emissive.set('#ffbf39');
      copy.emissiveIntensity = 0.46;
      tints.set(material, copy);
    }
    return tints.get(material);
  }
  function selectTrain(train, trip) {
    const root = train?.root ?? null;
    if (root === markedRoot && trip === markedTrip) return;
    resetTint();
    markedRoot = root;
    markedTrip = trip;
    map.dataset.highlightTrip = root ? trip : '';
    if (!root) return;
    root.userData.journeyHighlight = trip;
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const source = mesh.material;
      const next = Array.isArray(source) ? source.map(tint) : tint(source);
      if (Array.isArray(source) ? next.some((m,i) => m !== source[i]) : next !== source) {
        originals.set(mesh, source);
        mesh.material = next;
      }
    });
  }
  function updateTarget(tag, train, trip, platformTarget, inside) {
    hasPoint = !!tag?.ok;
    const aboard = hasPoint && tag.frame < 0 && !!train;
    const riding = aboard && !inside;
    selectTrain(aboard ? train : null, aboard ? trip : null);
    if (!hasPoint) { marker.hidden = true; return; }
    if (riding) {
      const middle = train.cars[Math.floor(train.cars.length/2)].car;
      point.setFromMatrixPosition(middle.matrix);
      if (platformTarget) {
        let nearest = Infinity;
        for (const {car,xa,xb} of train.cars) {
          if (!car.visible) continue;
          // Anchor over the part of the real carriage beside the watched door.
          // Its midpoint can lie past the edge of a close platform shot.
          worldToCar.copy(car.matrix).invert();
          centre.copy(platformTarget).applyMatrix4(worldToCar);
          const halfLength=(xb-xa)/2-.3;
          centre.x=THREE.MathUtils.clamp(centre.x,-halfLength,halfLength);
          centre.z=THREE.MathUtils.clamp(centre.z,-1.15,1.15);
          centre.y=2.85;
          centre.applyMatrix4(car.matrix);
          const distance = centre.distanceToSquared(platformTarget);
          if (distance < nearest) {
            nearest = distance;
            point.copy(centre);
          }
        }
      }
      if (!platformTarget) point.y += 4.4;
    } else {
      point.copy(tag.pos);
      point.y += aboard ? 1.94 : 2.1;
    }
    const kind = riding ? 'train' : 'passenger';
    if (marker.dataset.kind !== kind) {
      marker.dataset.kind = kind;
      marker.setAttribute('aria-label', riding ? 'Passenger’s train' : 'Passenger');
    }
  }
  function project(camera) {
    if (!hasPoint) return;
    projected.copy(point).project(camera);
    marker.hidden = projected.z < -1 || projected.z > 1 || Math.abs(projected.x)>1 || Math.abs(projected.y)>1;
    if (!marker.hidden) {
      const x = (projected.x + 1) * innerWidth / 2;
      const y = (1 - projected.y) * innerHeight / 2;
      marker.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
  }
  return {updateTarget,project};
}
