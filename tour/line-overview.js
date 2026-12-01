import * as THREE from 'three';

const railColour = '#8f999e';
const mutedRailColour = '#65727a';

function appendSegments(points, path) {
  for (let i = 1; i < path.length; i++) {
    for (const [east, north, height] of [path[i - 1], path[i]]) {
      points.push(east, height, -north);
    }
  }
}

// One strip per source segment. Width is measured in CSS pixels so a line stays
// legible in a whole-network overview on WebGL implementations with 1 px GL_LINES.
function highlightMesh(positions, colour, material) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, -1, 0,  0, 1, 0,  1, -1, 0,  1, 1, 0
  ], 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  const segments = new THREE.InstancedInterleavedBuffer(positions, 6);
  geometry.setAttribute('segmentStart', new THREE.InterleavedBufferAttribute(segments, 3, 0));
  geometry.setAttribute('segmentEnd', new THREE.InterleavedBufferAttribute(segments, 3, 3));
  geometry.instanceCount = positions.length / 6;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  const lineColour = new THREE.Color(colour || railColour);
  mesh.onBeforeRender = (renderer, scene, camera) => {
    renderer.getSize(material.uniforms.viewport.value);
    material.uniforms.nearPlane.value = camera.near;
    material.uniforms.lineColour.value.copy(lineColour);
    material.uniformsNeedUpdate = true;
  };
  return mesh;
}

function highlightMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    uniforms: {
      viewport: {value: new THREE.Vector2(1, 1)},
      nearPlane: {value: 0.08},
      lineColour: {value: new THREE.Color()},
      borderColour: {value: new THREE.Color('#d8e4ea')}
    },
    vertexShader: `
      attribute vec3 segmentStart;
      attribute vec3 segmentEnd;
      uniform vec2 viewport;
      uniform float nearPlane;
      varying float lane;
      void main() {
        vec4 a = modelViewMatrix * vec4(segmentStart, 1.0);
        vec4 b = modelViewMatrix * vec4(segmentEnd, 1.0);
        float nearZ = -nearPlane * 1.01;
        if (a.z > nearZ && b.z > nearZ) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          lane = 0.0;
          return;
        }
        if (a.z > nearZ) a = mix(a, b, (nearZ - a.z) / (b.z - a.z));
        if (b.z > nearZ) b = mix(b, a, (nearZ - b.z) / (a.z - b.z));
        a = projectionMatrix * a;
        b = projectionMatrix * b;
        vec2 delta = (b.xy / b.w - a.xy / a.w) * viewport;
        vec2 tangent = delta / max(length(delta), 0.0001);
        vec2 normal = vec2(-tangent.y, tangent.x);
        vec4 clip = mix(a, b, position.x);
        vec2 offsetPx = normal * position.y * 2.65
                      + tangent * (position.x * 2.0 - 1.0) * 0.65;
        clip.xy += offsetPx * (2.0 / viewport) * clip.w;
        lane = position.y;
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform vec3 lineColour;
      uniform vec3 borderColour;
      varying float lane;
      void main() {
        float edge = smoothstep(0.72, 0.98, abs(lane));
        gl_FragColor = vec4(mix(lineColour, borderColour, edge * 0.70), 1.0);
        #include <colorspace_fragment>
      }`
  });
}

export function createLineOverview(data, group) {
  const pointsByLine = new Map(data.net.lines.map(line => [line.id, []]));
  for (const track of data.net.tracks) {
    for (const id of track.lines) {
      const points = pointsByLine.get(id);
      if (points && id !== 'piccadilly') appendSegments(points, track.shape);
    }
  }
  // Piccadilly uses the same fitted paths as the trains and the original overview.
  for (const pattern of data.patterns) {
    if (pattern.line === 'piccadilly') appendSegments(pointsByLine.get(pattern.line), pattern.path);
  }
  const rail = new THREE.LineBasicMaterial({color: railColour});
  const allPositions = [];
  const selectedMaterial = highlightMaterial();
  const highlights = new Map();
  for (const line of data.net.lines) {
    const points = pointsByLine.get(line.id);
    if (!points.length) continue;
    for (const coordinate of points) allPositions.push(coordinate);
    const overlay = highlightMesh(new Float32Array(points), line.colour, selectedMaterial);
    overlay.name = 'selected-route-' + line.id;
    highlights.set(line.id, overlay);
    group.add(overlay);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
  const rails = new THREE.LineSegments(geometry, rail);
  rails.name = 'network-rails';
  group.add(rails);
  const dots = new THREE.BufferGeometry();
  const centres = data.stations.flatMap(station => {
    const [east, north, height] = data.platforms[station.default].centre_enu;
    return [east, height, -north];
  });
  dots.setAttribute('position', new THREE.Float32BufferAttribute(centres, 3));
  const stations = new THREE.Points(dots,
    new THREE.PointsMaterial({size: 4, sizeAttenuation: false, color: '#d9f2ef', depthTest: false, depthWrite: false}));
  stations.renderOrder = 3;
  group.add(stations);

  return {
    select(id) {
      const chosen = highlights.get(id);
      for (const overlay of highlights.values()) overlay.visible = overlay === chosen;
      rail.color.set(chosen ? mutedRailColour : railColour);
    }
  };
}
