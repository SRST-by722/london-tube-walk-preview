// Build rides between represented platform calls on the same adjusted train.
export function createPlanner(data, start = 28500, end = 32400) {
  const trips = new Map(data.trips.map(trip => [trip.id, trip]));
  const stationOf = event => data.platforms[event.platform].station_id;
  const byTrip = new Map();
  for (const event of data.events) {
    if (!byTrip.has(event.trip)) byTrip.set(event.trip, []);
    byTrip.get(event.trip).push(event);
  }
  const rides = new Map(data.stations.map(station => [station.id, []]));
  for (const [tripId, calls] of byTrip) {
    calls.sort((a, b) => a.arrive - b.arrive);
    for (let i = 0; i < calls.length; i++) {
      const board = calls[i];
      if (board.open[1] < start + 8) continue;
      for (const alight of calls.slice(i + 1)) {
        const from = stationOf(board), to = stationOf(alight);
        if (from === to || board.depart >= alight.arrive || alight.open[1] + 8 >= end) continue;
        rides.get(from).push({from, to, trip: tripId, line: trips.get(tripId).line, board, alight});
      }
    }
  }
  // Prefer fewer changes, then the earliest arrival for that many rides.
  // Keep an earlier arrival with more rides when it can unlock a later connection.
  const cache = new Map();
  function routesFrom(from) {
    if (cache.has(from)) return cache.get(from);
    const paths = new Map();
    const earliest = new Map([[from, start]]);
    let frontier = new Map([[from, {arrival:start, legs:[]}]]);
    while (frontier.size) {
      const next = new Map();
      for (const [origin, prev] of frontier) {
        const ready = prev.arrival + (prev.legs.length ? 90 : 0);
        for (const ride of rides.get(origin) || []) {
          const arrival = ride.alight.open[1];
          if (ride.board.open[1] < ready || arrival >= (earliest.get(ride.to) ?? Infinity)) continue;
          if (arrival >= (next.get(ride.to)?.arrival ?? Infinity)) continue;
          next.set(ride.to, {arrival, legs:[...prev.legs,ride]});
        }
      }
      for (const [id,path] of next) {
        if (!paths.has(id)) paths.set(id,path);
        earliest.set(id,path.arrival);
      }
      frontier = next;
    }
    cache.set(from,paths);
    return paths;
  }
  return {routesFrom};
}

// The added traveller walks through a modelled open door. During each ride the
// same traveller uses carriage-local positions, so motion comes from that train.
export function ridePassenger(data, common, ride) {
  const a = ride.board, b = ride.alight;
  const board = a.open[1] + 2, alight = b.open[1] + 1;
  const g = i => common.geom[common.platform_geom[i]];
  const ga = g(a.platform), gb = g(b.platform);
  const cars = data.trains[data.platforms[a.platform].train_type].cars;
  const doors = cars.flatMap(car => car.doors_x_m);
  const door = doors.filter(x => x >= 0).sort((one,two) => one-two)[0];
  const wait = [door + 2, null, ga.lane_a], inside = [door + .55, null, -.3];
  const legs = [
    ['h',board-8,board,a.platform,...wait,0],
    ['w',board,board+3,a.platform,[...wait,door,null,ga.out_z,door,null,ga.in_z,...inside]],
    ['h',board+3,alight,-1,...inside,-90],
    ['w',alight,alight+3,b.platform,[...inside,door,null,gb.in_z,door,null,gb.out_z,door+1.6,null,gb.lane_a]],
    ['w',alight+3,alight+6,b.platform,[door+1.6,null,gb.lane_a,door+4.8,null,gb.lane_a]],
  ];
  return {trip:ride.trip,tag:true,c:2,s:1,b:1,legs,t0:legs[0][1],t1:legs.at(-1)[2]};
}
