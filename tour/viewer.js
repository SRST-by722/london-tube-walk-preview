import {platformLabel} from './platform-label.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {platformCamera} from './platform-camera.js';
import {platformBoardingCamera} from './boarding-camera.js?v=stationboard1';
import {passengerCabinCamera} from './passenger-cabin-camera.js?v=platformride1';
import {filterCutaway} from './soil.mjs';
import {createPassengers} from './passengers.js?v=platformride1';
import {installMeeting} from './meeting.js?v=platformride1';
import {createTrains} from './trains.js?v=explore1';

import {createLineOverview} from './line-overview.js?v=explore1';
import {createJourneyVisual} from './journey-visual.js?v=platformride1';
import {createRideTrack} from './ride-track.js?v=explore1';

const el=id=>document.getElementById(id);
const viewNames=['Platform','Inside Train'];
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
const visual=createJourneyVisual(el('journey-marker'),el('map'));
let lineOverview,rideTrack;
const platformFrames=new Map();
const shared=new Map(),descriptors=new Map();
const controls={};
let dataset, trains, frame, standing, stopCamera, record, anchor, contextStation, selection=-1, ticket=0;
let stationRows=[], stopCameraEvent=null, defaultStopCamera=null, serviceIndices;
let serviceShot=null, platformDocked=false, platformViewStart=0;
let selectedCalls=[];
let clock=28500, playing=false, speed=1, mode='Overview', baseline=null, stats, previousTime=0,dirty=true;
let meeting,people,common,following=false,peopleCount=0,followTask=null;
const shards=new Map(),bytesCache=new Map(),descriptorCache=descriptors;
let currentDoor=null,currentInfo=null;
let cabinTrip=null,entryPoints, lastClock='', stageReady=false;
const requestRender=()=>{dirty=true;};
orbit.addEventListener('change',requestRender);
orbit.addEventListener('start',()=>{platformDocked=false;});
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
 if(mode==='Overview'&&!following)overview();
 if(frame&&stageReady){defaultStopCamera=null;stopCameraEvent=null;serviceShot=null;if(platformDocked)applyView('Platform');}
 dirty=true;}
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
const start=28500,end=32400;
function calls(){return selectedCalls;}
function browseCall(){return selectedCalls.find(event=>event.depart+12>=clock);}
function nextTrain(inside=false){
 const stops=calls().sort((a,b)=>a.arrive-b.arrive);if(!stops.length)return false;
 const near=stops.find(e=>inside?clock>=e.arrive&&clock<=e.depart:false);
 const chosen=near||stops.find(e=>e.arrive>clock+(inside?0:12.1))||stops[0];
 clock=Math.max(start,inside?Math.max(clock>=chosen.arrive&&clock<=chosen.depart?clock:chosen.arrive,chosen.open[0]):chosen.arrive-12);
 paint();dirty=true;return chosen;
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
function platformArrivalCamera(group,standingPose){
 const {localFoot,bounds}=standingPose.audit;
 const [x,y,z]=localFoot;
 const centreX=(bounds.min[0]+bounds.max[0])/2;
 const lookDistance=Math.min(20,(bounds.max[0]-bounds.min[0])/3);
 // Look diagonally down the platform towards the train's door side from a
 // tested standing spot. A fixed eye makes the train's approach and stop visible.
 const lookX=x+(x>=centreX?-lookDistance:lookDistance);
 return {eye:vectors(standingPose.position),target:group.localToWorld(vectors([lookX,y+1.25,z*.35]))};
}
function cameraForService(event){
 if(!serviceShot || event!==stopCameraEvent){
   stopCameraEvent=event;
   // Olympia has signage and a platform, but no scheduled passenger geometry.
   const threshold=common.geom[common.platform_geom[selection]]?.thresh_z;
   if(event){
     const index=serviceIndices.get(event);
     const riders=stationRows.filter(([,person])=>person.e===index).map(([,person])=>person);
     serviceShot=platformBoardingCamera(frame,standing,riders,threshold);
   }else serviceShot=null;
   if(!serviceShot){
     defaultStopCamera??=platformBoardingCamera(frame,standing,[],threshold)||platformArrivalCamera(frame,standing);
     serviceShot=defaultStopCamera;
   }
 }
 stopCamera=serviceShot;
 // If the active door is too far from a readable sign, show the sign on
 // approach and ease to the door before it opens.
 const transitionStart=event?Math.max(event.arrive-5,platformDocked?platformViewStart+2:-Infinity):Infinity;
 if(event&&serviceShot.boardingShot&&clock>transitionStart){
   const u=Math.min(1,(clock-transitionStart)/4), t=u*u*(3-2*u);
   stopCamera={...serviceShot.boardingShot,eye:serviceShot.eye.clone().lerp(serviceShot.boardingShot.eye,t),
     target:serviceShot.target.clone().lerp(serviceShot.boardingShot.target,t)};
 }
 return stopCamera;
}
function applyView(name){
 if(!stageReady&&name!=='Overview')return;
 rideTrack?.hide();
 mode=name;platformDocked=false;cabinTrip=null;network.visible=name==='Overview';viewButtons();
 if(name==='Overview'){overview();if(frame)frame.visible=false;paint();return;}
 frame.visible=true;status(contextStation.name+(record.static?' · static platform':''));
 if(name==='Platform'){
   if(!following){
     platformDocked=true;platformViewStart=clock;
     const upcoming=browseCall();
     const shot=cameraForService(upcoming);pose(shot.eye,shot.target);
   }else pose(vectors(standing.position),vectors(standing.target));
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
 if(name==='Inside Train'){
   const stop=meeting?.active()?calls().find(e=>e.arrive<=clock&&clock<=e.depart):nextTrain(true);
   if(!stop){applyView('Platform');status(contextStation.name+' · no train at this platform now');return;}
   cabinTrip=stop.trip;
   baseline=null;trackCab();
 }
 dirty=true;
}
function trackCab(){
 const car=trains.carriage(cabinTrip);
 if(!car){applyView('Platform');status(contextStation.name+' · train outside platform view');return;}
 car.updateWorldMatrix(true,false);
 const a=car.localToWorld(vectors([.6,1.95,.2])),b=car.localToWorld(vectors([-7,1.7,.1]));
 if(!baseline){pose(a,b);}else{const delta=a.clone().sub(baseline);camera.position.add(delta);orbit.target.add(delta);orbit.update();}
 baseline=a;
}
function viewButtons(){
 const inside=meeting?.insideActive();
 el('follow').setAttribute('aria-pressed',String(following&&!inside));
 for(const [name,b] of Object.entries(controls))b.setAttribute('aria-pressed',String(following?inside&&name==='Inside Train':mode===name));
}
function buttons(){
 for(const [k,b] of Object.entries(controls)){
   b.disabled=k==='Inside Train'?(!meeting?.active()&&(!stageReady||!calls().length)):!stageReady;
   b.title=b.disabled&&stageReady?'Not represented for this platform':'';
 }
}
function stationFrame(i){
 if(!platformFrames.has(i)){
   const platform=dataset.platforms[i],group=new THREE.Group();
   const [east,north,height]=platform.centre_enu;
   group.position.set(east,height,-north);group.rotation.y=platform.shell_local_x_heading_rad;
   group.updateMatrixWorld(true);platformFrames.set(i,group);
 }
 return platformFrames.get(i);
}
function stationControls(st,i){
 const sub=el('platform');sub.replaceChildren();el('station').value=st.id;
 for(const idx of st.indices)sub.add(new Option(platformLabel(dataset.platforms[idx],dataset.net.lines),String(idx)));
 sub.value=String(i);el('sub').hidden=st.indices.length<2;
 meeting?.stationChanged(st);meeting?.faceChanged(i);
}
async function chooseStation(st,i=st?.default,cause='browse'){
 const my=++ticket;
 if(!st){applyView('Overview');return false;}
 const valid=()=>my===ticket && (cause!=='journey'||following);
 if(cause==='browse')status('Loading '+st.name+'…');
 const group=new THREE.Group();
 try{
   const info=(await describe(st))[i];if(!valid())return false;
   const [built,rows]=await Promise.all([Promise.allSettled(info.models.map(model)),crowdData(st)]);
   for(const item of built)if(item.status==='fulfilled')group.add(item.value);
   if(!valid()){disposeFrame(group);return false;}
   const failed=built.find(item=>item.status==='rejected');if(failed)throw failed.reason;
   const transform=stationFrame(i);
   group.name='journey-platform-'+dataset.platforms[i].id;
   group.userData.platformIndex=i;
   group.position.copy(transform.position);group.quaternion.copy(transform.quaternion);group.updateMatrixWorld(true);
   const nextStanding=platformCamera(group);
   disposeFrame(frame);scene.add(group);frame=group;contextStation=st;selection=i;currentInfo=info;
   standing=nextStanding;stationRows=rows;stopCameraEvent=null;serviceShot=null;
   defaultStopCamera=null;stopCamera=platformArrivalCamera(group,standing);
   selectedCalls=dataset.events.filter(e=>e.platform===i&&e.arrive<=end&&e.depart>=start).sort((a,b)=>a.arrive-b.arrive);
   record=dataset.platforms[i];entryPoints=pointsFor(info);stageReady=true;
   people.install(rows);currentDoor=meeting?.doorSetup(i,group,rows,common.tag[1]);
   stationControls(st,i);buttons();applyView('Platform');paint();
   if(!performance.getEntriesByName('platform-first-frame').length)requestAnimationFrame(()=>performance.mark('platform-first-frame'));
   return true;
 }catch(error){
   if(group!==frame)disposeFrame(group);
   if(valid()){status('Could not load platform: '+error.message);console.error(error);}
   return false;
 }
}
for(const name of viewNames){const b=document.createElement('button');controls[name]=b;b.textContent=name;b.setAttribute('aria-pressed','false');
 b.onclick=()=>{if(name==='Inside Train'&&meeting?.active())meeting.refocusInside();else applyView(name);};
 el('views').insertBefore(b,el('follow'));
}
buttons();
el('play').onclick=()=>{playing=!playing;el('play').textContent=playing?'Pause':'Play';dirty=true;};
el('speed').onclick=()=>{speed=speed===1?5:1;el('speed').textContent=speed+'×';};
function displayTime(){const now=new Date(Math.floor(clock)*1000).toISOString().slice(11,19);if(now!==lastClock){lastClock=now;el('clock').textContent=now;}}
function allowStreet(st,g){
 if(st.y<4||!currentInfo?.nodes?.E||g!==frame)return true;
 const E=currentInfo.nodes.E;if(Math.abs(st.y-E[1])>1.0||Math.hypot(st.x-E[0],st.z-E[2])<3)return true;
 return meeting?.supported(g,st)??true;
}
const rideCentre=new THREE.Vector3(), rideAxis=new THREE.Vector3(), rideSide=new THREE.Vector3();
function focusRide(tag,trip,stop){
 const car=trains.carriage(trip);
 if(!car)return;
 network.visible=false;
 if(stop && stop.platform===selection && stageReady){
   frame.visible=true;
   rideTrack.hide();
   el('map').dataset.journeyView='station-'+stop.phase;
   pose(stopCamera.eye,stopCamera.target);
   return;
 }
 el('map').dataset.journeyView='between-stations';
 if(frame)frame.visible=false;
 rideTrack.show(trip);
 rideCentre.setFromMatrixPosition(car.matrix);rideCentre.y+=1.6;
 rideAxis.setFromMatrixColumn(car.matrix,0);rideAxis.y=0;rideAxis.normalize();
 rideSide.set(-rideAxis.z,0,rideAxis.x);
 const scale=1/Math.min(1.30,camera.aspect);
 const eye=rideCentre.clone().addScaledVector(rideAxis,-37*scale).addScaledVector(rideSide,85*scale);
 eye.y+=38*scale;
 pose(eye,rideCentre);
}
function focusPassengerInside(tag,trip){
 const shot=passengerCabinCamera(tag,trains.train(trip),camera.aspect);
 if(!shot)return;
 network.visible=false;
 rideTrack.hide();
 el('map').dataset.journeyView='passenger-cabin';
 pose(shot.eye,shot.target);
}
function paint(){
 if(!trains)return;
 const pf=mode==='Overview'?-1:selection;
 const trip=meeting?.trip();
 stats=trains.paint(clock,pf,trip);
 if(people){
 const traveller=following&&trip?people.tagState(clock):null;
 const stop=traveller&&traveller.frame<0?meeting.rideStop():null;
 const ridingAtPlatform=!!stop&&stop.platform===selection&&stageReady;
 if(traveller&&frame)frame.visible=traveller.frame===selection||ridingAtPlatform;
 const frames=new Map();if(frame?.visible&&pf>=0)frames.set(pf,frame);
 if(ridingAtPlatform)cameraForService(stop.event);
 else if(!following&&platformDocked&&frame?.visible&&mode==='Platform'&&playing){
   if(clock<platformViewStart)platformViewStart=clock;
   const shot=cameraForService(browseCall());pose(shot.eye,shot.target);
 }
 const crowdCamera=ridingAtPlatform||(!following&&mode==='Platform'&&frame?.visible&&camera.position.distanceToSquared(stopCamera.eye)<.01)?stopCamera:null;
 if(crowdCamera)crowdCamera.clearance=camera.aspect<.85?1.8:.9;
 const result=people.paint(clock,frames,allowStreet,trip?stationFrame:null,crowdCamera);peopleCount=result.count;
 if(result.overflow)throw Error('Passenger draw capacity exceeded');
 if(currentDoor)meeting.moveDoor(currentDoor,clock);
 if(result.tag.frame>=0||!result.tag.ok)rideTrack.hide();
 visual.updateTarget(trip?result.tag:null,trip?trains.train(trip):null,trip,ridingAtPlatform?stopCamera.target:null,meeting?.insideActive());
 if(following&&result.tag.ok){
   if(result.tag.frame>=0){if(frame)frame.visible=selection===result.tag.frame;network.visible=false;el('map').dataset.journeyView='passenger';}
   meeting.followPose(result.tag);
 }}
 dirty=true;
}
function tick(ms){
 if(playing&&trains){const dt=previousTime?Math.min(.25,(ms-previousTime)/1000):0;clock=start+(clock-start+dt*speed)%(end-start);meeting?.journeyTick();paint();if(mode==='Inside Train'&&!following)trackCab();dirty=true;}
 meeting?.tick(ms);previousTime=ms;if(dirty){displayTime();renderer.render(scene,camera);visual.project(camera);dirty=false;}
 requestAnimationFrame(tick);
}
resize();window.addEventListener('resize',resize);
async function startViewer(){
 dataset=await gunzip('data/service.json.gz',true);
 serviceIndices=new Map(dataset.events.map((e,i)=>[e,i]));
 lineOverview=createLineOverview(dataset,network);
 rideTrack=createRideTrack(dataset,scene);
 const templates=Object.fromEntries(await Promise.all(Object.entries(dataset.trains).map(async([k,v])=>[k,await model({file:v.file})])));
 trains=createTrains({pilot:dataset,net:dataset.net,events:dataset.events,trains:dataset.trains},scene,templates);
 for(const s of dataset.stations)el('station').add(new Option(s.name,s.id));
 common=await gunzip('passengers/common.json.gz',true);
 people=createPassengers(scene,{pax:common},trains);
 meeting=installMeeting({
  THREE,dataset,common,camera,orbit,el,controls,scene,network,pose,status,applyView,prepare,
  at:()=>({frame,selection,record,standing,stageReady,contextStation,currentInfo,clock,playing,speed,following,mode,peopleCount,stats}),
  setPlaying(v){playing=v;el('play').textContent=v?'Pause':'Play';},
  setFollowing(v){
   following=v;baseline=null;viewButtons();buttons();
   if(!v)el('map').dataset.journeyView='free';
  },
  setTraveller(person){people.setTraveller(person);},setTime(t){clock=Math.max(start,Math.min(end-.001,t));displayTime();paint();},
  select:chooseStation,
  selectLine(id){
   ++ticket;lineOverview.select(id);el('map').dataset.line=id||'';applyView('Overview');
   status(id?(dataset.net.lines.find(line=>line.id===id)?.name||id)+' · network overview':'Network overview');
  },
  clearLine(){lineOverview.select(null);el('map').dataset.line='';dirty=true;},
  focusRide,focusPassengerInside,
  stopPending(){ticket++;},paint,local,personState:t=>people.tagState(t),refresh:requestRender
 });
 paint();applyView('Overview');tick(performance.now());
 await new Promise(resolve=>requestAnimationFrame(()=>{performance.mark('network-first-frame');resolve();}));
 status('Network overview');
 for(const k of ['station','speed','play'])el(k).disabled=false;
 meeting.refreshRoute();
}
startViewer().catch(e=>{status('Unable to open network: '+e.message);console.error(e);});
