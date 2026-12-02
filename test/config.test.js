// -----------------------------------------------------------------------------
// Normalization of the configuration (src/config.js): what the user types in
// the Gladys form becomes plain values, and nothing unusable gets through.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseAddress } from '../src/config.js';

test('the address: IP, name, port, URL copied from the browser, IPv6', () => {
  assert.deepEqual(parseAddress('192.0.2.1'), { host: '192.0.2.1', port: null, https: false });
  assert.deepEqual(parseAddress(' router.lan:8080 '), {
    host: 'router.lan',
    port: 8080,
    https: false,
  });
  assert.deepEqual(parseAddress('https://192.0.2.1/Status_Router.asp'), {
    host: '192.0.2.1',
    port: null,
    https: true,
  });
  assert.deepEqual(parseAddress('[2001:db8::1]:443'), {
    host: '2001:db8::1',
    port: 443,
    https: false,
  });
  assert.equal(parseAddress('ssh://192.0.2.1'), null);
  assert.equal(parseAddress('http://root:pw@192.0.2.1'), null, 'never credentials in the address');
  assert.equal(parseAddress(''), null);
  assert.equal(parseAddress(42), null);
});

test('the defaults of an empty configuration', () => {
  const config = normalizeConfig({});
  assert.equal(config.host, null);
  assert.equal(config.invalidHost, false);
  assert.equal(config.https, false);
  assert.equal(config.username, 'root');
  assert.equal(config.pollIntervalMs, 30_000);
  assert.equal(config.awayDelayMs, 5 * 60_000);
  assert.equal(config.wanInterface, null);
  assert.equal(config.presenceArp, false);
  assert.equal(config.presenceDhcp, false);
  assert.equal(config.language, 'fr');
  assert.deepEqual(normalizeConfig(null), normalizeConfig(DEFAULT_CONFIG));
});

test('typed values are cleaned: numbers as strings, lists, bounds, unknown options', () => {
  const config = normalizeConfig({
    host: 'https://192.0.2.1:8443',
    away_delay: '2,6',
    poll_interval: 45,
    wan_interface: ' eth0.2 ',
    language: 'it',
    presence_arp: 'true',
    password: ' spaced pw ',
  });
  assert.equal(config.host, '192.0.2.1');
  assert.equal(config.port, 8443);
  assert.equal(config.https, true, 'an https:// address turns HTTPS on');
  assert.equal(config.awayDelayMs, 3 * 60_000);
  assert.equal(config.pollIntervalMs, 30_000);
  assert.equal(config.wanInterface, 'eth0.2');
  assert.equal(config.language, 'fr');
  assert.equal(config.presenceArp, true);
  assert.equal(config.password, ' spaced pw ', 'the password is kept as typed');
  assert.equal(normalizeConfig({ away_delay: 500 }).awayDelayMs, 60 * 60_000);
  assert.equal(normalizeConfig({ away_delay: -3 }).awayDelayMs, 5 * 60_000);
});

test('an address or a WAN interface that cannot be used is flagged or dropped', () => {
  const config = normalizeConfig({ host: 'ftp://router', wan_interface: 'eth 1' });
  assert.equal(config.host, null);
  assert.equal(config.invalidHost, true);
  assert.equal(config.wanInterface, null);
  assert.equal(normalizeConfig({ wan_interface: 'WAN (eth1)' }).wanInterface, 'eth1');
});
