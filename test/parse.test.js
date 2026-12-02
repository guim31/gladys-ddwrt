// -----------------------------------------------------------------------------
// The readers of the DD-WRT status pages, on pages written the way httpd
// writes them (test/helpers/fakeDdwrt.js), in the long format of the recent
// builds and the short one of the older builds, plus the edge cases.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ipv4,
  normalizeMac,
  parseArp,
  parseLeases,
  parseLive,
  parseNetDev,
  parseStations,
  parseUptime,
  parseWan,
  parseWanInterface,
} from '../src/ddwrt/parse.js';
import { FakeDdwrt, uptimeLine } from './helpers/fakeDdwrt.js';

const pages = (fixture, options) => {
  const router = new FakeDdwrt({ fixture, ...options });
  return {
    router,
    lan: parseLive(router.page('/Status_Lan.live.asp')),
    wireless: parseLive(router.page('/Status_Wireless.live.asp')),
    internet: parseLive(router.page('/Status_Internet.live.asp')),
  };
};

test('a live page is a map of {key::value}, the first value of a key kept', () => {
  const pairs = parseLive('{a::1}\n{b::x y}\n{a::2}\n{empty::}');
  assert.equal(pairs.get('a'), '1');
  assert.equal(pairs.get('b'), 'x y');
  assert.equal(pairs.get('empty'), '');
  assert.equal(parseLive(undefined).size, 0);
});

test('the Wi-Fi clients of a recent build (21 fields)', () => {
  const { wireless } = pages('ath9k-r55000');
  assert.deepEqual(parseStations(wireless.get('active_wireless')), [
    { mac: '02:11:22:33:44:01', ifname: 'wlan0', signal: -52 },
    { mac: '02:11:22:33:44:02', ifname: 'wlan1', signal: -67 },
    { mac: '02:11:22:33:44:03', ifname: 'wlan1.1', signal: -74 },
  ]);
});

test('the Wi-Fi clients of an older build (10 fields)', () => {
  const { wireless } = pages('broadcom-r14929-pppoe');
  assert.deepEqual(parseStations(wireless.get('active_wireless')), [
    { mac: '02:11:22:33:55:01', ifname: 'eth1', signal: -58 },
    { mac: '02:11:22:33:55:02', ifname: 'wl0.1', signal: -81 },
  ]);
});

test('masked MACs (the "mask MAC" option) and an empty list give no client', () => {
  const masked =
    "'xx:xx:xx:xx:44:01','','wlan0','1:00:00','1M','1M','HT20','-50','-95','45','1000'";
  assert.deepEqual(parseStations(masked), []);
  assert.deepEqual(parseStations(''), []);
  assert.deepEqual(parseStations(undefined), []);
});

test('the DHCP leases: host name, IP and MAC by position, "*" is no name', () => {
  const { lan } = pages('ath9k-r55000');
  assert.deepEqual(parseLeases(lan.get('dhcp_leases')), [
    { mac: '02:11:22:33:44:01', ip: '192.0.2.101', hostName: 'phone-alice' },
    { mac: '02:11:22:33:44:02', ip: '192.0.2.102', hostName: 'laptop-bob' },
    { mac: '02:11:22:33:44:03', ip: '192.0.2.103', hostName: null },
    { mac: '02:11:22:33:44:10', ip: '192.0.2.10', hostName: 'nas' },
  ]);
  // The five-field format of the oldest builds.
  assert.deepEqual(parseLeases("'tv','192.0.2.5','02:11:22:33:44:55','1 day 00:00:00','5'"), [
    { mac: '02:11:22:33:44:55', ip: '192.0.2.5', hostName: 'tv' },
  ]);
});

test('the ARP table, with and without the interface column', () => {
  assert.deepEqual(parseArp(pages('ath9k-r55000').lan.get('arp_table')), [
    { mac: '02:11:22:33:44:01', ip: '192.0.2.101', hostName: 'phone-alice', ifname: 'br0' },
    { mac: '02:11:22:33:44:10', ip: '192.0.2.10', hostName: 'nas', ifname: 'br0' },
    { mac: '02:AA:BB:CC:DD:01', ip: '198.51.100.1', hostName: null, ifname: 'eth0' },
  ]);
  assert.deepEqual(parseArp(pages('broadcom-r14929-pppoe').lan.get('arp_table')), [
    { mac: '02:11:22:33:55:01', ip: '192.0.2.150', hostName: 'tablet', ifname: null },
    { mac: '02:11:22:33:55:20', ip: '192.0.2.20', hostName: 'printer', ifname: null },
  ]);
});

test('the uptime and the load, in every shape of ej_get_uptime', () => {
  assert.deepEqual(parseUptime(uptimeLine(273840, [0.08, 0.03, 0.01])), {
    uptimeSeconds: 3 * 86400 + 4 * 3600 + 4 * 60,
    load1: 0.08,
  });
  assert.deepEqual(parseUptime(uptimeLine(2520, [0.31, 0.2, 0.1])), {
    uptimeSeconds: 42 * 60,
    load1: 0.31,
  });
  assert.equal(parseUptime(uptimeLine(86400 + 300, [0, 0, 0])).uptimeSeconds, 86400 + 300);
  assert.equal(parseUptime(' 10:00:00 up 1 day,  2:03<br />load average: 1.50, 1, 1').load1, 1.5);
  assert.deepEqual(parseUptime(''), { uptimeSeconds: null, load1: null });
});

test('the WAN link is read from the address, not from the translated status', () => {
  assert.deepEqual(parseWan(pages('ath9k-r55000').internet), {
    proto: 'dhcp',
    enabled: true,
    up: true,
    gateway: '198.51.100.1',
  });
  const { router } = pages('broadcom-r14929-pppoe');
  router.wanDown();
  assert.deepEqual(parseWan(parseLive(router.page('/Status_Internet.live.asp'))), {
    proto: 'pppoe',
    enabled: true,
    up: false,
    gateway: '198.51.100.1',
  });
  assert.deepEqual(parseWan(new Map([['wan_shortproto', 'disabled']])), {
    proto: 'disabled',
    enabled: false,
    up: null,
    gateway: null,
  });
});

test('the WAN interface from the bandwidth page, and its counters from fetchif.cgi', () => {
  const router = new FakeDdwrt();
  assert.equal(parseWanInterface(router.page('/Status_Bandwidth.asp')), 'eth0');
  assert.equal(parseWanInterface('<html>no table</html>'), null);
  // httpd matches by substring: veth0 must not be taken for eth0.
  assert.deepEqual(parseNetDev(router.fetchif('eth0'), 'eth0'), {
    rxBytes: 812345678,
    txBytes: 98765432,
  });
  assert.equal(parseNetDev(router.fetchif('eth9'), 'eth9'), null);
});

test('addresses: MAC normalized, 0.0.0.0 and junk refused', () => {
  assert.equal(normalizeMac('02-11-22-aa-bb-cc'), '02:11:22:AA:BB:CC');
  assert.equal(normalizeMac('00:00:00:00:00:00'), null);
  assert.equal(normalizeMac('xx:xx:22:aa:bb:cc'), null);
  assert.equal(ipv4('0.0.0.0'), null);
  assert.equal(ipv4('300.1.1.1'), null);
  assert.equal(ipv4(' 198.51.100.7 '), '198.51.100.7');
});

test('a lease without name: "*" or the translated "unknown" is no name', () => {
  const leases = parseLeases(
    "'Inconnu','192.0.2.7','02:11:22:33:44:57','1:00:00','7','N/A','','*','192.0.2.8','02:11:22:33:44:58','1:00:00','8','N/A',''",
  );
  assert.deepEqual(
    leases.map((lease) => lease.hostName),
    [null, null],
  );
});

test('a masked MAC still ends the record before it', () => {
  const value =
    "'02:11:22:33:44:01','','wlan0','1:00:00','1M','1M','HT20','-50','-95','45','1000','0','0','0','0','0','0','0','0','','wlan0'," +
    "'xx:xx:xx:xx:44:02','','wlan1','1:00:00','1M','1M','HT20','-60','-95','35','800','0','0','0','0','0','0','0','0','','wlan1'";
  assert.deepEqual(parseStations(value), [
    { mac: '02:11:22:33:44:01', ifname: 'wlan0', signal: -50 },
  ]);
});
