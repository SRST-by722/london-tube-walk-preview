// The camera uses the adjusted calls of the train the passenger actually boarded.
// This also distinguishes platforms serving the same station on different tracks.
const approachSeconds = 20;
const departureSeconds = 17;

export function indexRideCalls(events) {
  const byTrip = new Map();
  for (const event of events) {
    if (!byTrip.has(event.trip)) byTrip.set(event.trip, []);
    byTrip.get(event.trip).push(event);
  }
  for (const calls of byTrip.values()) calls.sort((a,b) => a.arrive-b.arrive || a.depart-b.depart);
  return byTrip;
}

export function callsForRide(byTrip, ride) {
  const calls = byTrip.get(ride.trip) || [];
  const board = calls.indexOf(ride.board);
  const alight = calls.indexOf(ride.alight);
  if (board < 0 || alight <= board) throw Error('Ride does not match the scheduled train calls.');
  return calls.slice(board, alight+1).map((event, index, events) => {
    const previous = events[index-1], next = events[index+1];
    // Very short interstation runs divide their available time equally. A dwell
    // always remains with its own platform, including on a multi-platform line.
    const approach = previous ? Math.max(0,Math.min(approachSeconds,(event.arrive-previous.depart)/2)) : approachSeconds;
    const departure = next ? Math.max(0,Math.min(departureSeconds,(next.arrive-event.depart)/2)) : departureSeconds;
    return {event, index, first:index===0, terminal:index===events.length-1,
      showFrom:event.arrive-approach, showUntil:event.depart+departure};
  });
}

// While between stations, the upcoming station can be loaded in the background.
// The exterior train shot stays visible until the approach window actually begins.
export function rideCallAt(calls, seconds) {
  const call = calls.find(item => seconds < item.showUntil) || calls.at(-1);
  if (seconds < call.showFrom || seconds > call.showUntil) return {call,phase:null};
  const event=call.event;
  const phase=seconds<event.arrive?'approach':seconds<=event.depart?'dwell':'departure';
  return {call,phase};
}
