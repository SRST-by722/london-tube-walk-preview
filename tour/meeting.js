import {installItinerary} from './itinerary.js?v=routes4';
import {createPlanner,ridePassenger} from './journey-planner.js?v=routes4';
import {platformLabel} from './platform-label.js';
import {doorSetup,moveDoor} from './street-doors.js';
import {indexRideCalls,callsForRide,rideCallAt} from './ride-stops.js?v=platformride1';

export function installMeeting(api) {
 const {THREE:T,dataset:data,el,common,at,local,pose}=api;
 const vector=a=>new T.Vector3(...a);
 const stations=new Map(data.stations.map(s=>[s.id,s]));
 const serviceLines=new Map(data.net.lines.map(l=>[l.id,l]));
 const ids=['circle','district','hammersmith-city','bakerloo','central','piccadilly','jubilee','metropolitan','victoria'];
 const search=el('search'),matches=el('matches');
 const chip=id=>{const c=document.createElement('i');c.className='chip';c.style.background=serviceLines.get(id)?.colour||'#aaa';c.setAttribute('aria-hidden','true');return c;};
 function button(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
 const stationLines=st=>[...new Set(st.indices.flatMap(i=>data.platforms[i].lines||[]))];
 let line=null,viewRevision=0;
 const renderedSupport=new WeakMap();
 const J=common.journey, planner=createPlanner(data);
 const callsByTrip=indexRideCalls(data.events);
 const patternsByTrip=new Map(data.trips.map(trip=>[trip.id,trip.pattern]));
 const from=el('from'),destination=el('destination'),note=el('route-note');
 const narrow=matchMedia('(max-width: 720px)');
 const itinerary=installItinerary(data,el('itinerary'),()=>{if(narrow.matches)panel(false);});
 const originalBoard=data.events[J.board.event],originalAlight=data.events[J.alight.event];
 const originalRide={trip:J.trip,line:data.trips.find(trip=>trip.id===J.trip).line,board:originalBoard,alight:originalAlight};
 const startButton=el('start-journey'),followButton=el('follow');
 let chosen=null,session=null;
 from.add(new Option('Choose origin',''));
 destination.add(new Option('Choose destination',''));
 for(const station of data.stations)for(const pick of [from,destination]){
  pick.add(new Option(station.name,station.id));
 }
 from.value='';destination.value='';
 function refreshRoute(){
  const ready=from.value&&destination.value;
  const original=from.value==='940GZZLUSKS'&&destination.value==='940GZZLUKNB';
  const found=ready?planner.routesFrom(from.value).get(destination.value):null;
  chosen=original?{original:true,legs:[originalRide]}:found;
  startButton.disabled=!chosen;
  followButton.disabled=!session;
  if(!chosen){
   const stat=ready&&[from.value,destination.value].some(id=>stations.get(id).indices.every(i=>data.platforms[i].static));
   note.textContent=!ready?'':from.value===destination.value?'Choose two different stations.':stat?'Static platform · no scheduled service.':'No connecting service in this replay.';
   if(!session)itinerary.show([],note.textContent||'Choose an origin and destination.');
   return;
  }
  if(!session)itinerary.show(chosen.legs);
  if(original){note.textContent='Piccadilly · direct';return;}
  const legs=found.legs, labels=legs.map(leg=>serviceLines.get(leg.line).name);
  note.textContent=legs.length===1?labels[0]+' · direct':labels.join(' → ')+' · change at '+legs.slice(1).map(leg=>stations.get(leg.from).name).join(', ');
 }
 from.onchange=refreshRoute;
 destination.onchange=refreshRoute;refreshRoute();
 let revealFrom=null,lastRevealTime=null;
 const norm=s=>s.normalize('NFKD').replace(/[^a-z0-9]/gi,'').toLowerCase();
 function panel(show){
  if(show&&narrow.matches)itinerary.collapse();
  el('card').hidden=!show;el('hide').textContent=show?'Hide':'Show';el('hide').setAttribute('aria-expanded',String(show));
 }
 function togglePanel(){panel(el('card').hidden);}
 el('hide').onclick=togglePanel;panel(innerWidth>620);
 function detach(){
  ++viewRevision;
  if(at().following)api.setFollowing(false);
  revealFrom=null;lastRevealTime=null;
 }
 function clearLine(){
  line=null;syncLine();api.clearLine();
 }
 const browseTarget=el('browse-target'),faces=el('faces'),go=el('station-go');
 let browseStation=null,browsePlatform=-1,browseVersion=0;
 function clearBrowseTarget(){
  ++browseVersion;
  browseStation=null;browsePlatform=-1;
  browseTarget.hidden=true;delete browseTarget.dataset.station;delete browseTarget.dataset.platform;
  faces.replaceChildren();go.disabled=true;go.removeAttribute('aria-busy');
 }
 function pickPlatform(i){
  if(!browseStation?.indices.includes(i))return;
  ++browseVersion;
  browsePlatform=i;browseTarget.dataset.platform=String(i);go.disabled=false;go.removeAttribute('aria-busy');
  for(const b of faces.children)b.setAttribute('aria-pressed',String(+b.dataset.index===i));
 }
 function pickStation(st){
  if(!st){clearBrowseTarget();return;}
  browseStation=st;search.value=st.name;matches.hidden=true;browseTarget.hidden=false;
  browseTarget.dataset.station=st.id;faces.replaceChildren();
  const onLine=i=>(data.platforms[i].lines||[data.platforms[i].line]).includes(line);
  const defaultFace=line&&!onLine(st.default)?st.indices.find(onLine)??st.default:st.default;
  for(const i of st.indices){
   const b=button(platformLabel(data.platforms[i],data.net.lines),()=>pickPlatform(i));
   b.dataset.index=i;faces.append(b);
  }
  pickPlatform(defaultFace);
 }
 go.onclick=async()=>{
  if(!browseStation||browsePlatform<0)return;
  const version=++browseVersion,station=browseStation,platform=browsePlatform;
  go.disabled=true;go.setAttribute('aria-busy','true');
  detach();clearLine();matches.hidden=true;
  try{
   const loaded=await api.select(station,platform,'browse');
   if(loaded&&version===browseVersion&&narrow.matches)panel(false);
  }finally{
   if(version===browseVersion){go.disabled=false;go.removeAttribute('aria-busy');}
  }
 };
 function renderMatches(){
  const typed=norm(search.value);
  const lists=line?(data.lineStationOrder[line]||[]):[data.stations.map(s=>s.id)];
  matches.replaceChildren();matches.hidden=false;
  for(const [n,seq] of lists.entries()){
   const available=seq.map(id=>stations.get(id)).filter(s=>s&&(!typed||norm(s.name).includes(typed)));
   if(!available.length)continue;
   if(lists.length>1){const small=document.createElement('small');small.textContent=available.length>1?available[0].name+' – '+available.at(-1).name:'Other platform';matches.append(small);}
   for(const s of available){const b=button(s.name,()=>pickStation(s));
    b.dataset.station=s.id;b.append(' ');for(const id of stationLines(s))b.append(chip(id));matches.append(b);}
  }
  if(!matches.children.length)matches.textContent='No matching stations';
 }
 function syncLine(){for(const b of el('lines').children)b.setAttribute('aria-pressed',String(line===b.dataset.line));}
 for(const id of ids){const b=button(serviceLines.get(id).name,()=>{detach();line=line===id?null:id;search.value='';clearBrowseTarget();syncLine();api.selectLine(line);renderMatches();});
  b.dataset.line=id;b.prepend(chip(id));el('lines').append(b);}
 syncLine();search.addEventListener('input',()=>{clearBrowseTarget();renderMatches();});search.onfocus=()=>{if(search.value===browseStation?.name)search.select();renderMatches();};
 search.onkeydown=e=>{if(e.key==='Enter'){matches.querySelector('button')?.click();search.blur();}};
 document.addEventListener('pointerdown',e=>{if(e.target!==search&&!el('lines').contains(e.target)&&!matches.contains(e.target))matches.hidden=true;});
 // These controls report the loaded model. Automatic arrival shots must never replace a draft destination.
 function stationChanged(s){el('station').value=s?.id||'';}
 function faceChanged(i){el('platform').value=String(i);}
 const ease=x=>x*x*(3-2*x);
 function cur(){return [api.camera.position.clone(),api.orbit.target.clone()];}
 function mixPose(from,to,t){pose(from[0].clone().lerp(to[0],t),from[1].clone().lerp(to[1],t));}
 function tick(){
  if(!session)return;
  const seconds=at().clock;
  itinerary.update(session.index,seconds,session.done);
  if(at().following&&session.original&&at().record?.id===J.alight.platform&&seconds>=J.t_end_s-9){
   if(lastRevealTime!==seconds){
    if(!revealFrom)revealFrom=cur();
    const d=common.streetDoors[J.alight.platform],e=vector(d.centre),out=vector(d.way_out_unit),right=vector(d.right_unit);
    const eye=e.clone().addScaledVector(out,9).addScaledVector(right,4.2);eye.y+=3.15;
    const target=e.clone().addScaledVector(out,.65);target.y+=1.05;
    mixPose(revealFrom,[local(eye.toArray()),local(target.toArray())],ease(Math.min(1,(seconds-J.t_end_s+9)/6.5)));lastRevealTime=seconds;
   }
  }
 }
 function showJourneyPlatform(){
  if(!session||!at().following)return;
  const platform=session.platform,st=stations.get(data.platforms[platform].station_id);
  if(at().selection===platform&&at().stageReady){
   // The active platform can still be visible while a previous click is loading another.
   // Following this platform explicitly supersedes that pending view.
   api.stopPending();
   if(at().mode!=='Platform')api.applyView('Platform');
   api.paint();return;
  }
  const revision=++viewRevision,journey=session;
  return api.select(st,platform,'journey').then(loaded=>{
   if(revision!==viewRevision||session!==journey||!at().following)return;
   if(!loaded){api.status('Platform unavailable · journey continues');return;}
   api.paint();reportJourney();
  }).catch(error=>{
   if(revision===viewRevision&&session===journey)api.status('Platform unavailable · '+error.message);
  });
 }
 function prepPlatform(platform){
  if(platform==null)return;
  const st=stations.get(data.platforms[platform].station_id);
  api.prepare(st,platform).catch(()=>{});
 }
 function syncRideStop(seconds){
  const {call,phase}=rideCallAt(session.calls,seconds);
  const event=call.event,platform=event.platform;
  const changed=call.index!==session.callIndex;
  if(changed){
   session.callIndex=call.index;
   session.platform=platform;
   prepPlatform(session.calls[call.index+1]?.event.platform);
  }
  if(changed||phase!==session.stopPhase){
   session.stopPhase=phase;
   const record=data.platforms[platform];
   session.stop=phase?{
    platform,event,phase,first:call.first,terminal:call.terminal,
    direction:record.direction?.split('_').find(word=>/^(north|south|east|west)bound$/.test(word))||record.direction,
    travelSign:record.travel_sign_by_pattern?.[patternsByTrip.get(event.trip)]===-1?-1:1,
    stationName:stations.get(record.station_id).name
   }:null;
  }
  return changed;
 }
 function setLeg(index,previousEnd){
  const leg=session.legs[index];
  session.index=index;session.calls=callsForRide(callsByTrip,leg);session.callIndex=-1;
  if(session.original){api.setTraveller(null);session.endTime=J.t_end_s;}
  else {
   const person=ridePassenger(data,common,leg);
   // Wait on the platform through the first train's approach or from the previous leg.
   const waitFrom=previousEnd??session.calls[0].showFrom;
   if(waitFrom<person.t0){
    person.legs[0][1]=waitFrom;
    person.t0=waitFrom;
   }
   session.person=person;api.setTraveller(person);session.endTime=person.t1;
  }
  syncRideStop(previousEnd??(session.original?J.t_start_s:session.person.t0));
  if(index+1<session.legs.length){
   prepPlatform(session.legs[index+1].board.platform);
  }
 }
 function reportJourney(){
  if(!session||!at().following)return;
  const leg=session.legs[session.index],t=at().clock;
  const origin=stations.get(data.platforms[leg.board.platform].station_id).name;
  const target=stations.get(data.platforms[leg.alight.platform].station_id).name;
  if(session.done){api.status(target+' · journey complete');return;}
  if(!at().playing){api.status(origin+' → '+target+' · paused');return;}
  if(session.loadingOrigin){api.status('Loading '+origin+'…');return;}
  if(t<leg.board.depart)api.status((session.index?'Change at ':'')+origin+' · boarding');
  else if(t>=leg.alight.arrive)api.status(target+' · alighting');
  else if(session.stop){
   const stop=session.stop;
   const verb=stop.phase==='approach'?'Arriving at ':stop.phase==='dwell'?'Stopped at ':'Leaving ';
   api.status(verb+stop.stationName);
  }else api.status('Riding to '+stations.get(data.platforms[session.platform].station_id).name);
 }
 async function startJourney(){
  if(!chosen)return;
  if(narrow.matches)panel(false);
  ++viewRevision;
  clearLine();revealFrom=null;lastRevealTime=null;
  const journey={original:!!chosen.original,legs:chosen.legs,done:false,shot:'outside',loadingOrigin:true};
  session=journey;
  itinerary.show(session.legs);
  followButton.disabled=false;
  setLeg(0);
  api.setFollowing(true);
  api.setTime(session.original?J.t_start_s:session.person.t0);
  api.setPlaying(true);reportJourney();
  try{await showJourneyPlatform();}
  finally{
   journey.loadingOrigin=false;
   if(session===journey)reportJourney();
  }
 }
 function insideActive(){return !!session&&session.shot==='inside'&&at().following;}
 function refocus(shot){
  if(!session)return;
  if(narrow.matches)panel(false);
  clearLine();revealFrom=null;lastRevealTime=null;
  session.shot=shot;
  api.setFollowing(true);api.paint();showJourneyPlatform();reportJourney();
 }
 function followPose(tag){
  const t=at().clock;
  if(insideActive()&&tag.frame<0){
   api.focusPassengerInside(tag,session.legs[session.index].trip);return;
  }
  if(!insideActive()&&api.camera.aspect>=.85&&session?.original&&at().record?.id===J.alight.platform&&t>=J.alight.cross_s-1.8&&t<=J.alight.cross_s+3.4){
   pose(local([J.door_x_m+2.4,2.5,-3.65]),local([J.door_x_m-1.3,1.45,-.85]));return;
  }
  if(tag.frame<0){api.focusRide(tag,session.legs[session.index].trip,session.stop);return;}
  const forward=tag.fwd.clone();
  forward.y=0;
  if(forward.lengthSq()<.01)return;
  forward.normalize();
  const eye=tag.pos.clone().addScaledVector(forward,-2.15);
  eye.y+=1.78;
  const look=tag.pos.clone().addScaledVector(forward,.65);
  look.y+=1.26;
  pose(eye,look);
 }
 function journeyTick(){
  if(!session||session.done)return;
  const t=at().clock;
  if(syncRideStop(t))showJourneyPlatform();
  if(t>=session.endTime){
   if(session.index+1<session.legs.length){
    setLeg(session.index+1,session.endTime);
    showJourneyPlatform();
   }else{
    session.done=true;api.setPlaying(false);api.setTime(session.endTime);
   }
  }
  reportJourney();
 }
 function supported(g,st){
  let item=renderedSupport.get(g);if(!item){const meshes=[];g.traverse(o=>{
   if(!o.isMesh||!/ground|pavement|paving|forecourt|street|deck|entrance|stair|landing/i.test(o.name))return;
   for(let node=o;node!==g;node=node.parent)if(!node.visible)return;
   meshes.push(o);
  });item={meshes,cache:new Map()};renderedSupport.set(g,item);}
  const key=[Math.round(st.x*2),Math.round(st.y*2),Math.round(st.z*2)].join(',');if(item.cache.has(key))return item.cache.get(key);
  const p=g.localToWorld(vector([st.x,st.y+.65,st.z]));const ray=new T.Raycaster(p,new T.Vector3(0,-1,0),0,1.55);
  const ok=ray.intersectObjects(item.meshes,false).length>0;item.cache.set(key,ok);return ok;
 }
 startButton.onclick=startJourney;
 followButton.onclick=()=>refocus('outside');
 el('views').addEventListener('click',e=>{
  const b=e.target.closest?.('button');
  if(!b||b===followButton||(session&&b===api.controls?.['Inside Train']))return;
  detach();
 },true);
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){matches.hidden=true;detach();return;}
  if(e.target.matches('input,select,textarea'))return;
  if(e.key.toLowerCase()==='h'){e.preventDefault();togglePanel();}
 });
 const canvas=el('map');let origin=null;
 canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&!e.isPrimary)detach();origin=[e.clientX,e.clientY];});
 canvas.addEventListener('pointermove',e=>{if(origin&&(e.buttons||e.pointerType==='touch')&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>3){detach();origin=null;}},true);
 canvas.addEventListener('pointerup',()=>origin=null);
 canvas.addEventListener('pointercancel',()=>origin=null);
 canvas.addEventListener('wheel',detach,{passive:true,capture:true});
 return {tick,reportJourney,refreshRoute,waitingForOrigin:()=>!!session?.loadingOrigin&&at().following,active:()=>!!session,insideActive,refocusInside:()=>refocus('inside'),trip:()=>session?.legs[session.index]?.trip??null,platform:()=>session?.platform??-1,rideStop:()=>session?.stop??null,detach,stationChanged,faceChanged,journeyTick,followPose,supported,
  doorSetup(i,g,rows,tag){const pid=data.platforms[i].id;return doorSetup(pid,i,g,rows,tag,common.streetDoors[pid]);},moveDoor};
}
