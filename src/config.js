// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['10', '15', '30', '60'];

export const MAX_AWAY_DELAY_MINUTES = 60;

export const DEFAULT_CONFIG = {
  host: '',
  https: false,
  allow_self_signed: false,
  username: 'root',
  password: '',
  poll_interval: '30',
  wan_interface: '',
  away_delay: 5,
  presence_arp: false,
  presence_dhcp: false,
  language: 'fr',
};

/**
 * Parse the address typed by the user: a bare IP or host name
 * (`192.0.2.1`, `router.lan`), optionally with a port (`192.0.2.1:8080`),
 * or the URL copied from the browser (`https://192.0.2.1/Status_Router.asp`).
 * The path is dropped; an `https://` scheme turns HTTPS on.
 * @param {unknown} raw
 * @returns {{ host: string, port: number|null, https: boolean }|null} null when unusable
 */
export function parseAddress(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  if (hasScheme && !/^https?:\/\//i.test(value)) {
    return null;
  }
  const withScheme = hasScheme ? value : `http://${value}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  // Credentials in the address would end up in the logs and the device params.
  if (!url.hostname || url.username || url.password) {
    return null;
  }
  // `new URL` drops the default port of the scheme: only an explicit one counts.
  const explicitPort = /^[a-z][a-z0-9+.-]*:\/\/[^/]*:(\d+)/i.test(withScheme) ? url.port : '';
  return {
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    port: explicitPort ? Number(explicitPort) : null,
    https: url.protocol === 'https:',
  };
}

const toBoolean = (value, fallback) => {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return fallback;
};

// Linux interface names: eth1, vlan2, ppp0, eth0.2, br-wan.
const IFNAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/;

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };

  const typedAddress = text('host');
  const address = parseAddress(typedAddress);

  // A number field may arrive as a string ("5", "2,5") or be left empty.
  const rawDelay =
    typeof source.away_delay === 'string'
      ? Number(source.away_delay.trim().replace(',', '.'))
      : source.away_delay;
  const awayDelay =
    typeof rawDelay === 'number' && Number.isFinite(rawDelay) && rawDelay >= 0
      ? Math.min(MAX_AWAY_DELAY_MINUTES, Math.round(rawDelay))
      : DEFAULT_CONFIG.away_delay;

  // "WAN (eth1)", as the bandwidth page shows it, is understood too.
  const typedWan = text('wan_interface');
  const wan = typedWan.match(/\(\s*([^()\s]+)\s*\)/)?.[1] ?? typedWan;

  return {
    host: address?.host ?? null,
    port: address?.port ?? null,
    invalidHost: typedAddress !== '' && address === null,
    https: address?.https === true || toBoolean(source.https, DEFAULT_CONFIG.https),
    allowSelfSigned: toBoolean(source.allow_self_signed, DEFAULT_CONFIG.allow_self_signed),
    username: text('username') || DEFAULT_CONFIG.username,
    // Passwords are kept as typed: spaces may be part of them.
    password: typeof source.password === 'string' ? source.password : '',
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    wanInterface: IFNAME.test(wan) ? wan : null,
    awayDelayMs: awayDelay * 60_000,
    presenceArp: toBoolean(source.presence_arp, DEFAULT_CONFIG.presence_arp),
    presenceDhcp: toBoolean(source.presence_dhcp, DEFAULT_CONFIG.presence_dhcp),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
