import {platformLabel} from './platform-label.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {platformCamera} from './platform-camera.js';
import {filterCutaway} from './soil.mjs';
import {createPassengers} from './passengers.js?v=meeting2';
import {installMeeting} from './meeting.js?v=meeting2';
import {createTrains} from './trains.js';

const el=id=>document.getElementById(id);
const viewNames=['Overview','Platform','Doorway','Inside train','Whole station','Stairs and link','Street entrance'];
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const vectors=a=>new THREE.Vector3(...a);
const zero=new THREE.Vector3();
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
el('map').appendChild(renderer.domElement);
const scene=new THREE.Scene();
scene.background=new THREE.Color('#263642');
scene.add(new THREE.HemisphereLight(0xffffff,0x777b85,2));
const camera=new THREE.PerspectiveCamera(50,1,.08,75000);
const orbit=new OrbitControls(camera,renderer.domElement);
const network=new THREE.Group();scene.add(network);
const shared=new Map(),descriptors=new Map();
const controls={};
let dataset, trains, frame, standing, record, anchor, contextStation, selection=-1, ticket=0;
let clock=28500, playing=false, speed=1, mode='Overview', baseline=null, stats, previousTime=0,dirty=true;
let meeting,people,common,following=false,peopleCount=0,followTask=null;
const extraFrames=new Map(),shards=new Map(),bytesCache=new Map(),descriptorCache=descriptors;
let currentDoor=null,currentInfo=null;
let trainCamera=null,entryPoints, lastClock='', stageReady=false;
const requestRender=()=>{dirty=true;};
orbit.addEventListener('change',requestRender);
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();if(mode==='Overview')overview();dirty=true;}
function pose(a,b){camera.position.copy(a);orbit.target.copy(b);orbit.update();dirty=true;}
function overview(){const ratio=Math.min(1,camera.aspect);pose(vectors([0,6800,7100]).multiplyScalar(1.28/ratio),zero);}
function status(text){el('status').textContent=text;}
function memoryDispose(root){
 const resources=new Set();
 root.traverse(o=>{if(o.userData.sharedBranch)return;if(o.geometry)resources.add(o.geometry);for(const m of [o.material].flat().filter(Boolean)){resources.add(m);for(const v of Object.values(m))if(v?.isTexture)resources.add(v);}});
 for(const item of resources)item.dispose();
}
function disposeFrame(group){if(!group)return;group.removeFromParent();for(const c of [...group.children]){if(!c.userData.sharedBranch)memoryDispose(c);}}
async function gunzip(path,json=false){
 const r=await fetch(path);if(!r.ok)throw Error(path+' HTTP '+r.status);
 const out=new Response(r.body.pipeThrough(new DecompressionStream('gzip')));
 return json?out.json():out.arrayBuffer();
}
function bytesFor(path){if(!bytesCache.has(path)){
 bytesCache.set(path,gunzip(path).catch(e=>{bytesCache.delete(path);throw e;}));
 if(bytesCache.size>34)bytesCache.delete(bytesCache.keys().next().value);
 }return bytesCache.get(path);}
function describe(st){if(!descriptorCache.has(st.file))descriptorCache.set(st.file,gunzip(st.file,true).catch(e=>{descriptorCache.delete(st.file);throw e;}));return descriptorCache.get(st.file);}
function crowdData(st){if(!shards.has(st.id)){
 const fetchRows=st.indices.some(i=>!dataset.platforms[i].static)?gunzip('passengers/'+st.id+'.json.gz',true):Promise.resolve([]);
 shards.set(st.id,fetchRows.catch(e=>{shards.delete(st.id);throw e;}));if(shards.size>10)shards.delete(shards.keys().next().value);
 }return shards.get(st.id);}
async function prepare(st,i=st.default){const info=(await describe(st))[i];await Promise.all([crowdData(st),...info.models.map(ref=>bytesFor(ref.file))]);}
async function extra(i){if(i===selection||extraFrames.has(i))return;const gen=ticket,st=contextStation;
 const info=(await describe(st))[i];const g=new THREE.Group();const loaded=await Promise.all(info.models.map(model));g.add(...loaded);
 const r=dataset.platforms[i],[e,n,h]=r.centre_enu;g.position.set(e,h,-n);g.rotation.y=r.shell_local_x_heading_rad;g.updateMatrixWorld(true);
 if(gen!==ticket){disposeFrame(g);return;}scene.add(g);extraFrames.set(i,g);dirty=true;}
function clearExtras(){for(const g of extraFrames.values())disposeFrame(g);extraFrames.clear();}
async function model(ref){
 const parse=async()=>{
   const gltf=await loader.parseAsync(await bytesFor(ref.file),'');
   if(ref.hide?.length){const omit=new Set(ref.hide),matches=[];
     gltf.scene.traverse(o=>{if(omit.has(gltf.parser.associations.get(o)?.nodes))matches.push(o);});
     for(const o of matches)o.removeFromParent();
   }
   filterCutaway(gltf.scene);
   return gltf.scene;
 };
 if(!ref.shared)return parse();
 if(!shared.has(ref.file))shared.set(ref.file,parse().catch(e=>{shared.delete(ref.file);throw e;}));
 const clone=(await shared.get(ref.file)).clone(true);clone.userData.sharedBranch=true;return clone;
}
function drawNetwork(data){
 const lines=new Map(data.net.lines.map(l=>[l.id,{colour:l.colour,points:[]}]));
 function append(line,pts){const store=lines.get(line)?.points;if(!store)return;
 for(let j=1;j<pts.length;j++)for(const p of [pts[j-1],pts[j]])store.push(p[0],p[2],-p[1]);}
 for(const track of data.net.tracks)for(const id of track.lines||[])if(id!=='piccadilly')append(id,track.shape);
 for(const route of data.patterns)if(route.line==='piccadilly')append(route.line,route.path);
 for(const {points,colour} of lines.values()){const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));network.add(new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:'#8f999e'})));}
 const points=data.stations.flatMap(s=>{const [e,n,h]=data.platforms[s.default].centre_enu;return [e,h,-n];});
 const dots=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(points,3));
 network.add(new THREE.Points(dots,new THREE.PointsMaterial({size:4,sizeAttenuation:false,color:'#d9f2ef'})));
}
const start=28500,end=32400;
function calls(){return dataset.events.filter(e=>e.platform===selection&&e.arrive<=end&&e.depart>=start);}
function nextTrain(inside=false){
 const stops=calls().sort((a,b)=>a.arrive-b.arrive);if(!stops.length)return false;
 const near=stops.find(e=>inside?clock>=e.arrive&&clock<=e.depart:false);
 const chosen=near||stops.find(e=>e.arrive>clock+(inside?0:12.1))||stops[0];
 clock=Math.max(start,inside?Math.max(clock>=chosen.arrive&&clock<=chosen.depart?clock:chosen.arrive,chosen.open[0]):chosen.arrive-12);
 paint();dirty=true;return true;
}
function targets(pattern){
 const boxes=[];frame.traverse(o=>{if(o.isMesh&&pattern.test(o.name))boxes.push(new THREE.Box3().setFromObject(o));});
 return boxes.sort((a,b)=>b.max.y-a.max.y)[0]?.getCenter(new THREE.Vector3());
}
function pointsFor(info){
 const toWorld=a=>frame.localToWorld(vectors(a));
 const n=info.nodes||{};
 const entrance=n.E?toWorld(n.E):targets(/entrance|streetgate|entryportal|exitportal/i);
 const stairMesh=targets(/stair|escalator|steps|landing/i);
 const stairs=n.A?toWorld(n.A):stairMesh||targets(/access_passages|cross_passage|accesspassages|crosspassage|foyer/i);
 const stationGround=targets(/cutaway_ground.*ground|cutawayground.*ground|pavement|streetgrade|deck/i);
 const streetLevel=dataset.stations.find(s=>s.id===record.station_id)?.surface;
 const streetFallback=stationGround|| (Number.isFinite(streetLevel)?new THREE.Vector3(frame.position.x,streetLevel,frame.position.z):null);
 return {entrance:entrance||streetFallback,stairs:stairs||vectors(standing.target),street:n.S?toWorld(n.S):null,approachOnly:!entrance,passageOnly:!n.A&&!stairMesh,platformOnly:!stairs};
}
function local(a){return frame.localToWorld(vectors(a));}
function applyView(name){
 if(!stageReady&&name!=='Overview')return;
 mode=name;trainCamera=null;network.visible=name==='Overview';for(const [k,b] of Object.entries(controls))b.setAttribute('aria-pressed',String(k===name));
 if(name==='Overview'){overview();if(frame)frame.visible=false;paint();return;}
 frame.visible=true;status(contextStation.name+(record.static?' · static platform':''));
 if(name==='Platform'){pose(vectors(standing.position),vectors(standing.target));}
 if(name==='Doorway')pose(local([8,2.9,-4.1]),local([3,1.2,-1.35]));
 if(name==='Whole station'){
   const box=new THREE.Box3().setFromObject(frame),c=box.getCenter(new THREE.Vector3());
   const fit=box.getSize(new THREE.Vector3()).length()*.72/Math.min(1,camera.aspect);
   pose(c.clone().add(vectors([-.8,.65,.72]).normalize().multiplyScalar(fit)),c);
 }
 if(name==='Stairs and link'||name==='Street entrance'){
   const entrance=name==='Street entrance',point=entrance?entryPoints.entrance:entryPoints.stairs;
   if(point){
     const d=vectors(entrance?[9,6,12]:[8,7,10]).applyQuaternion(frame.quaternion);
     if(entrance&&entryPoints.street){d.copy(entryPoints.street).sub(point);d.y=0;if(d.lengthSq()>.1)d.normalize().multiplyScalar(12);d.y=5.2;}
     pose(point.clone().add(d),point.clone().add(vectors([0,1,0])));
     if(entrance&&entryPoints.approachOnly)status(contextStation.name+' · street level; entrance geometry unavailable');
     if(!entrance&&entryPoints.passageOnly)status(contextStation.name+(entryPoints.platformOnly?' · platform access view; stairs unavailable':' · access passage; stairs unavailable'));
   }
 }
 if(name==='Inside train'){
   if(!nextTrain(true))return;
   baseline=null;trackCab();
 }
 dirty=true;
}
function trackCab(){
 const car=trains.carriage(selection);
 if(!car){if(mode==='Inside train'&&baseline){applyView('Platform');status(contextStation.name+' · train departed');}return;}
 car.updateWorldMatrix(true,false);
 const a=car.localToWorld(vectors([.6,1.95,.2])),b=car.localToWorld(vectors([-7,1.7,.1]));
 if(!baseline){pose(a,b);}else{const delta=a.clone().sub(baseline);camera.position.add(delta);orbit.target.add(delta);orbit.update();}
 baseline=a;trainCamera=car;
}
function buttons(){
 for(const [k,b] of Object.entries(controls)){
   b.disabled=k!=='Overview'&&(!stageReady||k==='Inside train'&&!calls().length||k==='Street entrance'&&!entryPoints?.entrance||k==='Stairs and link'&&!entryPoints?.stairs||k==='Doorway'&&record?.static);
   b.title=b.disabled&&stageReady?'Not represented for this platform':'';
 }
 el('next').disabled=!stageReady||!calls().length;
}
function chooseStation(s){
 contextStation=s;meeting?.stationChanged(s);const sub=el('platform');sub.replaceChildren();
 if(!s){el('sub').hidden=true;return choosePlatform(-1);}
 for(const i of s.indices){const p=dataset.platforms[i];const label=platformLabel(p,dataset.net.lines);sub.add(new Option(label,String(i)));}
 sub.value=String(s.default);el('sub').hidden=s.indices.length<2;return choosePlatform(s.default);
}
async function choosePlatform(i){
 const my=++ticket;clearExtras();currentInfo=null;currentDoor=null;stageReady=false;selection=-1;buttons();disposeFrame(frame);frame=null;entryPoints=null;trainCamera=null;
 applyView('Overview');if(trains)paint();dirty=true;
 if(i<0){status('Network overview');return;}
 status('Loading '+contextStation.name+'…');
 const group=new THREE.Group();
 try{
  const target=contextStation.file;
  if(!descriptors.has(target))descriptors.set(target,gunzip(target,true).catch(e=>{descriptors.delete(target);throw e;}));
  const info=(await descriptors.get(target))[i];currentInfo=info;
  if(my!==ticket)return;
  const [built,rows]=await Promise.all([Promise.allSettled(info.models.map(model)),crowdData(contextStation)]);
  for(const r of built)if(r.status==='fulfilled')group.add(r.value);
  const fail=built.find(r=>r.status==='rejected');if(fail)throw fail.reason;
  if(my!==ticket){disposeFrame(group);return;}
  record=dataset.platforms[i];const [e,n,h]=record.centre_enu;
  group.position.set(e,h,-n);group.rotation.y=record.shell_local_x_heading_rad;group.updateMatrixWorld(true);
  standing=platformCamera(group);scene.add(group);frame=group;selection=i;entryPoints=pointsFor(info);
  stageReady=true;people.install(rows);currentDoor=meeting?.doorSetup(i,group,rows,common.tag[1]);buttons();meeting?.faceChanged(i);paint();applyView('Platform');status(contextStation.name+(record.static?' · static platform':''));
 }catch(e){disposeFrame(group);if(my===ticket){status('Could not load platform: '+e.message);console.error(e);}}
}
for(const name of viewNames){const b=document.createElement('button');controls[name]=b;b.textContent=name;b.setAttribute('aria-pressed',String(name==='Overview'));b.onclick=()=>applyView(name);el('views').append(b);}
buttons();
el('station').onchange=()=>chooseStation(dataset.stations.find(s=>s.id===el('station').value));
el('platform').onchange=()=>choosePlatform(Number(el('platform').value));
el('next').onclick=()=>{nextTrain();if(mode==='Inside train')applyView('Doorway');};
el('play').onclick=()=>{playing=!playing;el('play').textContent=playing?'Pause':'Play';dirty=true;};
el('speed').onclick=()=>{speed=speed===1?5:1;el('speed').textContent=speed+'×';};
function displayTime(){const now=new Date(Math.floor(clock)*1000).toISOString().slice(11,19);if(now!==lastClock){lastClock=now;el('clock').textContent=now;}}
function allowStreet(st,g){
 if(st.y<4||!currentInfo?.nodes?.E||g!==frame)return true;
 const E=currentInfo.nodes.E;if(Math.abs(st.y-E[1])>1.0||Math.hypot(st.x-E[0],st.z-E[2])<3)return true;
 return meeting?.supported(g,st)??true;
}
function paint(){
 if(!trains)return;
 const pf=mode==='Overview'?-1:selection;
 stats=trains.paint(clock,pf,following?common.journey.trip:null,[...extraFrames.keys()]);
 if(people){const frames=new Map(extraFrames);if(frame&&pf>=0)frames.set(pf,frame);
 const result=people.paint(clock,frames,allowStreet);peopleCount=result.count;
 if(result.overflow)throw Error('Passenger draw capacity exceeded');
 if(currentDoor)meeting.moveDoor(currentDoor,clock);
 if(following&&result.tag.ok)meeting.followPose(result.tag);}
 dirty=true;
}
function tick(ms){
 if(playing&&trains){const dt=previousTime?Math.min(.25,(ms-previousTime)/1000):0;clock=start+(clock-start+dt*speed)%(end-start);meeting?.journeyTick();paint();if(mode==='Inside train'&&!following)trackCab();dirty=true;}
 meeting?.tick(ms);previousTime=ms;if(dirty){displayTime();renderer.render(scene,camera);dirty=false;}
 requestAnimationFrame(tick);
}
resize();window.addEventListener('resize',resize);
async function startViewer(){
 dataset=await gunzip('data/service.json.gz',true);
 drawNetwork(dataset);
 const templates=Object.fromEntries(await Promise.all(Object.entries(dataset.trains).map(async([k,v])=>[k,await model({file:v.file})])));
 trains=createTrains({pilot:dataset,net:dataset.net,events:dataset.events,trains:dataset.trains},scene,templates);
 for(const s of dataset.stations)el('station').add(new Option(s.name,s.id));
 common=await gunzip('passengers/common.json.gz',true);
 people=createPassengers(scene,{pax:common},trains);
 meeting=installMeeting({
  THREE,dataset,common,camera,orbit,el,controls,scene,network,pose,status,applyView,overview,prepare,extra,clearExtras,
  at:()=>({frame,selection,record,standing,stageReady,contextStation,currentInfo,clock,playing,speed,following,mode,peopleCount,stats,extraCount:extraFrames.size}),
  setPlaying(v){playing=v;el('play').textContent=v?'Pause':'Play';},
  setFollowing(v){following=v;baseline=null;},setTime(t){clock=Math.max(start,Math.min(end-.001,t));paint();},
  async select(st,i=st.default){el('station').value=st.id;if(st!==contextStation||i===st.default){if(i===st.default)await chooseStation(st);else{await chooseStation(st);if(selection!==i){el('platform').value=String(i);await choosePlatform(i);}}}else{el('platform').value=String(i);await choosePlatform(i);}return stageReady&&selection===i;},
  stopPending(){ticket++;},paint,local,personState:t=>people.tagState(t),refresh:requestRender
 });
 for(const k of ['station','speed','play','replay','follow'])el(k).disabled=false;
 paint();applyView('Overview');status('Network overview');tick(performance.now());
 requestAnimationFrame(()=>{performance.mark('network-first-frame');meeting.begin();});
}
startViewer().catch(e=>{status('Unable to open network: '+e.message);console.error(e);});
