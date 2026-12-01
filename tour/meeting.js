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
 let restorePanel=null;
 function endTourPanel(){if(restorePanel!==null){panel(restorePanel);restorePanel=null;}}
 let line=null,token=0,active=false,running=null,pending=false,changing=false,journeySwap=false;
 const renderedSupport=new WeakMap();
 const J=common.journey;
 let revealFrom=null,lastRevealTime=null;
 const norm=s=>s.normalize('NFKD').replace(/[^a-z0-9]/gi,'').toLowerCase();
 function panel(show){el('card').hidden=!show;el('hide').textContent=show?'Hide':'Show';el('hide').setAttribute('aria-expanded',String(show));}
 function togglePanel(){const show=el('card').hidden;panel(show);if(restorePanel!==null)restorePanel=show;}
 el('hide').onclick=togglePanel;panel(innerWidth>620);
 function stop(reset=false){
  ++token;const wasTour=active;active=false;running=null;
  if(pending){api.stopPending();pending=false;}
  if(wasTour){performance.mark('tour-interrupted');endTourPanel();}
  el('tourCaption').hidden=true;
  if(wasTour||at().following){api.setPlaying(false);api.setFollowing(false);api.clearExtras();api.paint();}
  journeySwap=false;
  if(reset){api.applyView('Overview');api.status('Network overview');}
 }
 function renderMatches(){
  const typed=norm(search.value);
  const lists=line?(data.lineStationOrder[line]||[]):[data.stations.map(s=>s.id)];
  matches.replaceChildren();matches.hidden=false;
  for(const [n,seq] of lists.entries()){
   const available=seq.map(id=>stations.get(id)).filter(s=>s&&(!typed||norm(s.name).includes(typed)));
   if(!available.length)continue;
   if(lists.length>1){const small=document.createElement('small');small.textContent=available.length>1?available[0].name+' – '+available.at(-1).name:'Other platform';matches.append(small);}
   for(const s of available){const b=button(s.name,()=>{stop();line=null;syncLine();search.value=s.name;matches.hidden=true;api.select(s);});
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
 const captions=['The Imperial Corridor','South Kensington','Gloucester Road','Green Park','Barons Court and Ravenscourt Park',"Earl’s Court · street to platform",'South Kensington · arrivals and departures','South Kensington · District, Circle and Piccadilly levels','Explore the network'];
 const stages=[{n:0},{n:1,s:'South Kensington'},{n:2,s:'Gloucester Road'},{n:3,s:'Green Park'},{n:4,s:'Barons Court',seconds:5.5},{n:4,s:'Ravenscourt Park',seconds:5.5},
  {n:5,s:"Earl's Court",i:13},{n:6,s:'South Kensington',i:0},{n:7,s:'South Kensington',i:0},{n:8}];
 const ease=x=>x*x*(3-2*x);
 function cur(){return [api.camera.position.clone(),api.orbit.target.clone()];}
 function mixPose(from,to,t){pose(from[0].clone().lerp(to[0],t),from[1].clone().lerp(to[1],t));}
 function overviewPose(){const k=1.28/Math.min(1,api.camera.aspect);return [vector([0,6800*k,7100*k]),vector([0,0,0])];}
 function signPose(){
  const a=at(),stand=vector(a.standing.position),floor=a.frame.worldToLocal(stand.clone());
  let pick=null,side=1,score=Infinity;
  a.frame.traverse(o=>{
   if(!o.isMesh||!/(name.?board|station.?name|station.?sign.*board)/i.test(o.name+' '+o.material?.name))return;
   const g=o.geometry,p=g.attributes.position,ix=g.index;const position=i=>a.frame.worldToLocal(o.localToWorld(new T.Vector3().fromBufferAttribute(p,ix?ix.getX(i):i)));
   for(let i=0;i<(ix?ix.count:p.count);i+=3){
    const pts=[position(i),position(i+1),position(i+2)],target=pts[0].clone().add(pts[1]).add(pts[2]).multiplyScalar(1/3);
    if(target.y<floor.y-.3||target.y>floor.y+2)continue;
    const span=Math.max(...pts.map(p=>p.x))-Math.min(...pts.map(p=>p.x));if(span<.45)continue;
    const d=Math.abs(target.x-floor.x)+.5*Math.abs(target.z-floor.z);
    if(d<score){pick=target;score=d;const n=pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0]));side=Math.sign(n.z)||1;}
   }
  });
  if(!pick)return [stand,vector(a.standing.target)];
  const dz=side,along=pick.x>0?-1:1;
  const deep=at().record.template==='deep';
  const eye=local([pick.x+along*(deep?3.5:4.7),floor.y,pick.z+dz*(deep?1.65:2.4)]);
  return [eye,local(pick.toArray())];
 }
 function entryPath(){
  const r=at().record,[e,n,up]=r.centre_enu,h=r.shell_local_x_heading_rad;
  const dx=510.08-e,dn=-1589.49-n,x=dx*Math.cos(h)+dn*Math.sin(h)-1,z=dx*Math.sin(h)-dn*Math.cos(h)+8.5;
  const below=20.645,street=below+17*.165,eye=1.48;
  const points=[[x+2.2,street,z],[x,street,z],[x-4.845,below,z],[x-6.325,below,z],[25.75,below,z],[25.75,below,8],[18,below,8],[18,below,-14.35],[17.05,below,-14.35],[14.25,below-(below-.75)/12,-14.35],[13.6,below-(below-.75)/12,-14.35],[13.6,below-(below-.75)/12,-12.3],[14.25,below-(below-.75)/12,-12.3],[17.05,below-(below-.75)/6,-12.3]];
  const curve=new T.CurvePath();const world=points.map(([x,y,z])=>local([x,y+eye,z]));for(let i=1;i<world.length;i++)curve.add(new T.LineCurve3(world[i-1],world[i]));
  const lengths=curve.getCurveLengths(),total=curve.getLength(),gallery=lengths[2]/total,stair=lengths[6]/total;
  return u=>{
   const t=u<.3?u/.3*gallery:u<.67?gallery+(u-.3)/.37*(stair-gallery):stair+(u-.67)/.33*(.97-stair);
   const a=curve.getPoint(t),b=curve.getPoint(Math.min(1,t+.025));b.y-=u<.30||u>.67?.46:.09;return [a,b];
  };
 }
 function sectionPose(){
  const s=at().contextStation;const centers=s.indices.map(i=>{const [e,n,h]=data.platforms[i].centre_enu;return new T.Vector3(e,h,-n);});
  const middle=centers.reduce((sum,v)=>sum.add(v),new T.Vector3()).multiplyScalar(1/centers.length);middle.y=(Math.min(...centers.map(p=>p.y))+s.surface)/2;
  const side=new T.Vector3(0,0,1).applyQuaternion(at().frame.quaternion);
  const dist=(Math.max(...centers.map(c=>c.distanceTo(middle)))+73)/Math.min(1,api.camera.aspect);
  return [middle.clone().addScaledVector(side,dist).add(new T.Vector3(-12,dist*.36,0)),middle];
 }
 function chooseEvent(i){const all=data.events.filter(e=>e.platform===i&&e.arrive>=28515&&e.depart<32400);return all.find(e=>e.arrive>28810)||all[0];}
 function spec(stage){
  let destination,render=()=>{};
  if(!stage.s){
   const full=overviewPose();destination=full;
   if(stage.n===0)render=u=>{const pos=full[0].clone().applyAxisAngle(new T.Vector3(0,1,0),.16*ease(u));pose(pos,full[1]);api.setTime(28500+11*u);};
   else {const begin=at().clock;render=u=>api.setTime(begin+11*u);}
  }else if(stage.n===5){const path=entryPath();destination=path(0);render=u=>pose(...path(u));}
  else if(stage.n===7){destination=cur();const end=sectionPose();api.network.visible=true;render=u=>mixPose(destination,end,ease(Math.min(1,u/.70)));}
  else{
   destination=stage.n===6?[local([9.2,2.72,-3.78]),local([2.85,1.58,-1.0])]:signPose();
   const event=stage.n===6?data.events[J.board.event]:chooseEvent(at().selection);
   render=u=>{if(event){
    const from=event.arrive-(stage.n===6?12:15),to=stage.n===6?event.depart+12:event.open[1]+2;
    api.setTime(from+(to-from)*u);}
    if(stage.n!==6){const next=destination[0].clone().lerp(destination[1],u*.095);pose(next,destination[1]);}
   };
  }
  return {destination,render};
 }
 let currentIndex=-1;
 async function show(index,id){
  if(token!==id)return;
  if(index===stages.length){active=false;running=null;endTourPanel();el('tourCaption').hidden=true;api.setPlaying(false);api.clearExtras();api.applyView('Overview');api.status('Network overview');performance.mark('tour-free');return;}
  currentIndex=index;const st=stages[index],name=st.s?named(st.s):null;const prev=cur();
  el('part').textContent='Tour '+(st.n+1)+' / 9';el('title').textContent=name&&st.n===4?name.name:captions[st.n];el('tourCaption').hidden=false;
  if(name){
   pending=true;api.status('Loading '+name.name+'…');
   const i=st.i??name.default;
   if(at().selection!==i||!at().stageReady){if(!await api.select(name,i)&&token===id)throw Error('Cannot load '+name.name);}
   if(token!==id)return;
   if(st.n===7)await Promise.all(name.indices.filter(j=>j!==i).map(j=>api.extra(j)));
   if(token!==id)return;pending=false;api.applyView('Platform');api.status(name.name);
  }else{api.clearExtras();api.applyView('Overview');api.status('Network overview');}
  const next=stages[index+1];if(next?.s){const nextStation=named(next.s);api.prepare(nextStation,next.i??nextStation.default).catch(()=>{});}
  const {destination,render}=spec(st);
  const transition=index===0?0:(st.n===7?0.8:1.35);
  const travel=prev[0].distanceTo(destination[0]);if(transition&&travel>90)api.network.visible=true;
  pose(...prev);running={travel,id,index,start:performance.now(),hold:(st.seconds||11)*1000,flight:transition*1000,prev,destination,render};
  performance.mark('tour-part-'+(st.n+1)+'-'+index);
 }
 function tourError(e){stop(true);api.status('Tour stopped · '+e.message);console.error(e);}
 function start(){stop();api.setFollowing(false);api.setPlaying(false);active=true;restorePanel=!el('card').hidden;panel(false);const id=token;api.applyView('Overview');performance.mark('tour-start');show(0,id).catch(tourError);}
 function tick(ms){
  if(at().following&&at().record?.id===J.alight.platform&&at().clock>=J.t_end_s-9){
   const t=at().clock;
   if(lastRevealTime!==t){
    if(!revealFrom)revealFrom=cur();
    const d=common.streetDoors[J.alight.platform],e=vector(d.centre),out=vector(d.way_out_unit),right=vector(d.right_unit);
    const eye=e.clone().addScaledVector(out,9).addScaledVector(right,4.2);eye.y+=3.15;
    const target=e.clone().addScaledVector(out,.65);target.y+=1.05;
    mixPose(revealFrom,[local(eye.toArray()),local(target.toArray())],ease(Math.min(1,(t-J.t_end_s+9)/6.5)));lastRevealTime=t;
   }
  }
  const s=running;if(!s||s.id!==token)return;const t=Math.max(0,ms-s.start);
  if(s.flight&&t<s.flight){const u=ease(t/s.flight);
   if(s.travel>90){const lift=Math.sin(Math.PI*u)*Math.min(490,s.travel*.14);
    const eye=s.prev[0].clone().lerp(s.destination[0],u);eye.y+=lift;
    const target=s.prev[1].clone().lerp(s.destination[1],u);pose(eye,target);
   }else mixPose(s.prev,s.destination,u);return;}
  if(t>=s.flight+s.hold){running=null;show(s.index+1,s.id).catch(tourError);return;}
  if(!s.landed){s.landed=true;api.network.visible=!stages[s.index].s||stages[s.index].n===7;pose(...s.destination);}s.render(Math.max(0,(t-s.flight)/s.hold));
 }
 async function follow(){
  stop();revealFrom=null;lastRevealTime=null;const id=token;api.setPlaying(false);const first=named('South Kensington');pending=true;
  if(!await api.select(first,0)||id!==token)return;pending=false;
  api.applyView('Street entrance');api.setFollowing(true);api.setTime(J.t_start_s);
  api.status('South Kensington → Knightsbridge · press Play');api.prepare(named('Knightsbridge'),4).catch(()=>{});
 }
 function followPose(tag){
  const t=at().clock;
  if(at().record?.id===J.alight.platform&&t>=J.alight.cross_s-1.8&&t<=J.alight.cross_s+3.4){
   pose(local([J.door_x_m+2.4,2.5,-3.65]),local([J.door_x_m-1.3,1.45,-.85]));return;
  }
  const inCar=tag.frame<0,f=(inCar&&tag.aisle?tag.aisle:tag.fwd).clone();f.y=0;if(f.lengthSq()<.01)return;f.normalize();
  const eye=tag.pos.clone().addScaledVector(f,inCar?-2.55:-2.15);eye.y+=inCar?1.63:1.78;
  if(inCar)eye.add(new T.Vector3(-f.z,0,f.x).multiplyScalar(.30));
  const look=tag.pos.clone().addScaledVector(f,inCar?2.25:.65);look.y+=inCar?1.45:1.26;pose(eye,look);
 }
 function journeyTick(){if(!at().following)return;const t=at().clock;
  if(!journeySwap)api.status(t>J.board.depart_s?'Riding to Knightsbridge':'South Kensington · passenger journey');
  if(t>=J.alight.arrive_s-14&&!journeySwap){journeySwap=true;const id=token;
   api.select(named('Knightsbridge'),data.platforms.findIndex(p=>p.id===J.alight.platform)).then(()=>{if(id===token&&at().following){api.paint();api.status('Knightsbridge · passenger journey');}}).catch(tourError);}
  if(t>=J.t_end_s){api.setPlaying(false);api.status('Knightsbridge · journey complete');}
 }
 function supported(g,st){
  let item=renderedSupport.get(g);if(!item){const meshes=[];g.traverseVisible(o=>{if(o.isMesh&&/ground|pavement|street|deck|entrance|stair|landing/i.test(o.name))meshes.push(o);});item={meshes,cache:new Map()};renderedSupport.set(g,item);}
  const key=[Math.round(st.x*2),Math.round(st.y*2),Math.round(st.z*2)].join(',');if(item.cache.has(key))return item.cache.get(key);
  const p=g.localToWorld(vector([st.x,st.y+.65,st.z]));const ray=new T.Raycaster(p,new T.Vector3(0,-1,0),0,1.55);
  const ok=ray.intersectObjects(item.meshes,false).length>0;item.cache.set(key,ok);return ok;
 }
 el('skip').onclick=()=>stop(true);el('replay').onclick=start;el('follow').onclick=()=>follow().catch(tourError);
 for(const id of ['views','next','faces','play','speed'])el(id).addEventListener('click',()=>{if(active)stop();else if(at().following&&(id==='views'||id==='next'))stop();},true);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'){matches.hidden=true;if(active||at().following)stop(true);return;}
  if(e.target.matches('input,select,textarea'))return;if(e.key.toLowerCase()==='h'){e.preventDefault();togglePanel();}});
 const canvas=el('map');let origin=null;
 canvas.addEventListener('pointerdown',e=>{origin=[e.clientX,e.clientY];});
 canvas.addEventListener('pointermove',e=>{if(origin&&e.buttons&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>3){if(active||at().following)stop();origin=null;}},true);
 canvas.addEventListener('pointerup',()=>origin=null);canvas.addEventListener('wheel',()=>{if(active||at().following)stop();},{passive:true,capture:true});
 return {begin(){if(new URL(location.href).searchParams.get('tour')!=='0')start();},tick,stationChanged,faceChanged,journeyTick,followPose,supported,
  doorSetup(i,g,rows,tag){const pid=data.platforms[i].id;return doorSetup(pid,i,g,rows,tag,common.streetDoors[pid]);},moveDoor};
}
