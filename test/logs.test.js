// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal reading writes nothing, a failure that repeats is logged
// once, and its end once. Never a password, even at debug.
// (Adapted from guim31/gladys-openwrt.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, baseConfig, createAll, createWorld, later } from './helpers/world.js';

/** Capture the lines of the SDK logger at the given LOG_LEVEL. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  return { lines, clear: () => lines.splice(0), texts: () => lines.map((line) => line.text) };
}

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs.texts().some((text) => text.includes('connected over HTTP, WAN on eth0')),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  const station = w.router.model.stations[0];
  for (let i = 0; i < 5; i += 1) {
    w.router.traffic(1_000_000 * i, 100_000);
    w.router.model.load[0] = 0.1 * i;
    station.signal = -50 - i * 4;
    w.router.join({ mac: `02:11:22:33:44:2${i}`, ifname: 'wlan0', signal: -70, noise: -95 });
    w.router.leave(`02:11:22:33:44:2${i}`);
    await later(w, 1);
  }
  assert.deepEqual(logs.texts(), []);
});

test('a router that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.network.down.add('192.0.2.1');
  for (let i = 0; i < 6; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.equal(logs.lines[0].stream, 'err');
  logs.clear();
  w.network.down.delete('192.0.2.1');
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /connection restored/);
});

test('a refused password is logged once and never written', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { config: baseConfig({ password: 'wrong-password-123' }) });
  for (let i = 0; i < 5; i += 1) {
    await later(w, 6);
  }
  const warnings = logs.lines.filter((line) => line.stream === 'err');
  assert.equal(warnings.length, 1, logs.texts().join('\n'));
  assert.ok(!logs.texts().join('\n').includes('wrong-password-123'));
});

test('a missing page is one warning, not one per reading', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { connect: false });
  const page = w.router.page.bind(w.router);
  w.router.page = (path) => (path === '/Status_Internet.live.asp' ? null : page(path));
  await w.gladys.connect();
  await w.app.ready;
  for (let i = 0; i < 5; i += 1) {
    await later(w, 1);
  }
  const warnings = logs.lines.filter((line) => /internet not readable/.test(line.text));
  assert.equal(warnings.length, 1);
});

test('Gladys refusing the states is logged once', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  await createAll(w);
  logs.clear();
  w.gladys.publishStates = async () => {
    throw new Error('HTTP 500');
  };
  for (let i = 0; i < 4; i += 1) {
    w.router.model.load[0] = 0.2 + i / 10;
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /States refused/);
});

test('an arrival and a departure are one line each, the test action one line', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  await createAll(w);
  logs.clear();
  w.router.leave('02:11:22:33:44:01');
  await later(w, 1);
  await w.fake.action('test_connection');
  assert.deepEqual(logs.texts().length, 2, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /phone-alice left/);
});

test('LOG_LEVEL=debug shows each problem; never the password', async (t) => {
  const logs = captureLogs(t, 'debug');
  const w = await world(t);
  await createAll(w);
  w.network.down.add('192.0.2.1');
  await later(w, 1);
  await later(w, 1);
  w.network.down.delete('192.0.2.1');
  await later(w, 1);
  await w.fake.action('test_connection', {});
  const text = logs.texts().join('\n');
  assert.match(text, /\[DEBUG\].*again/);
  assert.ok(!text.includes(PASSWORD), 'never the password');
  assert.ok(!text.includes(Buffer.from(`root:${PASSWORD}`).toString('base64')), 'nor its encoding');
});
