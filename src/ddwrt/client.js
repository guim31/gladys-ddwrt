// -----------------------------------------------------------------------------
// The DD-WRT client: GETs of the status pages of the web interface with HTTP
// basic authentication, the way the browser refreshes them. Read only: the
// integration never sends a form to the router (apply.cgi).
//
//   Status_Lan.live.asp       LAN MAC (the router identity), DHCP leases, ARP, uptime
//   Status_Wireless.live.asp  associated Wi-Fi clients and their signal
//   Status_Internet.live.asp  WAN protocol and address (the link state)
//   Status_Bandwidth.asp      the WAN interface name, once per session
//   fetchif.cgi?<ifname>      byte counters of the WAN interface (the rates)
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';
import { DdwrtError, ERROR_KINDS, networkError } from './errors.js';
import {
  normalizeMac,
  ipv4,
  parseArp,
  parseLeases,
  parseLive,
  parseNetDev,
  parseStations,
  parseUptime,
  parseWan,
  parseWanInterface,
} from './parse.js';

export const PAGES = Object.freeze({
  LAN: '/Status_Lan.live.asp',
  WIRELESS: '/Status_Wireless.live.asp',
  INTERNET: '/Status_Internet.live.asp',
  BANDWIDTH: '/Status_Bandwidth.asp',
  FETCHIF: '/fetchif.cgi',
});

/** `http://192.0.2.1`, `https://[2001:db8::1]:8443`. */
export function baseUrlOf({ host, port = null, https = false }) {
  const name = host.includes(':') ? `[${host}]` : host;
  return `${https ? 'https' : 'http'}://${name}${port ? `:${port}` : ''}`;
}

export class DdwrtClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number|null} [options.port]
   * @param {boolean} [options.https]
   * @param {boolean} [options.insecure] accept a self-signed certificate
   * @param {string} options.username
   * @param {string} options.password
   * @param {Function} [options.request] httpRequest (tests: an in-memory router)
   * @param {number} [options.timeoutMs]
   */
  constructor({
    host,
    port = null,
    https = false,
    insecure = false,
    username,
    password,
    request = httpRequest,
    timeoutMs = 10_000,
  }) {
    this.host = host;
    this.port = port;
    this.https = https;
    this.insecure = insecure;
    this.request = request;
    this.timeoutMs = timeoutMs;
    // Kept encoded only: the password itself is never stored nor logged.
    this.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }

  where() {
    return this.https ? 'HTTPS' : 'HTTP';
  }

  /** GET a page; a redirection to HTTPS (the router refuses HTTP) is followed once. */
  async get(path, { redirected = false } = {}) {
    const url = `${baseUrlOf(this)}${path}`;
    let response;
    try {
      response = await this.request(url, {
        headers: { authorization: this.authorization },
        insecure: this.insecure,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw networkError(err, this.where());
    }
    const { status } = response;
    if (status >= 300 && status < 400) {
      const location = String(response.headers?.location ?? '');
      if (!redirected && !this.https && /^https:\/\//i.test(location)) {
        this.https = true;
        const target = new URL(location);
        this.port = target.port ? Number(target.port) : null;
        return this.get(path, { redirected: true });
      }
      throw new DdwrtError(
        ERROR_KINDS.NOT_DDWRT,
        `${this.where()} ${path}: redirected (${status})`,
      );
    }
    if (status === 401 || status === 403) {
      throw new DdwrtError(ERROR_KINDS.AUTH, `${this.where()} ${path}: login refused (${status})`);
    }
    if (status === 404) {
      throw new DdwrtError(ERROR_KINDS.NOT_DDWRT, `${this.where()} ${path}: not found (404)`);
    }
    if (status !== 200) {
      throw new DdwrtError(ERROR_KINDS.PROTOCOL, `${this.where()} ${path}: HTTP ${status}`);
    }
    return response.body ?? '';
  }

  /** The LAN page: what identifies the router. Throws NOT_DDWRT on another web server. */
  async readLan() {
    const pairs = parseLive(await this.get(PAGES.LAN));
    if (!pairs.has('lan_mac') && !pairs.has('dhcp_leases') && !pairs.has('arp_table')) {
      throw new DdwrtError(ERROR_KINDS.NOT_DDWRT, `${this.where()}: not a DD-WRT status page`);
    }
    return pairs;
  }

  /** The WAN interface named on the bandwidth page, or null. */
  async detectWanInterface() {
    try {
      return parseWanInterface(await this.get(PAGES.BANDWIDTH));
    } catch (err) {
      if (err instanceof DdwrtError && err.kind !== ERROR_KINDS.UNREACHABLE) {
        return null;
      }
      throw err;
    }
  }

  /**
   * One reading of the router.
   * @param {object} [options]
   * @param {string|null} [options.wanInterface] interface whose counters give the rates
   */
  async read({ wanInterface = null } = {}) {
    const gaps = [];
    const lan = await this.readLan();
    // The other pages are worth a gap, not a failure: an access point
    // without WAN, a build without one of them.
    const optional = async (what, fn) => {
      try {
        return await fn();
      } catch (err) {
        if (!(err instanceof DdwrtError) || err.kind === ERROR_KINDS.UNREACHABLE) {
          throw err;
        }
        gaps.push({ what, kind: err.kind });
        return null;
      }
    };
    const wireless = await optional('wireless', async () =>
      parseLive(await this.get(PAGES.WIRELESS)),
    );
    const internet = await optional('internet', async () =>
      parseLive(await this.get(PAGES.INTERNET)),
    );
    const counters = wanInterface
      ? await optional('counters', async () =>
          parseNetDev(
            await this.get(`${PAGES.FETCHIF}?${encodeURIComponent(wanInterface)}`),
            wanInterface,
          ),
        )
      : null;

    return {
      lanMac: normalizeMac(lan.get('lan_mac')),
      lanIp: ipv4((lan.get('lan_ip') ?? '').split('/')[0]),
      system: parseUptime(lan.get('uptime') ?? wireless?.get('uptime') ?? internet?.get('uptime')),
      leases: parseLeases(lan.get('dhcp_leases')),
      arp: parseArp(lan.get('arp_table')),
      stations: wireless ? parseStations(wireless.get('active_wireless')) : [],
      wireless: wireless !== null && wireless.has('active_wireless'),
      wan: internet ? { ...parseWan(internet), counters } : null,
      gaps,
    };
  }
}
