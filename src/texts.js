// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the report of "Test the connection". Four
// languages, the four of the Gladys interface; German says "du", Spanish
// "usted". test/i18n.test.js checks every table. Product and protocol names
// (DD-WRT, HTTPS, DHCP, ARP) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './ddwrt/errors.js';

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the address of your DD-WRT router in the configuration.',
    fr: "Saisissez l'adresse de votre routeur DD-WRT dans la configuration.",
    de: 'Gib die Adresse deines DD-WRT-Routers in der Konfiguration ein.',
    es: 'Introduzca la dirección de su router DD-WRT en la configuración.',
  },
  invalidHost: {
    en: 'Address not understood, e.g. 192.168.1.1',
    fr: 'Adresse incomprise, ex. 192.168.1.1',
    de: 'Adresse nicht verstanden, z. B. 192.168.1.1',
    es: 'Dirección no válida, p. ej. 192.168.1.1',
  },
  connecting: {
    en: 'Connecting to the router…',
    fr: 'Connexion au routeur…',
    de: 'Verbindung zum Router…',
    es: 'Conectando con el router…',
  },
};

// One short explanation per error kind (src/ddwrt/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the router does not answer at this address',
    fr: 'le routeur ne répond pas à cette adresse',
    de: 'der Router antwortet unter dieser Adresse nicht',
    es: 'el router no responde en esta dirección',
  },
  [ERROR_KINDS.TLS]: {
    en: 'certificate refused: tick "Accept a self-signed certificate"',
    fr: 'certificat refusé : cochez « Accepter un certificat auto-signé »',
    de: 'Zertifikat abgelehnt: Aktiviere „Selbstsigniertes Zertifikat akzeptieren“',
    es: 'certificado rechazado: marque «Aceptar un certificado autofirmado»',
  },
  [ERROR_KINDS.NOT_DDWRT]: {
    en: 'no DD-WRT status page at this address',
    fr: "pas de page d'état DD-WRT à cette adresse",
    de: 'keine DD-WRT-Statusseite unter dieser Adresse',
    es: 'no hay página de estado DD-WRT en esta dirección',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'user name or password refused by the router',
    fr: "nom d'utilisateur ou mot de passe refusé par le routeur",
    de: 'Benutzername oder Passwort vom Router abgelehnt',
    es: 'nombre de usuario o contraseña rechazados por el router',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the router, see the logs',
    fr: 'réponse inattendue du routeur, voir les logs',
    de: 'unerwartete Antwort des Routers, sieh in den Protokollen nach',
    es: 'respuesta inesperada del router, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (where, name) => `Connected over ${where} to ${name}.`,
    clients: ({ wifi, arp, leases }) =>
      `Seen now: ${wifi} on Wi-Fi, ${arp} in the ARP table, ${leases} DHCP leases.`,
    noWireless: 'No Wi-Fi client list on this router.',
    wanUp: 'WAN connected.',
    wanDown: 'WAN not connected.',
    noWan: 'No WAN (access point or WAN disabled).',
    rates: (ifname) => `WAN rates read on ${ifname}.`,
    noRates: 'WAN rates unknown: enter the WAN interface in the configuration (e.g. eth1).',
    plainHint: 'The password travels unencrypted on your network: prefer HTTPS.',
  },
  fr: {
    connected: (where, name) => `Connecté en ${where} à ${name}.`,
    clients: ({ wifi, arp, leases }) =>
      `Vus maintenant : ${wifi} en Wi-Fi, ${arp} dans la table ARP, ${leases} baux DHCP.`,
    noWireless: 'Pas de liste de clients Wi-Fi sur ce routeur.',
    wanUp: 'WAN connecté.',
    wanDown: 'WAN non connecté.',
    noWan: "Pas de WAN (point d'accès ou WAN désactivé).",
    rates: (ifname) => `Débits WAN lus sur ${ifname}.`,
    noRates: "Débits WAN inconnus : saisissez l'interface WAN dans la configuration (ex. eth1).",
    plainHint: 'Le mot de passe circule en clair sur votre réseau : préférez HTTPS.',
  },
  de: {
    connected: (where, name) => `Über ${where} mit ${name} verbunden.`,
    clients: ({ wifi, arp, leases }) =>
      `Jetzt gesehen: ${wifi} im WLAN, ${arp} in der ARP-Tabelle, ${leases} DHCP-Leases.`,
    noWireless: 'Keine WLAN-Clientliste auf diesem Router.',
    wanUp: 'WAN verbunden.',
    wanDown: 'WAN nicht verbunden.',
    noWan: 'Kein WAN (Access Point oder WAN deaktiviert).',
    rates: (ifname) => `WAN-Raten gelesen auf ${ifname}.`,
    noRates:
      'WAN-Raten unbekannt: Gib die WAN-Schnittstelle in der Konfiguration ein (z. B. eth1).',
    plainHint: 'Das Passwort geht unverschlüsselt durch dein Netzwerk: Nimm besser HTTPS.',
  },
  es: {
    connected: (where, name) => `Conectado por ${where} a ${name}.`,
    clients: ({ wifi, arp, leases }) =>
      `Vistos ahora: ${wifi} en Wi-Fi, ${arp} en la tabla ARP, ${leases} concesiones DHCP.`,
    noWireless: 'No hay lista de clientes Wi-Fi en este router.',
    wanUp: 'WAN conectada.',
    wanDown: 'WAN no conectada.',
    noWan: 'Sin WAN (punto de acceso o WAN desactivada).',
    rates: (ifname) => `Caudal WAN leído en ${ifname}.`,
    noRates:
      'Caudal WAN desconocido: introduzca la interfaz WAN en la configuración (p. ej. eth1).',
    plainHint: 'La contraseña circula sin cifrar por su red: es preferible HTTPS.',
  },
};

export const LANGUAGE_FALLBACK = 'en';

export const pick = (table, language) => table?.[language] ?? table?.[LANGUAGE_FALLBACK] ?? '';

/**
 * The error an action handler throws: Gladys shows it in red, in the user's
 * language (the message is the multi-language object).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const FAILED_TEXT = {
  en: (reason) => `Connection failed: ${reason}.`,
  fr: (reason) => `Connexion impossible : ${reason}.`,
  de: (reason) => `Verbindung fehlgeschlagen: ${reason}.`,
  es: (reason) => `Conexión imposible: ${reason}.`,
};
