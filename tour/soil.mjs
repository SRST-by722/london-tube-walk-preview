// Only apply the source generator's cutaway semantics. Brick, ballast and station fabric use separate primitives.
const linear = value => {const s=value/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;};
const palette=['8a7660','6e5d4b'].map(h=>[0,2,4].map(i=>linear(parseInt(h.slice(i,i+2),16))));
function isSectionColour(attr,i){
 const v=[attr.getX(i),attr.getY(i),attr.getZ(i)];
 const tolerance=attr.normalized ? .0022 : .00008;
 return palette.some(p=>p.every((c,k)=>Math.abs(c-v[k])<=tolerance));
}
export function filterCutaway(root){
 const memo=new Map(),report={removedMeshes:0,removedTriangles:0,retainedMixedTriangles:0};
 root.traverse(o=>{
  if(!o.isMesh)return;
  const material=o.material?.name||'',name=o.name.toLowerCase();
  if(/section trench around the deep station|section under the restored ground at the cutaway box sides/i.test(material)||/cutaway_groundtrench|cutawaygroundtrench|cutawaybox_sides/.test(name)){
   o.visible=false;report.removedMeshes++;return;
  }
  if(!/ground, land cover and roads inside the city cutaway|source street and pavement with illustrative cutaway sides/i.test(material)&&!/cutaway_groundground/.test(name))return;
  const geom=o.geometry;if(!geom.attributes.color)return;
  if(memo.has(geom)){o.geometry=memo.get(geom);return;}
  const index=geom.index,colour=geom.attributes.color,len=index?index.count:geom.attributes.position.count;
  const at=i=>index?index.getX(i):i;const keep=[];
  for(let i=0;i<len;i+=3){const a=at(i),b=at(i+1),c=at(i+2);
   if(isSectionColour(colour,a)&&isSectionColour(colour,b)&&isSectionColour(colour,c)){report.removedTriangles++;continue;}
   keep.push(a,b,c);
  }
  report.retainedMixedTriangles+=keep.length/3;
  if(keep.length!==len){const filtered=geom.clone();filtered.setIndex(keep);o.geometry=filtered;memo.set(geom,filtered);}
 });
 return report;
}
