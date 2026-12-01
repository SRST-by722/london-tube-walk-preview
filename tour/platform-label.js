export function platformLabel(platform,lines) {
  const names = (platform.lines || [platform.line]).map(id => lines.find(line => line.id === id)?.name || id);
  const tokens=(platform.direction || '').split('_');
  let direction=tokens.find(word=>['northbound','southbound','eastbound','westbound'].includes(word));
  if (platform.static) direction='static platform';
  else if(tokens.includes('terminal')) direction=tokens.includes('ending')?'arrivals':tokens.includes('starting')?'departures':'terminus';
  return [names.join(' / '),direction,platform.towards && 'to '+platform.towards].filter(Boolean).join(' · ');
}
