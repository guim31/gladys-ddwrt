// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js):
//
//   - the router: uptime, system load, number of Wi-Fi clients, and when it
//     has a WAN its link state, plus its download and upload rates when the
//     WAN interface is known;
//   - one device per network client the user adds from the Discovery tab:
//     presence (presence-sensor/binary: 1 present, 0 away once the departure
//     delay has passed), IP address, and Wi-Fi signal for a client seen on
//     the Wi-Fi.
//
// Nothing is controllable: the integration only reads the router.
//
// Identities (external ids, permanent):
//   - the router: its LAN MAC address, never the address typed in the
//     configuration (the host only when the page gives no MAC);
//   - a client: its MAC address.
//
// Every device is published with should_poll: false: the integration reads
// the router on its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPES = Object.freeze({
  ROUTER: 'router',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  UPTIME: 'uptime',
  LOAD: 'load',
  WIFI_CLIENTS: 'wifi_clients',
  WAN_LINK: 'wan_link',
  DOWNLOAD: 'wan_download',
  UPLOAD: 'wan_upload',
  PRESENCE: 'presence',
  IP: 'ip_address',
  SIGNAL: 'wifi_signal',
});

// Feature and device names, in the language chosen in the configuration
// (Gladys does not tell a device integration the user's language). Frozen at
// creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.UPTIME]: 'Uptime',
    [FEATURE_KEYS.LOAD]: 'System load (1 min)',
    [FEATURE_KEYS.WIFI_CLIENTS]: 'Wi-Fi clients',
    [FEATURE_KEYS.WAN_LINK]: 'WAN link',
    [FEATURE_KEYS.DOWNLOAD]: 'WAN download',
    [FEATURE_KEYS.UPLOAD]: 'WAN upload',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    [FEATURE_KEYS.IP]: 'IP address',
    [FEATURE_KEYS.SIGNAL]: 'Wi-Fi signal (dBm)',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.UPTIME]: 'Temps de fonctionnement',
    [FEATURE_KEYS.LOAD]: 'Charge système (1 min)',
    [FEATURE_KEYS.WIFI_CLIENTS]: 'Clients Wi-Fi',
    [FEATURE_KEYS.WAN_LINK]: 'Lien WAN',
    [FEATURE_KEYS.DOWNLOAD]: 'Débit descendant WAN',
    [FEATURE_KEYS.UPLOAD]: 'Débit montant WAN',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    [FEATURE_KEYS.IP]: 'Adresse IP',
    [FEATURE_KEYS.SIGNAL]: 'Signal Wi-Fi (dBm)',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.UPTIME]: 'Betriebszeit',
    [FEATURE_KEYS.LOAD]: 'Systemlast (1 min)',
    [FEATURE_KEYS.WIFI_CLIENTS]: 'WLAN-Clients',
    [FEATURE_KEYS.WAN_LINK]: 'WAN-Verbindung',
    [FEATURE_KEYS.DOWNLOAD]: 'WAN-Download',
    [FEATURE_KEYS.UPLOAD]: 'WAN-Upload',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    [FEATURE_KEYS.IP]: 'IP-Adresse',
    [FEATURE_KEYS.SIGNAL]: 'WLAN-Signal (dBm)',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.UPTIME]: 'Tiempo de funcionamiento',
    [FEATURE_KEYS.LOAD]: 'Carga del sistema (1 min)',
    [FEATURE_KEYS.WIFI_CLIENTS]: 'Clientes Wi-Fi',
    [FEATURE_KEYS.WAN_LINK]: 'Enlace WAN',
    [FEATURE_KEYS.DOWNLOAD]: 'Descarga WAN',
    [FEATURE_KEYS.UPLOAD]: 'Subida WAN',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    [FEATURE_KEYS.IP]: 'Dirección IP',
    [FEATURE_KEYS.SIGNAL]: 'Señal Wi-Fi (dBm)',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bounds (the core never applies them on write). The load is the
// load average in percent of one CPU core.
const MAX_LOAD_PERCENT = 1600;
const MAX_RATE_MBPS = 100_000;
const MAX_UPTIME_HOURS = 100_000;
const MAX_WIFI_CLIENTS = 1000;
export const SIGNAL_MIN_DBM = -120;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

/** A text usable in an external id: lowercase letters, digits and dashes. */
export function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export const routerIds = (gladys, routerId) => gladys.externalIds(DEVICE_TYPES.ROUTER, routerId);
export const clientIds = (gladys, mac) =>
  gladys.externalIds(DEVICE_TYPES.CLIENT, mac.toLowerCase());

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** The name of the router device. */
export const routerName = (router) => `DD-WRT ${router.host}`.slice(0, 60);

/**
 * The features of the router device.
 * @param {object} router { id, wan: boolean, rates: boolean }
 */
export function routerFeatures(gladys, router, language) {
  const ids = routerIds(gladys, router.id);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  const features = [
    feature(
      FEATURE_KEYS.UPTIME,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
        unit: DEVICE_FEATURE_UNITS.HOURS,
        min: 0,
        max: MAX_UPTIME_HOURS,
        // A counter that only grows: its history says nothing a reboot would not.
        keep_history: false,
      }),
    ),
    feature(
      FEATURE_KEYS.LOAD,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: MAX_LOAD_PERCENT,
      }),
    ),
  ];
  if (router.wireless) {
    features.push(
      feature(
        FEATURE_KEYS.WIFI_CLIENTS,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max: MAX_WIFI_CLIENTS,
        }),
      ),
    );
  }
  if (router.wan) {
    features.push(
      feature(
        FEATURE_KEYS.WAN_LINK,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.INPUT,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      ),
    );
  }
  if (router.rates) {
    const rate = (key) =>
      feature(
        key,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.DATARATE,
          type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
          unit: DEVICE_FEATURE_UNITS.MEGABITS_PER_SECOND,
          min: 0,
          max: MAX_RATE_MBPS,
        }),
      );
    features.push(rate(FEATURE_KEYS.DOWNLOAD), rate(FEATURE_KEYS.UPLOAD));
  }
  return features;
}

/** The discovery payload of the router. */
export function buildRouterDevice(gladys, router, language) {
  return {
    name: routerName(router),
    external_id: routerIds(gladys, router.id).device,
    should_poll: false,
    params: [
      { name: 'ROUTER_ADDRESS', value: router.host },
      ...(router.mac ? [{ name: 'MAC_ADDRESS', value: router.mac }] : []),
    ],
    features: routerFeatures(gladys, router, language),
  };
}

/** The name proposed for a client: its host name (DHCP), else its MAC. */
export const clientName = (client, language) =>
  (client.hostName ?? names(language).client(client.mac)).slice(0, 60);

/**
 * The discovery payload of a network client.
 * @param {object} client { mac, ip, hostName, wifi: boolean }
 */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  const n = names(language);
  const features = [
    {
      name: n[FEATURE_KEYS.PRESENCE],
      external_id: ids.feature(FEATURE_KEYS.PRESENCE),
      ...sensor({
        category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
      }),
    },
    {
      name: n[FEATURE_KEYS.IP],
      external_id: ids.feature(FEATURE_KEYS.IP),
      ...sensor({
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        keep_history: false,
        min: 0,
        max: 0,
      }),
    },
  ];
  if (client.wifi) {
    features.push({
      name: n[FEATURE_KEYS.SIGNAL],
      external_id: ids.feature(FEATURE_KEYS.SIGNAL),
      ...sensor({
        category: DEVICE_FEATURE_CATEGORIES.SIGNAL,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        min: SIGNAL_MIN_DBM,
        max: 0,
      }),
    });
  }
  return {
    name: clientName(client, language),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'MAC_ADDRESS', value: client.mac },
      ...(client.ip ? [{ name: 'IP_ADDRESS', value: client.ip }] : []),
    ],
    features,
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
