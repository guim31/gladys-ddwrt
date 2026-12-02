// -----------------------------------------------------------------------------
// The DD-WRT client against the fake router: basic authentication, the
// errors a user can act on, the redirection to HTTPS, the optional pages.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DdwrtClient, baseUrlOf } from '../src/ddwrt/client.js';
import { DdwrtError, ERROR_KINDS, networkError } from '../src/ddwrt/errors.js';
import { FakeDdwrt, createNetwork } from './helpers/fakeDdwrt.js';

const HOST = '192.0.2.1';

const clientOf = (router, extra = {}) => {
  const network = createNetwork({ [HOST]: router });
  return new DdwrtClient({
    host: HOST,
    username: 'root',
    password: 'secret-DDWRT-pw',
    request: network.request,
    ...extra,
  });
};

test('a reading of a recent build: identity, clients, WAN, counters', async () => {
  const router = new FakeDdwrt();
  const client = clientOf(router);
  assert.equal(await client.detectWanInterface(), 'eth0');
  const reading = await client.read({ wanInterface: 'eth0' });
  assert.equal(reading.lanMac, '02:00:5E:10:00:01');
  assert.equal(reading.lanIp, '192.0.2.1');
  assert.equal(reading.stations.length, 3);
  assert.equal(reading.leases.length, 4);
  assert.equal(reading.arp.length, 3);
  assert.equal(reading.wireless, true);
  assert.deepEqual(reading.wan, {
    proto: 'dhcp',
    enabled: true,
    up: true,
    gateway: '198.51.100.1',
    counters: { rxBytes: 812345678, txBytes: 98765432 },
  });
  assert.deepEqual(reading.gaps, []);
  assert.ok(router.requests.includes('/fetchif.cgi?eth0'));
});

test('a refused password is an AUTH error that never carries the password', async () => {
  const client = clientOf(new FakeDdwrt(), { password: 'wrong-pw-123' });
  await assert.rejects(client.read(), (err) => {
    assert.ok(err instanceof DdwrtError);
    assert.equal(err.kind, ERROR_KINDS.AUTH);
    assert.ok(!err.message.includes('wrong-pw-123'));
    return true;
  });
});

test('another web server is NOT_DDWRT, a silent address UNREACHABLE', async () => {
  const other = {
    handle: async () => ({ status: 200, headers: {}, body: '<html>Welcome</html>' }),
  };
  await assert.rejects(clientOf(other).read(), { kind: ERROR_KINDS.NOT_DDWRT });
  const missing = { handle: async () => ({ status: 404, headers: {}, body: '' }) };
  await assert.rejects(clientOf(missing).read(), { kind: ERROR_KINDS.NOT_DDWRT });
  const network = createNetwork({});
  const client = new DdwrtClient({
    host: HOST,
    username: 'root',
    password: 'x',
    request: network.request,
  });
  await assert.rejects(client.read(), { kind: ERROR_KINDS.UNREACHABLE });
});

test('a router that redirects to HTTPS is followed', async () => {
  const router = new FakeDdwrt();
  router.redirectToHttps = true;
  const client = clientOf(router);
  const reading = await client.read();
  assert.equal(client.https, true);
  assert.equal(reading.lanMac, '02:00:5E:10:00:01');
});

test('a missing optional page is a gap, not a failure', async () => {
  const router = new FakeDdwrt();
  const page = router.page.bind(router);
  router.page = (path) => (path === '/Status_Wireless.live.asp' ? null : page(path));
  const reading = await clientOf(router).read();
  assert.deepEqual(reading.gaps, [{ what: 'wireless', kind: ERROR_KINDS.NOT_DDWRT }]);
  assert.equal(reading.wireless, false);
  assert.deepEqual(reading.stations, []);
});

test('no WAN interface on the bandwidth page of an older build', async () => {
  const client = clientOf(new FakeDdwrt({ bandwidthTable: false }));
  assert.equal(await client.detectWanInterface(), null);
});

test('addresses and network errors', () => {
  assert.equal(baseUrlOf({ host: '192.0.2.1' }), 'http://192.0.2.1');
  assert.equal(
    baseUrlOf({ host: '2001:db8::1', port: 8443, https: true }),
    'https://[2001:db8::1]:8443',
  );
  assert.equal(
    networkError({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, 'HTTPS').kind,
    ERROR_KINDS.TLS,
  );
  assert.equal(networkError({ code: 'ETIMEDOUT' }, 'HTTP').kind, ERROR_KINDS.UNREACHABLE);
  assert.equal(networkError({ code: 'EPROTO' }, 'HTTPS').kind, ERROR_KINDS.NOT_DDWRT);
});
