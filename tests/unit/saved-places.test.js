import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSavedPlaces } from '../../web/js/format-store.js';

test('group recent favorites by city, country and activity without losing dates or notes', () => {
  const places = ['hotel', 'cafe', 'museum', 'bar'].map((poi_type, osm_id) => ({
    poi_type, osm_id, city: 'Paris', country_code: 'FR', favorite_since: '2026-04-03', favorite_notes: 'Quiet',
  }));
  const groups = new Map(groupSavedPlaces([...places, { osm_id: '../bad' }, { ...places[0], osm_id: 5, country_code: 'US' }]));
  assert.equal(groups.size, 4);
  assert.deepEqual(groups.get('Paris, FR · Eat'), [places[1], places[3]]);
  assert.deepEqual(groups.get('Paris, FR · Stay'), [places[0]]);
  assert.deepEqual(groups.get('Paris, FR · See'), [places[2]]);
  assert.deepEqual(groupSavedPlaces([]), []);
});
