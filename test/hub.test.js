// -----------------------------------------------------------------------------
// The hub against the fake DD-WRT router and the SDK's fake Gladys: presence
// and its departure delay, the scene events, the WAN rates, the states
// published only when they change, the failures and the connection test.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeDdwrt, baseConfig, createAll, createWorld, ids, later } from './helpers/world.js';

const ALICE = '02:11:22:33:44:01';
const NAS = '02:11:22:33:44:10';

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const events = (w, key) => w.fake.sceneEvents.filter((event) => event.key === key);

test('discovery: the router and the clients seen, named by their DHCP host name', async (t) => {
  const w = await world(t);
  const [router, ...clients] = w.fake.discoveredDevices;
  assert.equal(router.external_id, ids(w.gladys).router().device);
  assert.equal(router.should_poll, false);
  assert.deepEqual(
    clients.map((c) => c.name),
    ['phone-alice', 'laptop-bob', 'Device 02:11:22:33:44:03', 'nas'],
  );
  // The WAN side of the ARP table (the ISP box on eth0) is not a client.
  assert.ok(!clients.some((c) => c.name.includes('02:AA:BB')));
  // A wired device has no Wi-Fi signal feature.
  const nas = clients.find((c) => c.name === 'nas');
  assert.deepEqual(
    nas.features.map((f) => f.external_id.split(':').pop()),
    ['presence', 'ip_address'],
  );
});

test('presence: Wi-Fi by default, away after the delay, arrival and departure events', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 5 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(ALICE).feature('presence');
  assert.equal(w.fake.lastState(presence), 1);
  // The NAS is wired: not seen without the ARP option, away after the delay.
  const nas = ids(w.gladys).client(NAS).feature('presence');
  assert.equal(w.fake.lastState(nas), undefined);
  await later(w, 6);
  assert.equal(w.fake.lastState(nas), 0);
  assert.equal(events(w, 'device_left').length, 0, 'unknown → away is no departure');

  w.router.leave(ALICE);
  await later(w, 3);
  assert.equal(w.fake.lastState(presence), 1, 'still within the delay');
  await later(w, 3);
  assert.equal(w.fake.lastState(presence), 0);
  const [left] = events(w, 'device_left');
  assert.deepEqual(left.data, {
    device: ids(w.gladys).client(ALICE).device,
    name: 'phone-alice',
    mac: ALICE,
  });

  w.router.join({ mac: ALICE, ifname: 'wlan0', signal: -48, noise: -95 });
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1);
  const [arrived] = events(w, 'device_arrived');
  assert.equal(arrived.data.name, 'phone-alice');
  assert.equal(arrived.data.ip, '192.0.2.101');
});

test('presence: the ARP option sees the wired devices, the DHCP option the leases', async (t) => {
  const w = await world(t, { config: baseConfig({ presence_arp: true }) });
  await createAll(w);
  assert.equal(w.fake.lastState(ids(w.gladys).client(NAS).feature('presence')), 1);
  const third = ids(w.gladys).client('02:11:22:33:44:03').feature('presence');
  w.router.leave('02:11:22:33:44:03');
  await later(w, 10);
  assert.equal(w.fake.lastState(third), 0, 'a lease alone is not presence by default');
  await w.fake.configUpdated(baseConfig({ presence_dhcp: true }));
  await later(w, 1);
  assert.equal(w.fake.lastState(third), 1);
});

test('the router unreachable never sends the household away', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  w.network.down.add('192.0.2.1');
  await later(w, 30);
  assert.equal(w.fake.lastState(ids(w.gladys).client(ALICE).feature('presence')), 1);
  assert.deepEqual(w.fake.connectionStatus.connected, false);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  w.network.down.delete('192.0.2.1');
  await later(w, 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.transports.at(-1).transport, 'local');
});

test('IP address and Wi-Fi signal of a followed device; small signal moves are not sent', async (t) => {
  const w = await world(t);
  await createAll(w);
  const id = ids(w.gladys).client(ALICE);
  assert.equal(w.fake.lastState(id.feature('ip_address')), '192.0.2.101');
  assert.equal(w.fake.lastState(id.feature('wifi_signal')), -52);
  const station = w.router.model.stations.find((s) => s.mac === ALICE);
  const count = () =>
    w.fake.states.filter((s) => s.device_feature_external_id === id.feature('wifi_signal')).length;
  const before = count();
  station.signal = -53;
  await later(w, 1);
  station.signal = -51;
  await later(w, 1);
  assert.equal(count(), before, '±1 dBm is noise');
  station.signal = -60;
  await later(w, 1);
  assert.equal(w.fake.lastState(id.feature('wifi_signal')), -60);
});

test('WAN: rates from the counters, link down and up with the outage length', async (t) => {
  const w = await world(t);
  await createAll(w);
  const router = ids(w.gladys).router();
  w.router.traffic(75_000_000, 7_500_000);
  await later(w, 1);
  assert.equal(w.fake.lastState(router.feature('wan_download')), 10);
  assert.equal(w.fake.lastState(router.feature('wan_upload')), 1);
  assert.equal(w.fake.lastState(router.feature('wan_link')), 1);

  w.router.wanDown();
  await later(w, 1);
  assert.equal(w.fake.lastState(router.feature('wan_link')), 0);
  assert.equal(events(w, 'wan_down').length, 1);
  await later(w, 1);
  assert.equal(events(w, 'wan_down').length, 1, 'once per outage');
  w.router.wanUp();
  await later(w, 3);
  assert.deepEqual(events(w, 'wan_up')[0].data, { down_minutes: 4 });
});

test('PPPoE on an older build: no rates until the WAN interface is set', async (t) => {
  const router = new FakeDdwrt({ fixture: 'broadcom-r14929-pppoe', bandwidthTable: false });
  const w = await world(t, { router });
  const names = () =>
    w.fake.discoveredDevices[0].features.map((f) => f.external_id.split(':').pop());
  assert.ok(!names().includes('wan_download'));
  await w.fake.configUpdated(baseConfig({ wan_interface: 'ppp0' }));
  router.traffic(1_000_000, 100_000);
  await later(w, 1);
  assert.ok(names().includes('wan_download'));
  const ack = await w.fake.action('test_connection');
  assert.match(ack.data.message.en, /WAN rates read on ppp0/);
});

test('unknown device: learned silently at the first reading, then fired once', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'gladys-ddwrt-'));
  const w = await world(t, { dataDir });
  assert.equal(events(w, 'unknown_device_connected').length, 0);
  w.router.join(
    { mac: '02:11:22:33:44:77', ifname: 'wlan1.1', signal: -70, noise: -92 },
    { hostname: 'visitor', ip: '192.0.2.120', mac: '02:11:22:33:44:77', expires: '12:00:00' },
  );
  await later(w, 1);
  await later(w, 1);
  const fired = events(w, 'unknown_device_connected');
  assert.equal(fired.length, 1);
  assert.deepEqual(fired[0].data, {
    mac: '02:11:22:33:44:77',
    ip: '192.0.2.120',
    host_name: 'visitor',
    source: 'wifi',
    interface: 'wlan1.1',
  });
  // After a restart, the MACs already seen stay known.
  await w.app.stop();
  const again = await world(t, { dataDir, router: w.router });
  await later(again, 1);
  assert.equal(events(again, 'unknown_device_connected').length, 0);
});

test('states: only the changes, everything again for a device just added', async (t) => {
  const w = await world(t);
  await createAll(w, (d) => d.name === 'DD-WRT 192.0.2.1');
  await later(w, 1); // the first rates need two readings
  const count = w.fake.states.length;
  await later(w, 1);
  assert.equal(w.fake.states.length, count, 'nothing changed, nothing sent');
  const alice = w.fake.discoveredDevices.find((d) => d.name === 'phone-alice');
  await w.fake.deviceCreated(alice);
  assert.equal(w.fake.lastState(ids(w.gladys).client(ALICE).feature('presence')), 1);
  assert.ok(w.fake.widgetRefreshes.includes('presence'));
});

test('a refused password: one try, then a pause; the test action fails in red', async (t) => {
  const w = await world(t, { config: baseConfig({ password: 'wrong-password-1' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.equal(
    w.fake.connectionStatus.message.fr,
    "nom d'utilisateur ou mot de passe refusé par le routeur",
  );
  const tries = w.router.requests.length;
  await later(w, 1);
  assert.equal(w.router.requests.length, tries, 'no new login before the delay');
  const ack = await w.fake.action('test_connection');
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Connexion impossible : nom d'utilisateur/);
});

test('the test action: green report, red without address', async (t) => {
  const w = await world(t);
  const ok = await w.fake.action('test_connection');
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /Vus maintenant : 3 en Wi-Fi/);
  await w.fake.configUpdated({ host: '' });
  const ko = await w.fake.action('test_connection');
  assert.equal(ko.success, false);
  assert.match(ko.error.en, /Enter the address/);
});

test('another router at the same address starts over with its own identity', async (t) => {
  const w = await world(t);
  w.router.model.lanMac = '02:00:5E:99:00:01';
  await later(w, 1);
  assert.equal(
    w.fake.discoveredDevices[0].external_id,
    w.gladys.externalIds('router', '02-00-5e-99-00-01').device,
  );
});

test('the language of the names follows the configuration', async (t) => {
  const w = await world(t, { config: baseConfig({ language: 'fr' }) });
  const [router] = w.fake.discoveredDevices;
  assert.deepEqual(
    router.features.map((f) => f.name),
    [
      'Temps de fonctionnement',
      'Charge système (1 min)',
      'Clients Wi-Fi',
      'Lien WAN',
      'Débit descendant WAN',
      'Débit montant WAN',
    ],
  );
});

test('a router reboot longer than the delay sends nobody away', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 5 }) });
  await createAll(w);
  w.network.down.add('192.0.2.1');
  await later(w, 8);
  w.network.down.delete('192.0.2.1');
  w.router.leave(ALICE); // still reassociating
  await later(w, 1);
  assert.equal(w.fake.lastState(ids(w.gladys).client(ALICE).feature('presence')), 1);
  assert.equal(events(w, 'device_left').length, 0);
  await later(w, 5);
  assert.equal(w.fake.lastState(ids(w.gladys).client(ALICE).feature('presence')), 0);
});

test('a Wi-Fi page that does not answer is no departure', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  const page = w.router.page.bind(w.router);
  w.router.page = (path) => (path === '/Status_Wireless.live.asp' ? null : page(path));
  await later(w, 5);
  await later(w, 5);
  assert.equal(w.fake.lastState(ids(w.gladys).client(ALICE).feature('presence')), 1);
  assert.equal(events(w, 'device_left').length, 0);
});

test('32-bit counters that wrap still give a rate', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.router.model.netdev.rx = 2 ** 32 - 1_000_000;
  await later(w, 1);
  w.router.model.netdev.rx = 6_500_000; // wrapped: 7.5 MB in a minute
  await later(w, 1);
  assert.equal(w.fake.lastState(ids(w.gladys).router().feature('wan_download')), 1);
});

test('the WAN gateway of the ARP table is no client', async (t) => {
  const router = new FakeDdwrt({ bandwidthTable: false });
  const w = await world(t, { router, config: baseConfig({ presence_arp: true }) });
  assert.ok(!w.fake.discoveredDevices.some((d) => d.name.includes('02:AA:BB')));
});

test('a counter reset (new PPPoE session) gives no rate, not a fake spike', async (t) => {
  const w = await world(t);
  await createAll(w);
  const download = ids(w.gladys).router().feature('wan_download');
  await later(w, 1);
  const count = () => w.fake.states.filter((s) => s.device_feature_external_id === download).length;
  const before = count();
  w.router.model.netdev.rx = 1000;
  await later(w, 1);
  assert.equal(count(), before, 'nothing published for that sample');
});
