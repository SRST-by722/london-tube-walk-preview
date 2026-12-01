import {installItinerary} from './itinerary.js?v=routes4';
import {createPlanner,ridePassenger} from './journey-planner.js?v=routes4';
import {platformLabel} from './platform-label.js';
import {doorSetup,moveDoor} from './street-doors.js';

export function installMeeting(api) {
 const {THREE:T,dataset:data,el,common,at,local,pose}=api;
 const vector=a=>new T.Vector3(...a);
 const stations=new Map(data.stations.map(s=>[s.id,s]));
 const named=name=>data.stations.find(s=>s.name===name);
 const serviceLines=new Map(data.net.lines.map(l=>[l.id,l]));
 const ids=['circle','district','hammersmith-city','bakerloo','central','piccadilly','jubilee','metropolitan','victoria'];
 const search=el('search'),matches=el('matches');
 const chip=id=>{const c=document.createElement('i');c.className='chip';c.style.background=serviceLines.get(id)?.colour||'#aaa';c.setAttribute('aria-hidden','true');return c;};
 function button(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
 const stationLines=st=>[...new Set(st.indices.flatMap(i=>data.platforms[i].lines||[]))];
 let line=null,token=0,pending=false,journeySwap=false;
 const renderedSupport=new WeakMap();
 const J=common.journey, planner=createPlanner(data);
 const from=el('from'),destination=el('destination'),note=el('route-note');
 const narrow=matchMedia('(max-width: 720px)');
 const itinerary=installItinerary(data,el('itinerary'),()=>{if(narrow.matches)panel(false);});
 const originalBoard=data.events[J.board.event],originalAlight=data.events[J.alight.event];
 const originalRide={trip:J.trip,line:data.trips.find(trip=>trip.id===J.trip).line,board:originalBoard,alight:originalAlight};
 let chosen=null,session=null;
 for(const station of data.stations)for(const pick of [from,destination]){
  pick.add(new Option(station.name,station.id));
 }
 from.value='940GZZLUSKS';destination.value='940GZZLUKNB';
 function refreshRoute(){
  const original=from.value==='940GZZLUSKS'&&destination.value==='940GZZLUKNB';
  const found=planner.routesFrom(from.value).get(destination.value);
  chosen=original?{original:true}:found;
  el('follow').disabled=!chosen;
  if(!chosen){
   const stat=[from.value,destination.value].some(id=>stations.get(id).indices.every(i=>data.platforms[i].static));
   note.textContent=from.value===destination.value?'Choose two different stations.':stat?'Static platform · no scheduled service.':'No connecting service in this replay.';
   itinerary.show([],note.textContent);return;
  }
  itinerary.show(original?[originalRide]:found.legs);
  if(original){note.textContent='Piccadilly · direct';return;}
  const legs=found.legs, labels=legs.map(leg=>serviceLines.get(leg.line).name);
  note.textContent=legs.length===1?labels[0]+' · direct':labels.join(' → ')+' · change at '+legs.slice(1).map(leg=>stations.get(leg.from).name).join(', ');
 }
 function pickEndpoints(){stop();refreshRoute();}
 from.onchange=()=>{pickEndpoints();api.select(stations.get(from.value));};
 destination.onchange=pickEndpoints;refreshRoute();
 let revealFrom=null,lastRevealTime=null;
 const norm=s=>s.normalize('NFKD').replace(/[^a-z0-9]/gi,'').toLowerCase();
 function panel(show){
  if(show&&narrow.matches)itinerary.collapse();
  el('card').hidden=!show;el('hide').textContent=show?'Hide':'Show';el('hide').setAttribute('aria-expanded',String(show));
 }
 function togglePanel(){panel(el('card').hidden);}
 el('hide').onclick=togglePanel;panel(innerWidth>620);
 function stop(){
  ++token;
  if(pending){api.stopPending();pending=false;}
  if(at().following){api.setFollowing(false);api.setPlaying(false);api.paint();}
  if(session){api.setTraveller(null);session=null;refreshRoute();}
  journeySwap=false;
 }
 function journeyError(error){stop();api.status('Unable to follow passenger: '+error.message);console.error(error);}
 function renderMatches(){
  const typed=norm(search.value);
  const lists=line?(data.lineStationOrder[line]||[]):[data.stations.map(s=>s.id)];
  matches.replaceChildren();matches.hidden=false;
  for(const [n,seq] of lists.entries()){
   const available=seq.map(id=>stations.get(id)).filter(s=>s&&(!typed||norm(s.name).includes(typed)));
   if(!available.length)continue;
   if(lists.length>1){const small=document.createElement('small');small.textContent=available.length>1?available[0].name+' – '+available.at(-1).name:'Other platform';matches.append(small);}
   for(const s of available){const b=button(s.name,()=>{stop();line=null;syncLine();search.value=s.name;matches.hidden=true;from.value=s.id;refreshRoute();api.select(s);});
    b.dataset.station=s.id;b.append(' ');for(const id of stationLines(s))b.append(chip(id));matches.append(b);}
  }
  if(!matches.children.length)matches.textContent='No matching stations';
 }
 function syncLine(){for(const b of el('lines').children)b.setAttribute('aria-pressed',String(line===b.dataset.line));}
 for(const id of ids){const b=button(serviceLines.get(id).name,()=>{line=line===id?null:id;search.value='';syncLine();renderMatches();});
  b.dataset.line=id;b.prepend(chip(id));el('lines').append(b);}
 syncLine();search.addEventListener('input',renderMatches);search.onfocus=()=>{if(search.value===at().contextStation?.name)search.select();renderMatches();};
 search.onkeydown=e=>{if(e.key==='Enter'){matches.querySelector('button')?.click();search.blur();}};
 document.addEventListener('pointerdown',e=>{if(e.target!==search&&!el('lines').contains(e.target)&&!matches.contains(e.target))matches.hidden=true;});
 function stationChanged(s){
  const faces=el('faces');faces.replaceChildren();if(!s)return;
  search.value=s.name;matches.hidden=true;
  if(s.indices.length>1)for(const i of s.indices){const b=button(platformLabel(data.platforms[i],data.net.lines),()=>{stop();api.select(s,i);});
   b.dataset.index=i;faces.append(b);}
 }
 function faceChanged(i){el('platform').value=String(i);for(const b of el('faces').children)b.setAttribute('aria-pressed',String(+b.dataset.index===i));}
 const ease=x=>x*x*(3-2*x);
 function cur(){return [api.camera.position.clone(),api.orbit.target.clone()];}
 function mixPose(from,to,t){pose(from[0].clone().lerp(to[0],t),from[1].clone().lerp(to[1],t));}
 function tick(){
  if(at().following&&session){
   const seconds=at().clock;
   const done=session.original?seconds>=J.t_end_s:session.index===session.legs.length-1&&seconds>=session.person.t1;
   itinerary.update(session.original?0:session.index,seconds,done);
  }
  if(at().following&&session?.original&&at().record?.id===J.alight.platform&&at().clock>=J.t_end_s-9){
   const t=at().clock;
   if(lastRevealTime!==t){
    if(!revealFrom)revealFrom=cur();
    const d=common.streetDoors[J.alight.platform],e=vector(d.centre),out=vector(d.way_out_unit),right=vector(d.right_unit);
    const eye=e.clone().addScaledVector(out,9).addScaledVector(right,4.2);eye.y+=3.15;
    const target=e.clone().addScaledVector(out,.65);target.y+=1.05;
    mixPose(revealFrom,[local(eye.toArray()),local(target.toArray())],ease(Math.min(1,(t-J.t_end_s+9)/6.5)));lastRevealTime=t;
   }
  }
 }
 async function beginRide(index,resume,id){
  const leg=session.legs[index],person=ridePassenger(data,common,leg);
  session.index=index;session.person=person;session.arriving=false;session.switching=true;
  api.setPlaying(false);pending=true;
  const loaded=await api.select(stations.get(leg.from),leg.board.platform);
  if(id!==token)return;
  pending=false;
  if(!loaded)throw Error('Boarding platform is unavailable');
  api.setTraveller(person);api.setFollowing(true);api.setTime(person.t0);
  session.switching=false;
  const fromName=stations.get(leg.from).name,toName=stations.get(leg.to).name;
  api.status((index?'Change at ':'')+fromName+' → '+toName+(resume?'':' · press Play'));
  api.setPlaying(resume);
  api.prepare(stations.get(leg.to),leg.alight.platform).catch(()=>{});
 }
 async function follow(){
  stop();refreshRoute();if(!chosen)return;
  revealFrom=null;lastRevealTime=null;const id=token;api.setPlaying(false);
  session={...chosen};
  if(!session.original){await beginRide(0,false,id);return;}
  const first=named('South Kensington');pending=true;
  const loaded=await api.select(first,0);if(id!==token)return;pending=false;if(!loaded)throw Error('South Kensington is unavailable');
  api.applyView('Street entrance');api.setFollowing(true);api.setTime(J.t_start_s);
  api.status('South Kensington → Knightsbridge · press Play');api.prepare(named('Knightsbridge'),4).catch(()=>{});
 }
 async function loadArrival(leg,id){
  session.switching=true;session.arriving=true;api.setPlaying(false);pending=true;
  const loaded=await api.select(stations.get(leg.to),leg.alight.platform);
  if(id!==token)return;
  pending=false;if(!loaded)throw Error('Arrival platform is unavailable');
  session.switching=false;api.paint();api.setPlaying(true);
 }
 function updateRide(t){
  if(session.switching)return;
  const leg=session.legs[session.index],id=token;
  const destination=stations.get(leg.to).name;
  if(!session.arriving&&t>=leg.alight.arrive-12){
   loadArrival(leg,id).catch(err=>{if(id===token)journeyError(err);});return;
  }
  if(t>=session.person.t1){
   if(session.index+1<session.legs.length){beginRide(session.index+1,true,id).catch(err=>{if(id===token)journeyError(err);});return;}
   api.setPlaying(false);api.status(destination+' · journey complete');return;
  }
  const changing=session.index>0?'Change at ':'';
  api.status(t<leg.board.depart?changing+stations.get(leg.from).name+' · boarding':t<leg.alight.arrive?'Riding to '+destination:destination+' · alighting');
 }
 function followPose(tag){
  const t=at().clock;
  if(session?.original&&at().record?.id===J.alight.platform&&t>=J.alight.cross_s-1.8&&t<=J.alight.cross_s+3.4){
   pose(local([J.door_x_m+2.4,2.5,-3.65]),local([J.door_x_m-1.3,1.45,-.85]));return;
  }
  const inCar=tag.frame<0;
  const forward=tag.fwd.clone();
  forward.y=0;
  if(forward.lengthSq()<.01)return;
  forward.normalize();
  const eye=tag.pos.clone().addScaledVector(forward,inCar?-1.45:-2.15);
  eye.y+=inCar?1.63:1.78;
  const look=tag.pos.clone().addScaledVector(forward,.65);
  look.y+=1.26;
  pose(eye,look);
 }
 function journeyTick(){if(!at().following)return;const t=at().clock;
  if(!session)return;
  if(!session.original){updateRide(t);return;}
  if(!journeySwap)api.status(t>J.board.depart_s?'Riding to Knightsbridge':'South Kensington · passenger journey');
  if(t>=J.alight.arrive_s-14&&!journeySwap){journeySwap=true;const id=token;
   api.select(named('Knightsbridge'),data.platforms.findIndex(p=>p.id===J.alight.platform)).then(()=>{if(id===token&&at().following){api.paint();api.status('Knightsbridge · passenger journey');}}).catch(journeyError);}
  if(t>=J.t_end_s){api.setPlaying(false);api.status('Knightsbridge · journey complete');}
 }
 function supported(g,st){
  let item=renderedSupport.get(g);if(!item){const meshes=[];g.traverseVisible(o=>{if(o.isMesh&&/ground|pavement|street|deck|entrance|stair|landing/i.test(o.name))meshes.push(o);});item={meshes,cache:new Map()};renderedSupport.set(g,item);}
  const key=[Math.round(st.x*2),Math.round(st.y*2),Math.round(st.z*2)].join(',');if(item.cache.has(key))return item.cache.get(key);
  const p=g.localToWorld(vector([st.x,st.y+.65,st.z]));const ray=new T.Raycaster(p,new T.Vector3(0,-1,0),0,1.55);
  const ok=ray.intersectObjects(item.meshes,false).length>0;item.cache.set(key,ok);return ok;
 }
 el('follow').onclick=()=>follow().catch(journeyError);
 el('views').addEventListener('click',e=>{if(e.target!==el('follow')&&(at().following||pending))stop();},true);
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){matches.hidden=true;if(at().following||pending)stop();return;}
  if(e.target.matches('input,select,textarea'))return;
  if(e.key.toLowerCase()==='h'){e.preventDefault();togglePanel();}
 });
 const canvas=el('map');let origin=null;
 canvas.addEventListener('pointerdown',e=>{origin=[e.clientX,e.clientY];});
 canvas.addEventListener('pointermove',e=>{if(origin&&e.buttons&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>3){if(at().following||pending)stop();origin=null;}},true);
 canvas.addEventListener('pointerup',()=>origin=null);
 canvas.addEventListener('wheel',()=>{if(at().following||pending)stop();},{passive:true,capture:true});
 return {tick,refreshRoute,trip:()=>session?.original?J.trip:session?.legs?.[session.index]?.trip,stationChanged,faceChanged,journeyTick,followPose,supported,
  doorSetup(i,g,rows,tag){const pid=data.platforms[i].id;return doorSetup(pid,i,g,rows,tag,common.streetDoors[pid]);},moveDoor};
}
