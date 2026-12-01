// Stops come from the particular simulated service ridden on each leg.
export function itineraryLegs(data, rides) {
  const names = new Map(data.stations.map(s => [s.id,s.name]));
  const lines = new Map(data.net.lines.map(l => [l.id,l]));
  return rides.map(ride => {
    const stops = data.events
      .filter(e => e.trip === ride.trip && e.arrive >= ride.board.arrive && e.arrive <= ride.alight.arrive)
      .sort((a,b) => a.arrive-b.arrive)
      .map(e => ({name:names.get(data.platforms[e.platform].station_id), arrive:e.arrive, depart:e.depart}));
    const platform = data.platforms[ride.board.platform];
    const direction = platform.direction?.split('_').find(word => /^(north|south|east|west)bound$/.test(word));
    const line=lines.get(ride.line);
    return {line:line.name,colour:line.colour,direction,stops};
  });
}
export function locationAt(legs, legIndex, t, complete=false) {
  const stops = legs[legIndex].stops;
  if (complete) return {kind:'complete',index:stops.length-1,text:'Arrived at '+stops.at(-1).name};
  for (let i=0; i<stops.length; i++) {
    const stop=stops[i];
    if (i && t<stop.arrive) return {kind:'between',index:i,text:'Left '+stops[i-1].name+' · Next: '+stop.name};
    if (t<=stop.depart || i===stops.length-1) {
      const prefix = i===0 && legIndex>0 ? 'Changing at ' : 'At ';
      return {kind:'at',index:i,text:prefix+stop.name};
    }
  }
}
const hhmm = seconds => {
  const mins=Math.floor(seconds/60);
  return String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');
};
function node(tag, text, cls) {
  const elem=document.createElement(tag);
  if(text)elem.textContent=text;
  if(cls)elem.className=cls;
  return elem;
}
function badge(leg) {
  const label=node('span',leg.line,'line-badge');
  const [r,g,b]=leg.colour.match(/[0-9a-f]{2}/gi).map(hex=>{
    const channel=parseInt(hex,16)/255;
    return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
  });
  label.style.backgroundColor=leg.colour;
  label.style.color=(.2126*r+.7152*g+.0722*b)>.179?'#000':'#fff';
  return label;
}
export function installItinerary(data, element, onExpand) {
  const toggle=element.querySelector('button'), body=element.querySelector('.itinerary-body');
  const summary=element.querySelector('.journey-summary'), current=element.querySelector('.journey-current');
  toggle.prepend(node('span','Journey','journey-short'));
  let legs=[],rows=[],lastKey='';
  const narrow=matchMedia('(max-width: 720px)');
  function bringIntoView(row){
    if(!row||body.hidden)return;
    const rect=row.getBoundingClientRect(),box=body.getBoundingClientRect();
    if(rect.bottom>box.bottom||rect.top<box.top)body.scrollTop+=rect.top-box.top-body.clientHeight*.35;
  }
  function expand(open){
    body.hidden=!open;
    element.classList.toggle('folded',!open);
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open?'Collapse journey details':'Show journey details');
    toggle.title=open?'Collapse journey details':'Show journey details';
    if(open){
      onExpand?.();
      bringIntoView(body.querySelector('[aria-current="step"],[data-state="between"]'));
    }
  }
  toggle.onclick=()=>expand(body.hidden);
  expand(!narrow.matches);
  narrow.addEventListener('change',event=>{if(event.matches)expand(false);});
  function show(rides, message) {
    legs=itineraryLegs(data,rides);rows=[];lastKey='';body.replaceChildren();body.scrollTop=0;
    if(!legs.length){summary.textContent='Journey';current.textContent=message;return;}
    const start=legs[0].stops[0],end=legs.at(-1).stops.at(-1);
    summary.textContent=start.name+' → '+end.name;
    current.textContent='Route preview · '+Math.max(1,Math.round((end.arrive-start.depart)/60))+' min';
    legs.forEach((leg,i)=>{
      const title=node('h3');title.append(badge(leg));
      if(leg.direction)title.append(' · '+leg.direction);
      body.append(title);
      const list=node('ol',null,'stop-list');list.style.setProperty('--line-colour',leg.colour);body.append(list);
      const stopRows=[];
      leg.stops.forEach((stop,index)=>{
        const row=node('li'), name=node('span',stop.name),time=node('time',hhmm(index===0?stop.depart:stop.arrive));
        row.append(name,time);list.append(row);stopRows.push(row);
        if(i>0&&index===0){
          const transfer=node('small',null,'transfer-lines');
          transfer.append('Change from ',badge(legs[i-1]),' to ',badge(leg));
          row.append(transfer);
        }
      });
      rows.push(stopRows);
    });
  }
  function update(legIndex,seconds,complete=false){
    if(!legs.length||legIndex<0||legIndex>=legs.length)return;
    const state=locationAt(legs,legIndex,seconds,complete);
    const key=[legIndex,state.index,state.kind].join('/');
    if(key===lastKey)return;lastKey=key;
    current.textContent=state.text;
    rows.forEach((group,j)=>group.forEach((row,i)=>{
      row.removeAttribute('aria-current');
      if(j<legIndex || (j===legIndex&&i<state.index))row.dataset.state='passed';
      else if(j===legIndex&&i===state.index){
        row.dataset.state=state.kind;
        if(state.kind!=='between')row.setAttribute('aria-current','step');
      }else delete row.dataset.state;
    }));
    bringIntoView(rows[legIndex][state.index]);
  }
  return {show,update,collapse:()=>expand(false)};
}
