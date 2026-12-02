// -----------------------------------------------------------------------------
// An in-memory DD-WRT router, serving its status pages the way httpd does:
// the `{key::value}` lines of the .live.asp templates, the tables written with
// the format strings of the DD-WRT sources (httpd/visuals: dhcp.c
// ej_dumpleases, arp.c ej_dumparptable, wireless_madwifiath9k.c and
// wireless_broadcom.c ej_active_wireless, dd-wrt.c ej_get_uptime, base.c
// do_fetchif), and HTTP basic authentication. Written from those sources,
// without copying them; the router contents come from test/fixtures/ddwrt/.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const loadFixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/ddwrt/${name}.json`, import.meta.url), 'utf8'));

const q = (value) => `'${value}'`;

/** ej_get_uptime: " 10:05:32 up 3 days,  4:04,  load average: 0.08, 0.03, 0.01". */
export function uptimeLine(seconds, load) {
  const days = Math.floor(seconds / 86400);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60) % 24;
  let text = ' 10:05:32 up ';
  if (days) {
    text += `${days} day${days !== 1 ? 's' : ''}, `;
  }
  text += hours
    ? `${String(hours).padStart(2)}:${String(minutes % 60).padStart(2, '0')}`
    : `${minutes % 60} min`;
  return `${text},  load average: ${load.map((l) => l.toFixed(2)).join(', ')}`;
}

export class FakeDdwrt {
  /**
   * @param {object} [options]
   * @param {string} [options.fixture] name of a file of test/fixtures/ddwrt/
   * @param {string} [options.username]
   * @param {string} [options.password]
   * @param {boolean} [options.bandwidthTable] Status_Bandwidth.asp names the WAN interface
   */
  constructor({
    fixture = 'ath9k-r55000',
    username = 'root',
    password = 'secret-DDWRT-pw',
    bandwidthTable = true,
  } = {}) {
    this.model = loadFixture(fixture);
    this.username = username;
    this.password = password;
    this.bandwidthTable = bandwidthTable;
    this.requests = [];
    this.redirectToHttps = false;
  }

  // --- State changes (the tests) ---------------------------------------------

  wanDown() {
    this.model.wan.ip = '0.0.0.0';
  }

  wanUp(ip = '198.51.100.24') {
    this.model.wan.ip = ip;
  }

  traffic(rxBytes, txBytes) {
    this.model.netdev.rx += rxBytes;
    this.model.netdev.tx += txBytes;
  }

  /** A client leaves: off the Wi-Fi and the ARP table (its lease stays). */
  leave(mac) {
    this.model.stations = this.model.stations.filter((s) => s.mac !== mac);
    this.model.arp = this.model.arp.filter((a) => a.mac !== mac);
  }

  join(station, lease) {
    this.model.stations.push(station);
    if (lease) {
      this.model.leases.push(lease);
    }
  }

  // --- Pages -------------------------------------------------------------------

  leasesField() {
    // dhcp.c: '%s','%s','%s','%s','%s','%s','%s' (host, ip, mac, expires, id, ...)
    return this.model.leases
      .map(
        (lease, i) =>
          `${i ? ',' : ' '}${[lease.hostname, lease.ip, lease.mac.toLowerCase(), lease.expires, lease.ip.split('.')[3], 'N/A', ''].map(q).join(',')}`,
      )
      .join('');
  }

  arpField() {
    // arp.c: '%s','%s','%s','%d', '%s','0','0','0' (host, ip, MAC, connections, ifname)
    return this.model.arp
      .map((entry, i) =>
        this.model.format === 'short'
          ? `${i ? ',' : ' '}${[entry.hostname, entry.ip, entry.mac, '3'].map(q).join(',')}`
          : `${i ? ',' : ' '}'${entry.hostname}','${entry.ip}','${entry.mac}','12', '${entry.ifname}','0','0','0'`,
      )
      .join('');
  }

  stationsField() {
    return this.model.stations
      .map((s) => {
        const snr = s.signal - s.noise;
        const qual = Math.max(0, Math.min(1000, (s.signal + 100) * 20));
        if (this.model.format === 'short') {
          // Older builds: 'MAC','ifname','uptime','tx','rx','signal','noise','snr','quality'
          return [s.mac, s.ifname, '1:02:03', '54M', '54M', 'HT20', s.signal, s.noise, snr, qual]
            .map(q)
            .join(',');
        }
        // wireless_madwifiath9k.c, 21 fields.
        return [
          s.mac,
          s.radio,
          s.ifname,
          '2:13:45',
          '866.7M',
          '780.0M',
          'VHT80SGI',
          s.signal,
          s.noise,
          snr,
          qual,
          s.signal,
          s.signal - 2,
          0,
          0,
          0,
          0,
          0,
          0,
          '',
          s.ifname,
        ]
          .map(q)
          .join(',');
      })
      .join(',');
  }

  uptime() {
    return uptimeLine(this.model.uptimeSeconds, this.model.load);
  }

  page(path) {
    const m = this.model;
    switch (path) {
      case '/Status_Lan.live.asp':
        return [
          `{lan_mac::${m.lanMac}}`,
          `{lan_ip::${m.lanIp}/24}`,
          `{lan_gateway::0.0.0.0}`,
          `{lan_dns::}`,
          `{lan_proto::dhcp}`,
          `{dhcp_start::${m.lanIp.replace(/\d+$/, '100')}}`,
          `{dhcp_end::${m.lanIp.replace(/\d+$/, '149')}}`,
          `{dhcp_num::50}`,
          `{dhcp_lease_time::1440}`,
          `{dhcp_leases::${this.leasesField()}}`,
          `{pptp_leases::}`,
          `{pppoe_leases::}`,
          `{arp_table::${this.arpField()}}`,
          `{uptime::${this.uptime()}}`,
          `{ipinfo::&nbsp;IP: ${m.wan.ip}}`,
        ].join('\n');
      case '/Status_Wireless.live.asp':
        return [
          `{wl_mac::${m.lanMac}}`,
          `{wl_ssid::HomeNet}`,
          `{wl_channel::36 (5180 MHz)}`,
          `{wl_radio::Radio is On}`,
          `{wl_xmit::20 dBm}`,
          `{wl_rate::866.7 Mb/s}`,
          `{active_wireless::${this.stationsField()}}`,
          `{active_wds::}`,
          `{assoc_count::${m.stations.length}}`,
          `{packet_info::SWRXgoodPacket=1;SWRXerrorPacket=0;SWTXgoodPacket=2;SWTXerrorPacket=0;}`,
          `{uptime::${this.uptime()}}`,
        ].join('\n');
      case '/Status_Internet.live.asp':
        return [
          `{wan_shortproto::${m.wan.proto}}`,
          `{wan_status::${m.wan.ip === '0.0.0.0' ? 'Disconnected' : 'Connected'}&nbsp;&nbsp;<input class="button" type="button" value="Disconnect" onclick="connect(this.form, 'Disconnect_${m.wan.proto}')" />}`,
          `{wan_uptime::${m.wan.ip === '0.0.0.0' ? 'Not available' : '2 days, 03:04:05'}}`,
          `{wan_ipaddr::${m.wan.ip}}`,
          `{wan_gateway::198.51.100.1}`,
          `{ttraff_in::${Math.floor(m.netdev.rx / 1048576)}}`,
          `{ttraff_out::${Math.floor(m.netdev.tx / 1048576)}}`,
          `{uptime::${this.uptime()}}`,
          `{ipinfo::&nbsp;IP: ${m.wan.ip}}`,
        ].join('\n');
      case '/Status_Bandwidth.asp':
        if (!this.bandwidthTable) {
          return '<html><body><div id="main">Bandwidth</div></body></html>';
        }
        return [
          '<html><body><fieldset><legend>Bandwidth Monitoring</legend>',
          '<table cellspacing="4" summary="bandwidth" id="bandwidth_table" class="table"><thead><tr>',
          '<th width="25%">LAN</th>',
          `<th width="25%">WAN (${m.wan.ifname})</th>`,
          '<th width="25%">Wireless (wlan0)</th>',
          '<th width="25%"></th>',
          '</tr></thead>',
          '<tbody>',
          '<tr>',
          '<td>\n<iframe title="" src="/graph_if.svg?br0" width="100%" height="25%" frameborder="0" type="image/svg+xml">\n</iframe>\n</td>',
          `<td>\n<iframe title="" src="/graph_if.svg?${m.wan.ifname}" width="100%" height="25%" frameborder="0" type="image/svg+xml">\n</iframe>\n</td>`,
          '<td>\n<iframe title="" src="/graph_if.svg?wlan0" width="100%" height="25%" frameborder="0" type="image/svg+xml">\n</iframe>\n</td>',
          '<td>\n</iframe>\n</td>',
          '</tbody>',
          '</table></fieldset></body></html>',
        ].join('\n');
      default:
        return null;
    }
  }

  fetchif(ifname) {
    const { rx, tx } = this.model.netdev;
    const line = (name, r, t) => `${name.padStart(6)}:${r} 1234 0 0 0 0 0 0 ${t} 987 0 0 0 0 0 0`;
    // A substring match, as httpd does: veth<ifname> answers too.
    return [
      'Mon Dec  2 10:05:32 UTC 2026',
      line(`v${ifname}`, 1, 2),
      ...(ifname === this.model.wan.ifname ? [line(ifname, rx, tx)] : []),
    ].join('\n');
  }

  /** The httpRequest seam of the client. */
  async handle(url, { headers = {} } = {}) {
    const target = new URL(url);
    this.requests.push(`${target.pathname}${target.search}`);
    if (this.redirectToHttps && target.protocol === 'http:') {
      return { status: 302, headers: { location: `https://${target.host}/` }, body: '' };
    }
    const expected = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`;
    if (headers.authorization !== expected) {
      return { status: 401, headers: {}, body: '<html>401 Unauthorized</html>' };
    }
    if (target.pathname === '/fetchif.cgi') {
      return {
        status: 200,
        headers: {},
        body: this.fetchif(decodeURIComponent(target.search.slice(1))),
      };
    }
    const body = this.page(target.pathname);
    if (body === null) {
      return { status: 404, headers: {}, body: '<html>404 Not Found</html>' };
    }
    return { status: 200, headers: {}, body };
  }
}

/**
 * A fake network: routers by host, anything else refuses the connection.
 * @param {Record<string, FakeDdwrt>} routers
 */
export function createNetwork(routers) {
  const network = {
    down: new Set(),
    async request(url, options) {
      const host = new URL(url).hostname;
      const router = routers[host];
      if (!router || network.down.has(host)) {
        const error = new Error(`connect ECONNREFUSED ${host}`);
        error.code = 'ECONNREFUSED';
        throw error;
      }
      return router.handle(url, options);
    },
  };
  return network;
}
