const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../lib/guestAirportGuide.ts');
const now = Date.parse('2026-12-10T03:00:00Z');
const reservations = [
  { id: 'other', roomId: 'room', checkOut: '2026-12-10T01:00:00Z' },
  { id: 'mine', roomId: 'room', checkOut: '2026-12-11T01:00:00Z' },
];
const drop = { date: '2026-12-11', linked: 'token', dest: 'りんくうタウン', terminal: '2', intent: 'airport', pax: 2 };
test('only the authenticated reservation in the assigned room and departure window is eligible', async () => {
  const { findAirportReservation } = await load();
  assert.equal(findAirportReservation(reservations, 'mine', 'room', now)?.id, 'mine');
  assert.equal(findAirportReservation(reservations, null, 'room', now), null);
  assert.equal(findAirportReservation(reservations, 'mine', 'different', now), null);
  assert.equal(findAirportReservation(reservations, 'mine', 'room', now - 86400000), null);
});
test('only a securely linked airport-bound transfer can personalize the guide', async () => {
  const { airportGuideFromDrop, isOwnDepartureDrop } = await load();
  assert.deepEqual(airportGuideFromDrop(drop, reservations[1].checkOut), { terminal: 't2', mode: 'train', pax: 2 });
  assert.deepEqual(airportGuideFromDrop({ ...drop, dest: '関西国際空港', terminal: '1' }, reservations[1].checkOut), { terminal: 't1', mode: 'car', pax: 2 });
  assert.deepEqual(airportGuideFromDrop({ ...drop, terminal: null, pax: 1 }, reservations[1].checkOut), { terminal: null, mode: 'train', pax: null });
  assert.deepEqual(airportGuideFromDrop({ ...drop, intent: null }, reservations[1].checkOut), { terminal: 't2', mode: null, pax: 2 });
  assert.equal(isOwnDepartureDrop({ ...drop, linked: 'room' }, reservations[1].checkOut), false);
  assert.equal(isOwnDepartureDrop(drop, reservations[1].checkOut), true);
  assert.equal(airportGuideFromDrop({ ...drop, linked: 'room' }, reservations[1].checkOut), null);
  assert.equal(airportGuideFromDrop({ ...drop, intent: 'nankai' }, reservations[1].checkOut), null);
  assert.equal(airportGuideFromDrop({ ...drop, dest: '日根野駅' }, reservations[1].checkOut), null);
  assert.equal(airportGuideFromDrop({ ...drop, date: '2026-12-01' }, reservations[1].checkOut), null);
  assert.equal(airportGuideFromDrop(null, reservations[1].checkOut), null);
});

test('current booking link only uses the authenticated booking', async () => {
  const { findCurrentReservation } = await load();
  const active = reservations.map(r => ({ ...r, checkIn: '2026-12-09T00:00:00Z', checkOut: '2026-12-11T01:00:00Z' }));
  assert.equal(findCurrentReservation(active, 'mine', now)?.id, 'mine');
  assert.equal(findCurrentReservation(active, 'missing', now), null);
});

test('a recent started airport dropoff for this reservation can display guidance outside checkout window', async () => {
  const { airportGuideFromStartedTrip } = await load();
  const trip = { reservation_id: 'mine', direction: 'out', status: 'active', place_key: 'kix2', started_at: new Date(now - 60000).toISOString() };
  assert.deepEqual(airportGuideFromStartedTrip(trip, 'mine', now), { terminal: 't2', mode: 'car', pax: null });
  assert.equal(airportGuideFromStartedTrip(trip, 'other', now), null);
  assert.equal(airportGuideFromStartedTrip({ ...trip, direction: 'in' }, 'mine', now), null);
  assert.equal(airportGuideFromStartedTrip({ ...trip, place_key: 'rinku' }, 'mine', now), null);
  assert.deepEqual(airportGuideFromStartedTrip({ ...trip, status: 'ended', ended_at: new Date(now - 1000).toISOString() }, 'mine', now), { terminal: 't2', mode: 'car', pax: null });
  assert.equal(airportGuideFromStartedTrip({ ...trip, status: 'ended', ended_at: null }, 'mine', now), null);
  assert.equal(airportGuideFromStartedTrip({ ...trip, started_at: new Date(now - 5 * 3600000).toISOString() }, 'mine', now), null);
  assert.equal(airportGuideFromStartedTrip({ ...trip, started_at: new Date(now + 60000).toISOString() }, 'mine', now), null);
  assert.equal(airportGuideFromStartedTrip(null, 'mine', now), null);
});
