// -----------------------------------------------------------------------------
// Readers of the DD-WRT status pages. Each `.live.asp` page is a list of
// `{key::value}` pairs, refreshed by the web interface every few seconds;
// a table (Wi-Fi clients, DHCP leases, ARP) is one flat list of quoted
// fields, `'a','b','c',...`, whose record length changed across the DD-WRT
// releases. So a record is cut at each field holding a MAC address, and its
// other fields are read by their position around the MAC (the host name and
// the IP precede it in the leases and ARP tables) or by their shape (the
// signal is the first negative integer after it).
//
// Formats checked in the DD-WRT sources (httpd/visuals): dhcp.c
// (ej_dumpleases), arp.c (ej_dumparptable), wireless_*.c
// (ej_active_wireless), dd-wrt.c (ej_get_uptime), base.c (do_fetchif).
// -----------------------------------------------------------------------------

const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;
// A MAC masked by the "Mask MAC" option (some octets replaced by x): a record
// start all the same, then dropped.
const MAC_SHAPE = /^[0-9a-fx]{2}(:[0-9a-fx]{2}){5}$/i;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** `aa:bb:cc:dd:ee:ff`, `AA-BB-…` → `AA:BB:CC:DD:EE:FF`, else null (masked or zero MACs too). */
export function normalizeMac(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim().replace(/-/g, ':');
  if (!MAC.test(value) || /^(00:){5}00$/.test(value)) {
    return null;
  }
  return value.toUpperCase();
}

/** A usable IPv4 address (not 0.0.0.0), else null. */
export function ipv4(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = raw.trim().match(IPV4);
  if (!match) {
    return null;
  }
  const bytes = match.slice(1).map(Number);
  if (bytes.some((byte) => byte > 255) || bytes.every((byte) => byte === 0)) {
    return null;
  }
  return bytes.join('.');
}

/**
 * The `{key::value}` pairs of a `.live.asp` page. A key repeated across the
 * page keeps its first value.
 * @param {string} body
 * @returns {Map<string, string>}
 */
export function parseLive(body) {
  const pairs = new Map();
  if (typeof body !== 'string') {
    return pairs;
  }
  // A value never holds `}` except in the HTML of wan_status, which is not read.
  for (const match of body.matchAll(/\{(\w+)::([^}]*)\}/g)) {
    if (!pairs.has(match[1])) {
      pairs.set(match[1], match[2]);
    }
  }
  return pairs;
}

/** `'a','b', 'c'` → ['a', 'b', 'c']. */
export function quotedFields(value) {
  if (typeof value !== 'string') {
    return [];
  }
  return [...value.matchAll(/'([^']*)'/g)].map((match) => match[1].trim());
}

/** Cut a flat field list into records, each starting at a MAC address. */
function records(fields, { macOffset = 0 } = {}) {
  const starts = [];
  fields.forEach((field, index) => {
    if (MAC_SHAPE.test(field) && index >= macOffset) {
      starts.push(index);
    }
  });
  return starts.map((start, i) => ({
    mac: start,
    fields,
    end: i + 1 < starts.length ? starts[i + 1] - macOffset : fields.length,
  }));
}

// dnsmasq writes `*` for a lease without name, and ej_dumpleases writes the
// translation of "unknown" in the language of the router.
const UNKNOWN_NAMES = new Set([
  'unknown',
  'inconnu',
  'unbekannt',
  'desconocido',
  'sconosciuto',
  'onbekend',
  'desconhecido',
  'nieznany',
]);
const hostName = (value) =>
  typeof value === 'string' &&
  /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,62}$/u.test(value) &&
  !UNKNOWN_NAMES.has(value.toLowerCase())
    ? value
    : null;

/**
 * The DHCP leases (`dhcp_leases` of Status_Lan.live.asp):
 * 'hostname','ip','MAC','expires','lease id',... per lease.
 * @returns {Array<{ mac: string, ip: string|null, hostName: string|null }>}
 */
export function parseLeases(value) {
  return tableWithNameAndIp(value).map(({ mac, ip, hostName: name }) => ({
    mac,
    ip,
    hostName: name,
  }));
}

/**
 * The ARP table (`arp_table` of Status_Lan.live.asp):
 * 'hostname','ip','MAC','connections','interface',... per entry.
 * @returns {Array<{ mac: string, ip: string|null, hostName: string|null, ifname: string|null }>}
 */
export function parseArp(value) {
  return tableWithNameAndIp(value).map(({ mac, ip, hostName: name, after }) => ({
    mac,
    ip,
    hostName: name,
    ifname: after[1] || null,
  }));
}

function tableWithNameAndIp(value) {
  const fields = quotedFields(value);
  const result = [];
  const seen = new Set();
  for (const record of records(fields, { macOffset: 2 })) {
    const mac = normalizeMac(fields[record.mac]);
    const ip = ipv4(fields[record.mac - 1]);
    if (!mac || seen.has(mac)) {
      continue;
    }
    seen.add(mac);
    result.push({
      mac,
      ip,
      hostName: hostName(fields[record.mac - 2]),
      after: fields.slice(record.mac + 1, record.end),
    });
  }
  return result;
}

const INTERFACE = /^[a-z][a-z0-9]*\d(\.(sta)?\d+)?$/i;

/**
 * The associated Wi-Fi clients (`active_wireless` of Status_Wireless.live.asp).
 * Recent releases: 'MAC','radio name','ifname','uptime','tx','rx','info',
 * 'signal','noise','snr','quality',...,'label','ifname'; older ones:
 * 'MAC','ifname','uptime','tx','rx',['info',]'signal','noise','snr','quality'.
 * @returns {Array<{ mac: string, ifname: string|null, signal: number|null }>}
 */
export function parseStations(value) {
  const fields = quotedFields(value);
  const result = [];
  const seen = new Set();
  for (const record of records(fields)) {
    const mac = normalizeMac(fields[record.mac]);
    if (!mac || seen.has(mac)) {
      continue;
    }
    seen.add(mac);
    const rest = fields.slice(record.mac + 1, record.end);
    const signalField = rest.find((field) => /^-\d{1,3}$/.test(field));
    const signal = signalField === undefined ? null : Number(signalField);
    // The interface: last field of the long format, second field of the old one.
    const candidates = rest.length >= 18 ? [rest.at(-1), rest[1]] : [rest[0], rest[1]];
    const ifname = candidates.find((field) => typeof field === 'string' && INTERFACE.test(field));
    result.push({
      mac,
      ifname: ifname ?? null,
      signal: signal !== null && signal >= -120 ? signal : null,
    });
  }
  return result;
}

/**
 * `uptime` (every status page):
 * " 10:05:32 up 3 days, 2:04,  load average: 0.08, 0.03, 0.01" or "… up 12 min, …".
 * The uptime is known to the minute.
 * @returns {{ uptimeSeconds: number|null, load1: number|null }}
 */
export function parseUptime(value) {
  const text = typeof value === 'string' ? value : '';
  const up = text.match(/up\s+(.*?)(?:,\s*load|<br|$)/i)?.[1] ?? '';
  let minutes = null;
  if (up) {
    const days = Number(up.match(/(\d+)\s*days?/i)?.[1] ?? 0);
    const clock = up.match(/(\d{1,2}):(\d{2})/);
    const mins = up.match(/(\d+)\s*min/i);
    if (clock) {
      minutes = days * 1440 + Number(clock[1]) * 60 + Number(clock[2]);
    } else if (mins) {
      minutes = days * 1440 + Number(mins[1]);
    } else if (/\d+\s*days?/i.test(up)) {
      minutes = days * 1440;
    }
  }
  const load = text.match(/load average:\s*([\d.]+)/i);
  return {
    uptimeSeconds: minutes === null ? null : minutes * 60,
    load1: load ? Number(load[1]) : null,
  };
}

/**
 * The WAN (Status_Internet.live.asp). The status text is translated in the
 * language of the router: the link is read from the address instead.
 * @param {Map<string, string>} pairs
 */
export function parseWan(pairs) {
  const proto = (pairs.get('wan_shortproto') ?? '').trim().toLowerCase() || null;
  const ip = ipv4(pairs.get('wan_ipaddr'));
  const enabled = proto !== null && proto !== 'disabled';
  return {
    proto,
    enabled,
    up: enabled ? ip !== null : null,
    gateway: ipv4(pairs.get('wan_gateway')),
  };
}

/**
 * The byte counters of one interface, from `fetchif.cgi?<ifname>`: a date line,
 * then the matching lines of /proc/net/dev ("  eth1: rx_bytes … tx_bytes …").
 * @returns {{ rxBytes: number, txBytes: number }|null}
 */
export function parseNetDev(body, ifname) {
  if (typeof body !== 'string') {
    return null;
  }
  for (const line of body.split('\n')) {
    const match = line.match(/^\s*([^\s:]+):\s*(.*)$/);
    // fetchif.cgi matches by substring: "veth1:" also answers "eth1".
    if (!match || match[1] !== ifname) {
      continue;
    }
    const numbers = match[2].trim().split(/\s+/).map(Number);
    if (numbers.length < 9 || numbers.some((n) => !Number.isFinite(n))) {
      return null;
    }
    return { rxBytes: numbers[0], txBytes: numbers[8] };
  }
  return null;
}

/**
 * The WAN interface, from Status_Bandwidth.asp: a table whose header cells
 * name the graphs ("WAN (eth1)") and whose cells hold `graph_if.svg?<ifname>`,
 * column by column.
 * @returns {string|null}
 */
export function parseWanInterface(html) {
  if (typeof html !== 'string') {
    return null;
  }
  for (const table of html.split(/<table/i).slice(1)) {
    const headers = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => m[1]);
    const cells = [...table.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    const column = headers.findIndex((header) => /^\s*WAN\b/i.test(header));
    if (column < 0) {
      continue;
    }
    const ifname = cells[column]?.match(/graph_if\.svg\?([\w.-]+)/)?.[1];
    if (ifname) {
      return ifname;
    }
  }
  return null;
}
