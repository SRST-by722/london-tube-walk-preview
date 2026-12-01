import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The distant stock is the closed exterior of the same carriage GLB as at the platform.
// Bake each original material separately so cab ends, door paint, window maps and the roof survive instancing.
export function distantStock(scene, template, cars, capacity) {
  const batches = cars.map(car => {
    const body = template.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(car.node)).clone(true);
    const centre = (car.x_from_m + car.x_to_m) / 2;
    body.position.set(-centre, 0, 0);
    body.updateMatrixWorld(true);
    const materials = new Map();
    body.traverse(object => {
      if (!object.isMesh) return;
      const material = object.material;
      if (/interior|grab pole|seat|car floor|bogies and wheels/i.test(material.name)) return;
      const source = object.geometry;
      const geometry = source.index ? source.toNonIndexed() : source.clone();
      geometry.applyMatrix4(object.matrixWorld);
      for (const key of Object.keys(geometry.attributes)) {
        if (!['position','normal','uv','color'].includes(key)) geometry.deleteAttribute(key);
      }
      const key = material.uuid + Object.keys(geometry.attributes).sort().join('.');
      if (!materials.has(key)) materials.set(key, {material, parts: []});
      materials.get(key).parts.push(geometry);
    });
    const meshes = [];
    for (const {material, parts} of materials.values()) {
      const geometry = mergeGeometries(parts);
      if (!geometry) throw Error('Cannot batch original train exterior');
      for (const part of parts) part.dispose();
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      meshes.push(mesh);
    }
    return {centre,meshes};
  });
  return {
    clear() { for (const car of batches) for (const mesh of car.meshes) mesh.count = 0; },
    place(path, centre, backward, frameAt) {
      for (const car of batches) {
        const d = centre + (backward ? -car.centre : car.centre);
        if (d < 0 || d > path.L) continue;
        const matrix = frameAt(path,d,backward);
        for (const mesh of car.meshes) mesh.setMatrixAt(mesh.count++,matrix);
      }
    },
    finish() { for (const car of batches) for (const mesh of car.meshes) {
      mesh.visible=mesh.count>0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate=true;
    } }
  };
}
