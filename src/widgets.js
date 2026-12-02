// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`, Gladys 5.1+):
//
//   - `router`: the load, the WAN rates, the Wi-Fi clients, the WAN link and
//     the uptime of the router; each block can be hidden in the settings;
//   - `presence`: the devices followed as presence sensors, present first,
//     under the names given in Gladys.
//
// Every figure is sent as a value, not bound to a device feature: the widgets
// work before the devices are added to Gladys. Budget of the core: 8
// components, 2 texts, status rows ≤ 10. No button: the integration never
// changes anything on the router. (Adapted from guim31/gladys-openwrt.)
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DEVICE_TYPES, clientIds, parseDeviceId, routerName } from './devices.js';
import { WIDGET_KEYS } from './hub.js';
import { ERROR_KINDS } from './ddwrt/errors.js';
import { ERROR_TEXT, pick } from './texts.js';

const MAX_ROWS = 10;

// Values of the `hide` setting of the router widget: permanent once published.
export const ROUTER_BLOCKS = Object.freeze(['load', 'rates', 'wifi', 'wan', 'uptime']);

export const TEXT = {
  noHost: {
    en: 'Enter the address of your DD-WRT router in the configuration of the integration.',
    fr: "Saisissez l'adresse de votre routeur DD-WRT dans la configuration de l'intégration.",
    de: 'Gib die Adresse deines DD-WRT-Routers in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de su router DD-WRT en la configuración de la integración.',
  },
  waiting: {
    en: 'Waiting for the first reading of the router…',
    fr: 'En attente de la première lecture du routeur…',
    de: 'Warte auf die erste Abfrage des Routers…',
    es: 'Esperando la primera lectura del router…',
  },
  noClient: {
    en: 'No device followed: add them from the Discovery tab of the integration.',
    fr: "Aucun appareil suivi : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Kein Gerät verfolgt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún dispositivo seguido: añádalos desde la pestaña Descubrir de la integración.',
  },
  nobody: {
    en: 'No followed device is present.',
    fr: "Aucun appareil suivi n'est présent.",
    de: 'Kein verfolgtes Gerät ist anwesend.',
    es: 'Ningún dispositivo seguido está presente.',
  },
  more: {
    en: 'more devices',
    fr: 'autres appareils',
    de: 'weitere Geräte',
    es: 'dispositivos más',
  },
  load: { en: 'Load', fr: 'Charge', de: 'Last', es: 'Carga' },
  download: { en: 'Download', fr: 'Descendant', de: 'Download', es: 'Descarga' },
  upload: { en: 'Upload', fr: 'Montant', de: 'Upload', es: 'Subida' },
  wifiClients: {
    en: 'Wi-Fi clients',
    fr: 'Clients Wi-Fi',
    de: 'WLAN-Clients',
    es: 'Clientes Wi-Fi',
  },
  present: { en: 'Present', fr: 'Présents', de: 'Anwesend', es: 'Presentes' },
  uptime: {
    en: 'Uptime',
    fr: 'Allumé depuis',
    de: 'Betriebszeit',
    es: 'Encendido desde hace',
  },
  wan: { en: 'WAN', fr: 'WAN', de: 'WAN', es: 'WAN' },
  linkUp: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  linkDown: { en: 'Disconnected', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  unreachable: {
    en: 'Unreachable',
    fr: 'Injoignable',
    de: 'Nicht erreichbar',
    es: 'Inaccesible',
  },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  isPresent: { en: 'Present', fr: 'Présent', de: 'Anwesend', es: 'Presente' },
  isAway: { en: 'Away', fr: 'Absent', de: 'Abwesend', es: 'Ausente' },
  unknown: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
};

// Short time units, for "Away · 2 h" and the uptime.
const UNITS = {
  en: { m: 'min', h: 'h', d: 'd' },
  fr: { m: 'min', h: 'h', d: 'j' },
  de: { m: 'min', h: 'h', d: 'T' },
  es: { m: 'min', h: 'h', d: 'd' },
};

const t = (table, language) => pick(table, language);
export const fit = (value, max) =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

/** "2 h", "3 j 4 h", "12 min". */
export function shortDuration(seconds, language) {
  const units = UNITS[language] ?? UNITS.en;
  const minutes = Math.max(0, Math.floor(seconds / 60));
  if (minutes < 60) {
    return `${minutes} ${units.m}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} ${units.h}`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} ${units.d} ${rest} ${units.h}` : `${days} ${units.d}`;
}

const rate = (value) => (value === null || value === undefined ? '–' : value.toFixed(1));

function message(table, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(table, language) }],
  };
}

const ttlOf = (hub) => Math.max(10, Math.min(3600, Math.round(hub.config.pollIntervalMs / 1000)));

/** The `hide` setting, as a set of block names. */
function hidden(settings) {
  const value = settings?.hide;
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return new Set(list.filter((item) => ROUTER_BLOCKS.includes(item)));
}

// --- router ------------------------------------------------------------------------

async function getRouter(hub, { settings = {}, language = 'en' }) {
  if (!hub.config.host) {
    return message(TEXT.noHost, language);
  }
  if (!hub.router && hub.snapshot.reachable === null) {
    return message(TEXT.waiting, language, 30);
  }
  const name = hub.router ? routerName(hub.router) : hub.config.host;
  if (!hub.snapshot.reachable) {
    const kind = hub.snapshot.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return {
      ttl_seconds: ttlOf(hub),
      components: [
        { type: 'text', variant: 'body', text: fit(pick(ERROR_TEXT[kind], language), 300) },
        {
          type: 'status',
          items: [
            {
              label: fit(name, 40),
              icon: 'alert-triangle',
              value: t(kind === ERROR_KINDS.UNREACHABLE ? TEXT.unreachable : TEXT.error, language),
              color: WIDGET_COLORS.DANGER,
            },
          ],
        },
      ],
    };
  }

  const hide = hidden(settings);
  const { system, wan } = hub.snapshot;
  const components = [];
  if (!hide.has('load') && system?.load1 !== null && system?.load1 !== undefined) {
    components.push({
      type: 'value',
      value: system.load1.toFixed(2),
      label: t(TEXT.load, language),
      icon: 'cpu',
    });
  }
  if (!hide.has('rates') && hub.router.rates && wan?.enabled) {
    components.push(
      {
        type: 'value',
        value: rate(wan.download),
        unit: 'Mbit/s',
        label: t(TEXT.download, language),
        icon: 'arrow-down',
        color: WIDGET_COLORS.PRIMARY,
      },
      {
        type: 'value',
        value: rate(wan.upload),
        unit: 'Mbit/s',
        label: t(TEXT.upload, language),
        icon: 'arrow-up',
        color: WIDGET_COLORS.INFO,
      },
    );
  }
  if (!hide.has('wifi') && hub.snapshot.wireless) {
    components.push({
      type: 'value',
      value: hub.snapshot.counts.wifi,
      label: t(TEXT.wifiClients, language),
      icon: 'wifi',
    });
  }
  const items = [];
  if (!hide.has('wan') && wan?.enabled) {
    items.push({
      label: t(TEXT.wan, language),
      icon: wan.up ? 'globe' : 'x-circle',
      value: t(wan.up ? TEXT.linkUp : TEXT.linkDown, language),
      color: wan.up ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    });
  }
  if (
    !hide.has('uptime') &&
    system?.uptimeSeconds !== null &&
    system?.uptimeSeconds !== undefined
  ) {
    items.push({
      label: t(TEXT.uptime, language),
      icon: 'clock',
      value: shortDuration(system.uptimeSeconds, language),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (items.length) {
    components.push({ type: 'status', items });
  }
  if (components.length === 0) {
    components.push({ type: 'text', variant: 'body', text: fit(name, 300) });
  }
  return { ttl_seconds: ttlOf(hub), components };
}

async function noAction(_hub, { actionKey }) {
  throw new Error(`Unknown action ${actionKey}`);
}

// --- presence ----------------------------------------------------------------------

/** The followed clients, with their Gladys name and their presence. */
export function presenceRows(hub) {
  const now = hub.now();
  return hub
    .createdDevices(DEVICE_TYPES.CLIENT)
    .map((device) => {
      const mac = parseDeviceId(hub.gladys, device.external_id).id.toUpperCase();
      const record = hub.presence.get(mac);
      return {
        name: device.name || mac,
        present: record?.present ?? null,
        // Away since it was last seen (nothing when never seen since the start).
        since: record?.present === 0 ? (record.lastSeen ?? null) : null,
        now,
        externalId: clientIds(hub.gladys, mac).device,
      };
    })
    .sort(
      (a, b) =>
        (b.present === 1) - (a.present === 1) ||
        (b.present === 0) - (a.present === 0) ||
        a.name.localeCompare(b.name),
    );
}

async function getPresence(hub, { settings = {}, language = 'en' }) {
  if (!hub.config.host) {
    return message(TEXT.noHost, language);
  }
  const all = presenceRows(hub);
  if (all.length === 0) {
    return message(TEXT.noClient, language);
  }
  const rows = settings.show === 'present' ? all.filter((row) => row.present === 1) : all;
  const presentCount = all.filter((row) => row.present === 1).length;
  const components = [
    {
      type: 'value',
      value: presentCount,
      unit: `/ ${all.length}`.slice(0, 6),
      label: t(TEXT.present, language),
      icon: 'users',
      color: presentCount ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (hub.snapshot.reachable === false) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(
        `${t(TEXT.unreachable, language)} · ${hub.router ? routerName(hub.router) : hub.config.host}`,
        80,
      ),
    });
  }
  if (rows.length === 0) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.nobody, language) });
    return { ttl_seconds: 60, components };
  }
  components.push({
    type: 'status',
    items: rows.slice(0, MAX_ROWS).map((row) => {
      if (row.present === 1) {
        return {
          label: fit(row.name, 40),
          icon: 'user-check',
          value: t(TEXT.isPresent, language),
          color: WIDGET_COLORS.SUCCESS,
        };
      }
      if (row.present === 0) {
        const ago = row.since ? ` · ${shortDuration((row.now - row.since) / 1000, language)}` : '';
        return {
          label: fit(row.name, 40),
          icon: 'user-x',
          value: fit(`${t(TEXT.isAway, language)}${ago}`, 40),
          color: WIDGET_COLORS.NEUTRAL,
        };
      }
      return {
        label: fit(row.name, 40),
        icon: 'help-circle',
        value: t(TEXT.unknown, language),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }),
  });
  if (rows.length > MAX_ROWS && components.filter((c) => c.type === 'text').length < 2) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: `+${rows.length - MAX_ROWS} ${t(TEXT.more, language)}`,
    });
  }
  return { ttl_seconds: 60, components };
}

export const WIDGETS = {
  [WIDGET_KEYS.ROUTER]: { get: getRouter, action: noAction },
  [WIDGET_KEYS.PRESENCE]: { get: getPresence, action: noAction },
};
