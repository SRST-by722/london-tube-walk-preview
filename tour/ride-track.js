import * as THREE from 'three';

// Cross-section coordinates are metres from the replay centreline and rail head.
// The section is illustrative. The spine and heights come from the selected trip.
const railHeadWidth = 0.10;
const railCentre = (1.435 + railHeadWidth) / 2;
const surfaces = [
  [-1.94, -.33, -1.55, -.16, '#596269'],
  [-1.55, -.16, 1.55, -.16, '#737c80'],
  [1.55, -.16, 1.94, -.33, '#596269']
];
for (const centre of [-railCentre, railCentre]) {
  const inner = centre - railHeadWidth / 2;
  const outer = centre + railHeadWidth / 2;
  surfaces.push(
    [inner, -.16, inner, 0, '#78858c'],
    [inner, 0, outer, 0, '#d8dfe2'],
    [outer, 0, outer, -.16, '#78858c']
  );
}

function buildTrack(pattern) {
  const points = [];
  for (const point of pattern.path) {
    const last = points.at(-1);
    if (last && point.every((value, axis) => value === last[axis])) continue;
    points.push(point);
  }
  if (points.length < 2) return null;
  const sections = points.length, stride = surfaces.length * 2;
  const positions = new Float32Array(sections * stride * 3);
  const colours = new Uint8Array(positions.length);
  const indices = new Uint32Array((sections - 1) * surfaces.length * 6);
  const rgb = surfaces.map(surface => new THREE.Color(surface[4]).toArray().map(c => Math.round(c * 255)));
  let vertex = 0, face = 0, lastSide = [0, 1];
  for (let i = 0; i < sections; i++) {
    const [east, north, height] = points[i];
    const before = points[Math.max(0, i - 1)], after = points[Math.min(sections - 1, i + 1)];
    const dx0 = east - before[0], dz0 = before[1] - north;
    const dx1 = after[0] - east, dz1 = north - after[1];
    const len0 = Math.hypot(dx0, dz0), len1 = Math.hypot(dx1, dz1);
    const tx = (len0 ? dx0 / len0 : 0) + (len1 ? dx1 / len1 : 0);
    const tz = (len0 ? dz0 / len0 : 0) + (len1 ? dz1 / len1 : 0);
    const length = Math.hypot(tx, tz);
    if (length > 1e-6) lastSide = [-tz / length, tx / length];
    for (let band = 0; band < surfaces.length; band++) {
      const section = surfaces[band];
      for (const j of [0, 2]) {
        positions[vertex * 3] = east + lastSide[0] * section[j];
        positions[vertex * 3 + 1] = height + section[j + 1];
        positions[vertex * 3 + 2] = -north + lastSide[1] * section[j];
        colours.set(rgb[band], vertex * 3);
        vertex++;
      }
      if (i < sections - 1) {
        const a = i * stride + band * 2, b = a + stride;
        indices.set([a, a + 1, b, a + 1, b + 1, b], face);
        face += 6;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3, true));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.userData.pattern = pattern.id;
  geometry.computeBoundingSphere();
  return geometry;
}

export function createRideTrack(dataset, scene) {
  const paths = new Map(dataset.patterns.map(pattern => [pattern.id, pattern]));
  const service = new Map(dataset.trips.map(trip => [trip.id, trip.pattern]));
  const track = new THREE.Mesh(new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.DoubleSide}));
  track.name = 'journey-ride-track';
  track.visible = false;
  scene.add(track);
  function hide() {
    track.visible = false;
    track.userData.tripId = null;
  }
  function show(tripId) {
    const pattern = paths.get(service.get(tripId));
    if (!pattern) { hide(); return; }
    if (track.geometry.userData.pattern !== pattern.id) {
      const geometry = buildTrack(pattern);
      if (!geometry) { hide(); return; }
      track.geometry.dispose();
      track.geometry = geometry;
    }
    track.userData.tripId = tripId;
    track.visible = true;
  }
  return {show, hide};
}
