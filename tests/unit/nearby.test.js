import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { accommodationTypes, attractionTypes } from '../../src/poi-view-utils.js';

function loadHome() {
  const requests = [];
  const controls = {};
  const control = id => controls[id] ??= {
    id, textContent: id, listeners: {}, replaceChildren() {}, setAttribute() {}, focus() {},
    append(el) { this.child = el; },
    addEventListener(key, handler) { this.listeners[key] = handler; },
  };
  const tabs = ['restaurants', 'hotels', 'places'].map(control);
  const context = vm.createContext({
    URL, URLSearchParams, navigator: {}, location: { href: 'https://test.local/' },
    history: { replaceState() {} },
    FormData: class { constructor() { return [['q', ' Garden '], ['cuisine', 'thai']]; } },
    document: {
      querySelector: control, querySelectorAll: () => tabs, getElementById: control,
      createElement: () => ({}),
    },
    IntersectionObserver: class { observe() {} },
    fetch: url => new Promise(resolve => requests.push({
      params: new URL(url, 'https://test.local').searchParams,
      finish: ok => resolve({ ok, json: async () => ({ results: [] }) }),
    })),
  });
  vm.runInContext(fs.readFileSync('public/home.js', 'utf8'), context);
  return { requests, controls, context };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('switching while loading retains fallback city and discards obsolete failures', async () => {
  const { requests, controls, context } = loadHome();
  assert.equal(requests[0].params.get('poi_type'), 'restaurant');
  controls.hotels.listeners.click();
  controls.hotels.listeners.click();
  controls.hotels.listeners.keydown({ key: 'End', preventDefault() {} });
  assert.equal(requests.length, 3);
  assert.equal(requests[1].params.get('poi_types'), accommodationTypes.join(','));
  assert.equal(requests[2].params.get('poi_types'), attractionTypes.join(','));
  for (const { params } of requests) {
    assert.equal(params.get('latitude'), requests[0].params.get('latitude'));
    assert.equal(params.get('longitude'), requests[0].params.get('longitude'));
    assert.equal(params.get('limit'), '25');
    assert.equal(params.get('radius_km'), '10');
    assert.equal(params.get('offset'), '0');
  }
  requests[2].finish(true);
  await settle();
  requests[1].finish(false);
  requests[0].finish(false);
  await settle();
  assert.equal(controls['#retry-search'].hidden, true);
  assert.match(controls['#restaurant-list'].child.textContent, /No places/);
  assert.equal(context.restaurantMeta({}), '');
  assert.equal(context.document.title, 'Nearby places');
});

test('name and cuisine survive retry and stay out of hotel queries', async () => {
  const { controls, requests } = loadHome();
  controls['#filters'].listeners.submit({ preventDefault() {} });
  requests[1].finish(false);
  await settle();
  assert.equal(controls['#retry-search'].hidden, false);
  controls['#retry-search'].listeners.click();
  assert.equal(requests[2].params.get('q'), 'Garden');
  assert.equal(requests[2].params.get('cuisine'), 'thai');
  requests[2].finish(true);
  await settle();
  assert.match(controls['#restaurant-list'].child.textContent, /name and cuisine/);
  controls.hotels.listeners.click();
  assert.equal(requests[3].params.has('q'), false);
  assert.equal(requests[3].params.has('cuisine'), false);
});
