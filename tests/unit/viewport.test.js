import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseViewport, registerSearchRoutes } from '../../src/api/search.js';
import TravelDatabase from '../../src/database.js';

test('reject invalid, empty, wrapped and overly large bounds', () => {
  for (const raw of ['0,0,1,1', '', '1,2,,4', '1,1,1,1', '179,0,-179,1', '0,90,0.1,90.1', '1,1,2,NaN', '181,0,181.1,0.1']) {
    assert.equal(parseViewport(raw), null);
  }
});

test('bound coordinate search before paging and pass category filters separately', async () => {
  let handler;
  registerSearchRoutes({ get(path, fn) { if (path.endsWith('/pois')) handler = fn; } });
  const db = Object.create(TravelDatabase.prototype);
  let calls = 0;
  db.pool = { async query(sql, params) {
    calls++;
    assert.match(sql, /ST_MakeEnvelope\(\$4, \$5, \$6, \$7, 4326\).*ANY\(\$8\).*p.osm_id ASC LIMIT \$9 OFFSET \$10/s);
    assert.deepEqual(params.slice(2), [8, 4, 52, 4.1, 52.1, ['hotel'], 10, 20]);
    return {rows: []};
  } };
  for (const fn of ['enrichWithGoogleData','addStayQualityScores','addPhotoUrls','addFavoriteStatus']) db[fn] = async rows => rows;
  db.getServerBaseUrl = async () => 'https://example.org';
  const res = { writeHead(code) { this.code = code; }, end() {} };
  const query = { bbox: '4,52,4.1,52.1', poi_type:'hotel', limit:'10', offset:'20' };
  for (const conflict of [{q:'x'}, {city_name:'x'}, {latitude:'52',longitude:'4'}, {radius_km:'20'}, {bbox:'bad'}]) {
    await handler({},res,{db,query:{...query,...conflict}});
    assert.equal(res.code,400);
  }
  await handler({},res,{db,query});
  assert.equal(res.code,200);
  assert.equal(calls,1);
});
