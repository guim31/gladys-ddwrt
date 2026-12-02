// -----------------------------------------------------------------------------
// The dashboard widgets (src/widgets.js): every content passes the SDK
// validator (vocabulary and budget of the core) in every language and state,
// each block can be hidden, and the presence widget shows the Gladys names.
// (Adapted from guim31/gladys-openwrt.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { ROUTER_BLOCKS, shortDuration } from '../src/widgets.js';
import { baseConfig, createAll, createWorld, later } from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, { settings = {}, language = 'en' } = {}) {
  const ack = await w.fake.widgetGet(key, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, ack.error);
  const result = ack.data.content;
  assert.deepEqual(validateWidgetContent(result), [], `${key} (${language}) is valid`);
  return result;
}

const types = (result) => result.components.map((component) => component.type);

test('router: load, rates, Wi-Fi clients, WAN and uptime, in every language', async (t) => {
  const w = await world(t);
  w.router.traffic(7_500_000, 750_000);
  await later(w, 1);
  for (const language of LANGS) {
    const result = await content(w, 'router', { language });
    assert.deepEqual(types(result), ['value', 'value', 'value', 'value', 'status']);
    assert.equal(result.components[1].value, '1.0');
    assert.equal(result.components[3].value, 3);
  }
  const status = (await content(w, 'router', { language: 'fr' })).components.at(-1);
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['WAN', 'Connecté'],
      ['Allumé depuis', '3 j 4 h'],
    ],
  );
});

test('router: every block can be hidden', async (t) => {
  const w = await world(t);
  const all = await content(w, 'router', { settings: { hide: [...ROUTER_BLOCKS] } });
  assert.deepEqual(types(all), ['text'], 'the router name stays');
  const noRates = await content(w, 'router', { settings: { hide: ['rates'] } });
  assert.ok(!noRates.components.some((c) => c.unit === 'Mbit/s'));
});

test('router: no address, a refused password, unreachable', async (t) => {
  const empty = await world(t, { config: { host: '' } });
  assert.match((await content(empty, 'router')).components[0].text, /Enter the address/);
  const refused = await world(t, { config: baseConfig({ password: 'wrong-password-1' }) });
  const result = await content(refused, 'router', { language: 'de' });
  assert.deepEqual(types(result), ['text', 'status']);
  assert.equal(result.components[1].items[0].value, 'Fehler');
  const w = await world(t);
  w.network.down.add('192.0.2.1');
  await later(w, 1);
  assert.equal((await content(w, 'router')).components[1].items[0].value, 'Unreachable');
});

test('presence: Gladys names, present first, away with the time since, the filter', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  assert.match((await content(w, 'presence')).components[0].text, /No device followed/);
  await createAll(w, (d) => d.name !== 'DD-WRT 192.0.2.1');
  const alice = w.gladys.devices.find((d) => d.name === 'phone-alice');
  alice.name = "Alice's phone";
  await w.fake.deviceUpdated(alice);
  w.router.leave('02:11:22:33:44:02');
  await later(w, 1);
  await later(w, 120);
  w.router.model.stations = w.router.model.stations.filter((s) => s.mac !== '02:11:22:33:44:01');
  w.router.join({ mac: '02:11:22:33:44:01', ifname: 'wlan0', signal: -50, noise: -95 });
  await later(w, 1);
  const result = await content(w, 'presence', { language: 'fr' });
  assert.equal(result.components[0].value, 2);
  const rows = result.components.at(-1).items.map((item) => [item.label, item.value]);
  assert.deepEqual(rows[0], ["Alice's phone", 'Présent']);
  assert.ok(rows.some(([label, value]) => label === 'laptop-bob' && value === 'Absent · 2 h'));
  const present = await content(w, 'presence', { settings: { show: 'present' } });
  assert.ok(present.components.at(-1).items.every((item) => item.value === 'Present'));
  for (const language of LANGS) {
    await content(w, 'presence', { language });
  }
});

test('presence: the router unreachable is said, nobody is sent away', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  w.network.down.add('192.0.2.1');
  await later(w, 10);
  const result = await content(w, 'presence');
  assert.deepEqual(types(result).slice(0, 2), ['value', 'text']);
  assert.match(result.components[1].text, /Unreachable/);
});

test('short durations', () => {
  assert.equal(shortDuration(59, 'en'), '0 min');
  assert.equal(shortDuration(3 * 3600, 'fr'), '3 h');
  assert.equal(shortDuration(2 * 86400 + 3600, 'de'), '2 T 1 h');
  assert.equal(shortDuration(86400, 'es'), '1 d');
});
