// -----------------------------------------------------------------------------
// The DD-WRT hub: the status pages of one router, read on a timer of the
// container (the interval chosen in the configuration), its states published
// to Gladys when they change, and its scene events fired on transitions
// (unknown device, arrival and departure of a followed device, WAN down/up).
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a router whose device was not added.
// (Adapted from guim31/gladys-openwrt.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  DEVICE_TYPES,
  FEATURE_KEYS,
  buildClientDevice,
  buildRouterDevice,
  clientIds,
  paramOf,
  parseDeviceId,
  routerIds,
  routerName,
  slugify,
} from './devices.js';
import { PresenceTracker, SOURCES, collectClients } from './presence.js';
import { DdwrtClient } from './ddwrt/client.js';
import { DdwrtError, ERROR_KINDS } from './ddwrt/errors.js';
import { normalizeMac } from './ddwrt/parse.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  FAILED_TEXT,
  REPORT_TEXT,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'ddwrt-hub' });

export const WIDGET_KEYS = Object.freeze({
  ROUTER: 'router',
  PRESENCE: 'presence',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ARRIVED: 'device_arrived',
  LEFT: 'device_left',
  UNKNOWN_DEVICE: 'unknown_device_connected',
  WAN_DOWN: 'wan_down',
  WAN_UP: 'wan_up',
});

export const HUB_TIMINGS = {
  // The discovery list follows the clients seen, at most this often.
  discoveryMs: 5 * 60_000,
  // A refused password is tried again this late, not at every reading: each
  // try is a failed login in the router log.
  authRetryMs: 5 * 60_000,
  // A present client is published again this often: the "Check presence"
  // scene action of Gladys reads the date of the last value received.
  presentRefreshMs: 2 * 60_000,
  // Any other unchanged value is published again this often, so Gladys never
  // shows it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  // The WAN interface not found on the bandwidth page is looked for again this often.
  wanDetectionMs: 60 * 60_000,
  // A client seen this long ago leaves the discovery list.
  clientMemoryMs: 7 * 24 * 60 * 60_000,
};

const MAX_STATES_PER_REQUEST = 100;
const MAX_DISCOVERED_CLIENTS = 250;
const MAX_KNOWN_MACS = 5000;
// "Unknown device connected" events per reading at most: a reset of the
// router or a new guest network never floods the scenes.
const MAX_UNKNOWN_EVENTS = 5;
// The signal moves by a dBm or two at every reading: only a real change is
// worth a state (the core takes 300 states a minute at most).
const SIGNAL_STEP_DBM = 3;

const sessionSignature = (config) =>
  JSON.stringify([
    config.host,
    config.port,
    config.https,
    config.username,
    config.password,
    config.allowSelfSigned,
    config.wanInterface,
  ]);

const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export class DdwrtHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {object} [options.seams] { request, timeoutMs } network seams (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    this.router = null;
    this.resetReading();
    this.saved = { knownMacs: {}, baselined: false };
    /** Last value published per feature external id: { value, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.discoveryAt = 0;
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  /** Forget what was read from the router (a new router, new credentials). */
  resetReading() {
    this.snapshot = {
      reachable: null,
      error: null,
      system: null,
      wan: null,
      counts: { wifi: 0, arp: 0, leases: 0 },
      wireless: false,
      gaps: [],
    };
    this.wanInterface = null;
    this.wanDetected = false;
    this.wanDetectedAt = 0;
    this.counters = null;
    // Time of the last reading that showed the presence (null: none yet).
    this.presenceReadAt = null;
    this.presenceInterrupted = false;
    this.wanDownSince = null;
    this.clients = new Map();
    this.lastClients = new Map();
    this.retryAfter = 0;
    this.presence = new PresenceTracker({
      awayDelayMs: this.config?.awayDelayMs ?? 0,
      now: () => this.now(),
    });
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (router connected, lost, back, arrivals and
  // departures). A problem that repeats every reading is logged once at its
  // own level, then at debug until it clears. LOG_LEVEL=debug shows everything.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.saved = {
      knownMacs:
        saved.knownMacs && typeof saved.knownMacs === 'object' && !Array.isArray(saved.knownMacs)
          ? saved.knownMacs
          : {},
      baselined: saved.baselined === true,
    };
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    const signature = sessionSignature(config);
    if (signature !== this.signature) {
      this.signature = signature;
      await this.polling?.catch(() => {});
      this.client = null;
      if (previous?.host !== config.host) {
        this.router = null;
      }
      this.resetReading();
      this.warned.clear();
    }
    this.presence.awayDelayMs = config.awayDelayMs;
    // The presence options or the names may have changed.
    this.discoveryKey = null;
    try {
      await this.pollAll();
    } finally {
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
    await this.store.flush();
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.config?.host) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the router ------------------------------------------------------

  /** One reading; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.poll().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every device. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    if (!this.config.host) {
      await this.publishConnectionStatus();
      return;
    }
    if (this.now() < this.retryAfter) {
      return;
    }
    let reading;
    try {
      this.client ??= new DdwrtClient({
        host: this.config.host,
        port: this.config.port,
        https: this.config.https,
        insecure: this.config.allowSelfSigned,
        username: this.config.username,
        password: this.config.password,
        request: this.seams.request,
        timeoutMs: this.seams.timeoutMs,
      });
      const retryDetection =
        !this.wanInterface && this.now() - this.wanDetectedAt >= this.timings.wanDetectionMs;
      if (!this.wanDetected || retryDetection) {
        // The interface whose counters give the WAN rates: the configured
        // one, else the one the bandwidth page names (once per session, again
        // every hour while it is not found).
        this.wanInterface = this.config.wanInterface ?? (await this.client.detectWanInterface());
        this.wanDetected = true;
        this.wanDetectedAt = this.now();
      }
      reading = await this.client.read({ wanInterface: this.wanInterface });
      reading.at = this.now();
    } catch (err) {
      if (!(err instanceof DdwrtError)) {
        throw err;
      }
      await this.applyFailure(err);
      return;
    }
    await this.applyReading(reading);
  }

  label() {
    return this.router ? `Router ${routerName(this.router)}` : `Router ${this.config.host}`;
  }

  async applyFailure(err) {
    const wasError = this.snapshot.error?.kind;
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = { kind: err.kind, message: err.message };
    this.snapshot.reachable = false;
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`${this.label()}: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: ${err.message} (again)`);
    }
    // The next rate must not average over the outage.
    this.counters = null;
    // Nor does the outage count in the departure delay.
    this.presenceInterrupted = true;
    if (err.kind === ERROR_KINDS.AUTH) {
      this.retryAfter = this.now() + this.timings.authRetryMs;
    }
    if (err.kind !== ERROR_KINDS.UNREACHABLE) {
      // A configuration problem: detect everything again next time.
      this.client = null;
      this.wanDetected = false;
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (wasReachable !== false) {
      this.refreshWidgets();
    }
  }

  async applyReading(reading) {
    const now = reading.at;
    const routerId = reading.lanMac ? slugify(reading.lanMac) : `host-${slugify(this.config.host)}`;
    if (this.router && this.router.id !== routerId) {
      // Another router at the same address: start over.
      const { wanInterface, wanDetected } = this;
      this.resetReading();
      Object.assign(this, { wanInterface, wanDetected });
      this.router = null;
    }
    // The structure of the router device: a feature seen once stays.
    this.router = {
      id: routerId,
      host: this.config.host,
      mac: reading.lanMac,
      wireless: Boolean(this.router?.wireless || reading.wireless),
      wirelessBefore: Boolean(this.router?.wireless),
      wan: Boolean(this.router?.wan || reading.wan?.enabled),
      rates: Boolean(this.router?.rates || (reading.wan?.enabled && reading.wan?.counters)),
    };

    const wasError = this.snapshot.error;
    if (wasError) {
      logger.info(`${this.label()}: connection restored`);
    } else if (this.snapshot.reachable !== true) {
      logger.info(
        `${this.label()}: connected over ${this.client.https ? 'HTTPS' : 'HTTP'}` +
          `${this.wanInterface ? `, WAN on ${this.wanInterface}` : ''}`,
      );
    }
    this.snapshot.error = null;
    this.snapshot.reachable = true;
    this.retryAfter = 0;

    for (const gap of reading.gaps) {
      this.problem(`gap:${gap.what}`, `${this.label()}: ${gap.what} not readable (${gap.kind})`);
    }
    this.snapshot.gaps = reading.gaps;
    this.snapshot.system = reading.system;
    this.snapshot.wireless = reading.wireless;

    const widgetsChanged = new Set();
    await this.applyWan(reading, widgetsChanged);

    // The router's own interfaces are not clients, nor the WAN side (the ISP
    // box) of the ARP table.
    const ignore = new Set([reading.lanMac].filter(Boolean));
    reading.arp = reading.arp.filter(
      (entry) =>
        !(this.wanInterface && entry.ifname === this.wanInterface) &&
        !(reading.wan?.gateway && entry.ip === reading.wan.gateway),
    );
    const clients = collectClients(reading, {
      arp: this.config.presenceArp,
      dhcp: this.config.presenceDhcp,
      ignore,
    });
    this.lastClients = clients;
    for (const client of clients.values()) {
      const known = this.clients.get(client.mac);
      this.clients.set(client.mac, {
        ...known,
        ...Object.fromEntries(Object.entries(client).filter(([, value]) => value !== null)),
        signal: client.sources.includes(SOURCES.WIFI) ? client.signal : null,
        wifi: Boolean(known?.wifi || client.sources.includes(SOURCES.WIFI)),
        lastSeenAt: client.seen ? now : (known?.lastSeenAt ?? null),
        listedAt: now,
      });
    }
    for (const [mac, client] of this.clients) {
      if (!clients.has(mac)) {
        client.signal = null;
      }
      if (now - (client.listedAt ?? 0) > this.timings.clientMemoryMs) {
        this.clients.delete(mac);
      }
    }
    const previousWifi = this.snapshot.counts.wifi;
    this.snapshot.counts = {
      wifi: reading.stations.length,
      arp: reading.arp.length,
      leases: reading.leases.length,
    };
    if (previousWifi !== this.snapshot.counts.wifi) {
      widgetsChanged.add(WIDGET_KEYS.ROUTER);
    }

    // The presence counts only the time the router could be read: after an
    // outage (a reboot), the phones still reassociating are not sent away.
    // A router that has a Wi-Fi client list but did not give it this time
    // tells nothing about the Wi-Fi clients: the presence waits.
    let changed = [];
    const before = new Map(this.followedClients().map((mac) => [mac, this.presence.presence(mac)]));
    if (reading.wireless || !this.router.wirelessBefore) {
      if (this.presenceInterrupted && this.presenceReadAt !== null) {
        this.presence.shift(now - this.presenceReadAt);
      }
      this.presenceInterrupted = false;
      this.presenceReadAt = now;
      changed = this.presence.update(this.followedClients(), clients);
    } else {
      this.presenceInterrupted = true;
    }
    if (changed.length > 0) {
      widgetsChanged.add(WIDGET_KEYS.PRESENCE);
    }
    for (const mac of changed) {
      await this.firePresence(mac, before.get(mac), this.presence.presence(mac));
    }

    await this.detectUnknownDevices(reading, ignore);
    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    for (const key of widgetsChanged) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  async applyWan(reading, widgetsChanged) {
    const now = reading.at;
    const before = this.snapshot.wan;
    if (reading.wan === null && reading.gaps.some((gap) => gap.what === 'internet')) {
      // The Internet page did not answer this time: the link stays as it
      // was, the rates are unknown.
      if (this.snapshot.wan) {
        this.snapshot.wan = { ...this.snapshot.wan, download: null, upload: null };
      }
      this.counters = null;
      return;
    }
    const wan = reading.wan;
    if (!wan?.enabled) {
      this.snapshot.wan = wan ? { ...wan, download: null, upload: null } : null;
      this.counters = null;
      return;
    }
    let download = null;
    let upload = null;
    const counters = wan.counters;
    const previous = this.counters;
    if (previous && now - previous.at < 1000) {
      // A reading right after another (a connection test): the rates of the
      // previous interval stand, the counters keep their reference.
      download = before?.download ?? null;
      upload = before?.upload ?? null;
    } else {
      if (counters && previous) {
        const seconds = (now - previous.at) / 1000;
        // /proc/net/dev counters are 32 bits on many routers: one wrap is
        // read as such.
        const delta = (after, before) => {
          const raw = after - before;
          const wrapped = raw + 2 ** 32;
          // A real wrap starts near the top; a reset (new PPPoE session) does not.
          return raw < 0 && before < 2 ** 32 && before >= 2 ** 32 - 2 ** 28 ? wrapped : raw;
        };
        const rx = delta(counters.rxBytes, previous.rx);
        const tx = delta(counters.txBytes, previous.tx);
        // A counter that went back (reboot, new PPPoE session) gives no rate this time.
        download = rx >= 0 ? round((rx * 8) / seconds / 1e6, 2) : null;
        upload = tx >= 0 ? round((tx * 8) / seconds / 1e6, 2) : null;
      }
      this.counters = counters ? { rx: counters.rxBytes, tx: counters.txBytes, at: now } : null;
    }
    this.snapshot.wan = { ...wan, download, upload };

    const was = before?.enabled ? before.up : undefined;
    if (was === true && wan.up === false) {
      this.wanDownSince = now;
      logger.info(`${this.label()}: WAN is down`);
      widgetsChanged.add(WIDGET_KEYS.ROUTER);
      await this.fire(TRIGGERS.WAN_DOWN, {});
    } else if (was === false && wan.up === true) {
      const downMinutes = Math.round((now - (this.wanDownSince ?? now)) / 60_000);
      this.wanDownSince = null;
      logger.info(`${this.label()}: WAN is back after ${downMinutes} min`);
      widgetsChanged.add(WIDGET_KEYS.ROUTER);
      await this.fire(TRIGGERS.WAN_UP, { down_minutes: downMinutes });
    } else if (was === undefined && wan.up === false) {
      this.wanDownSince = now;
    }
  }

  /** Arrival or departure of a followed device (never at the first reading). */
  async firePresence(mac, before, after) {
    if (before === null || before === undefined || after === null) {
      return;
    }
    const ids = clientIds(this.gladys, mac);
    const device = (this.gladys.devices ?? []).find((item) => item.external_id === ids.device);
    const name = device?.name || mac;
    const client = this.clients.get(mac);
    if (after === 1) {
      logger.info(`${name} arrived`);
      await this.fire(TRIGGERS.ARRIVED, {
        device: ids.device,
        name,
        mac,
        ip: client?.ip ?? null,
      });
    } else {
      logger.info(`${name} left`);
      await this.fire(TRIGGERS.LEFT, { device: ids.device, name, mac });
    }
  }

  /** Fire "unknown device connected" for a MAC address never seen before. */
  async detectUnknownDevices(reading, ignore) {
    const known = this.saved.knownMacs;
    const now = reading.at;
    // Wi-Fi associations and DHCP leases: a device that joined the network.
    // Not the ARP table: the WAN side (the ISP box) is in it too.
    const candidates = new Map();
    for (const station of reading.stations) {
      candidates.set(station.mac, { source: SOURCES.WIFI, interface: station.ifname });
    }
    for (const lease of reading.leases) {
      if (!candidates.has(lease.mac)) {
        candidates.set(lease.mac, { source: SOURCES.DHCP, interface: null });
      }
    }
    let changed = false;
    let fired = 0;
    for (const [mac, candidate] of candidates) {
      if (ignore.has(mac) || mac in known) {
        continue;
      }
      known[mac] = now;
      changed = true;
      if (!this.saved.baselined) {
        continue; // the first reading learns the network as it is
      }
      const client = this.clients.get(mac);
      logger.info(`${this.label()}: new device on the network (${candidate.source})`);
      if (fired < MAX_UNKNOWN_EVENTS) {
        fired += 1;
        await this.fire(TRIGGERS.UNKNOWN_DEVICE, {
          mac,
          ip: client?.ip ?? null,
          host_name: client?.hostName ?? null,
          source: candidate.source,
          interface: candidate.interface ?? null,
        });
      }
    }
    if (!this.saved.baselined && candidates.size > 0) {
      this.saved.baselined = true;
      changed = true;
    }
    const macs = Object.keys(known);
    if (macs.length > MAX_KNOWN_MACS) {
      // The oldest first.
      macs
        .sort((a, b) => known[a] - known[b])
        .slice(0, macs.length - MAX_KNOWN_MACS)
        .forEach((mac) => delete known[mac]);
    }
    if (changed) {
      this.store.save(this.saved);
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -------------------------------------------------------------------

  /** The devices the user added to Gladys, by type. */
  createdDevices(type) {
    return (this.gladys.devices ?? []).filter(
      (device) => parseDeviceId(this.gladys, device.external_id)?.type === type,
    );
  }

  /** MAC addresses of the clients added to Gladys. */
  followedClients() {
    const macs = [];
    for (const device of this.createdDevices(DEVICE_TYPES.CLIENT)) {
      const mac =
        normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
        normalizeMac(parseDeviceId(this.gladys, device.external_id).id);
      if (mac) {
        macs.push(mac);
      }
    }
    return macs;
  }

  discoveredClients() {
    const followed = new Set(this.followedClients());
    const created = new Map(
      this.createdDevices(DEVICE_TYPES.CLIENT).map((device) => [device.external_id, device]),
    );
    const list = [...this.clients.values()];
    // The followed ones first (always listed), then the most recently seen.
    list.sort(
      (a, b) =>
        Number(followed.has(b.mac)) - Number(followed.has(a.mac)) ||
        (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0) ||
        a.mac.localeCompare(b.mac),
    );
    const result = list.slice(0, MAX_DISCOVERED_CLIENTS);
    for (const mac of followed) {
      if (!this.clients.has(mac)) {
        result.push({ mac, ip: null, hostName: null, wifi: false });
      }
    }
    // A Wi-Fi signal feature, once added, stays in the structure.
    return result.map((client) => {
      const device = created.get(clientIds(this.gladys, client.mac).device);
      const hasSignal = (device?.features ?? []).some((feature) =>
        feature.external_id.endsWith(`:${FEATURE_KEYS.SIGNAL}`),
      );
      return hasSignal && !client.wifi ? { ...client, wifi: true } : client;
    });
  }

  async publishDevices({ force = false } = {}) {
    const language = this.config.language;
    const devices = [];
    if (this.router) {
      devices.push(buildRouterDevice(this.gladys, this.router, language));
    }
    const clients = this.discoveredClients();
    devices.push(...clients.map((client) => buildClientDevice(this.gladys, client, language)));

    // The router publishes at once; the client list at most every few minutes.
    const structure = JSON.stringify(devices.slice(0, devices.length - clients.length));
    const members = clients
      .map((client) => `${client.mac}${client.wifi ? '+' : ''}`)
      .sort()
      .join(',');
    const key = `${structure}|${members}`;
    if (!force && key === this.discoveryKey) {
      return;
    }
    const structureChanged = !this.discoveryKey?.startsWith(`${structure}|`);
    if (!force && !structureChanged && this.now() - this.discoveryAt < this.timings.discoveryMs) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.discoveryAt = this.now();
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the router, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    for (const feature of device.features ?? []) {
      this.published.delete(feature.external_id);
    }
    const parsed = parseDeviceId(this.gladys, device.external_id);
    if (parsed?.type === DEVICE_TYPES.CLIENT && this.snapshot.reachable) {
      // Follow it at once, from the last reading (only this one: the others
      // keep their own transitions, with their scene events).
      const mac = normalizeMac(paramOf(device, 'MAC_ADDRESS')) ?? normalizeMac(parsed.id);
      if (mac) {
        this.presence.update([mac], this.lastClients);
      }
    }
    await this.publishStates();
    if (parsed) {
      this.gladys.requestWidgetRefresh(
        parsed.type === DEVICE_TYPES.CLIENT ? WIDGET_KEYS.PRESENCE : WIDGET_KEYS.ROUTER,
      );
    }
  }

  /** A device renamed or deleted in Gladys: the presence widget shows the Gladys names. */
  onDeviceChanged(device) {
    if (parseDeviceId(this.gladys, device?.external_id)?.type === DEVICE_TYPES.CLIENT) {
      this.gladys.requestWidgetRefresh(WIDGET_KEYS.PRESENCE);
    }
  }

  // --- Publishing to Gladys ------------------------------------------------------------

  /** Every value to publish: { externalId, value, heartbeat, step }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, heartbeat = this.timings.heartbeatMs, step = 0) => {
      if (value === null || value === undefined) {
        return;
      }
      entries.push({ externalId, value, heartbeat, step });
    };
    if (this.router && this.snapshot.reachable) {
      const ids = routerIds(this.gladys, this.router.id);
      const { system, wan } = this.snapshot;
      if (system?.uptimeSeconds !== null && system?.uptimeSeconds !== undefined) {
        add(ids.feature(FEATURE_KEYS.UPTIME), Math.floor(system.uptimeSeconds / 3600));
      }
      if (system?.load1 !== null && system?.load1 !== undefined) {
        add(ids.feature(FEATURE_KEYS.LOAD), Math.round(system.load1 * 100));
      }
      if (this.router.wireless && this.snapshot.wireless) {
        add(ids.feature(FEATURE_KEYS.WIFI_CLIENTS), this.snapshot.counts.wifi);
      }
      if (wan?.enabled) {
        add(ids.feature(FEATURE_KEYS.WAN_LINK), wan.up ? 1 : 0);
        add(ids.feature(FEATURE_KEYS.DOWNLOAD), wan.download);
        add(ids.feature(FEATURE_KEYS.UPLOAD), wan.upload);
      }
    }
    for (const mac of this.followedClients()) {
      const ids = clientIds(this.gladys, mac);
      const present = this.presence.presence(mac);
      add(
        ids.feature(FEATURE_KEYS.PRESENCE),
        present,
        present === 1 ? this.timings.presentRefreshMs : this.timings.heartbeatMs,
      );
      const client = this.clients.get(mac);
      if (client?.ip) {
        add(ids.feature(FEATURE_KEYS.IP), { text: client.ip });
      }
      if (this.snapshot.reachable && client?.signal !== null && client?.signal !== undefined) {
        add(ids.feature(FEATURE_KEYS.SIGNAL), client.signal, undefined, SIGNAL_STEP_DBM);
      }
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const keyOf = (value) => (typeof value === 'object' ? `text:${value.text}` : value);
    const due = this.stateEntries().filter(({ externalId, value, heartbeat, step }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      if (!last || now - last.at >= heartbeat) {
        return true;
      }
      if (step > 0 && typeof value === 'number' && typeof last.key === 'number') {
        return Math.abs(value - last.key) >= step;
      }
      return last.key !== keyOf(value);
    });
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) =>
            typeof value === 'object'
              ? { device_feature_external_id: externalId, text: value.text }
              : { device_feature_external_id: externalId, state: value },
          ),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { key: keyOf(value), at: now });
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    if (this.snapshot.reachable === null || !this.router) {
      return;
    }
    const transport = this.snapshot.reachable
      ? DEVICE_TRANSPORTS.LOCAL
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const id = routerIds(this.gladys, this.router.id).device;
    if (this.transports.get(id) === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.transports.set(id, transport);
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.host) {
      return {
        connected: false,
        message: this.config.invalidHost ? CONNECTION_TEXT.invalidHost : CONNECTION_TEXT.noHost,
      };
    }
    if (this.snapshot.error) {
      return { connected: false, message: ERROR_TEXT[this.snapshot.error.kind] };
    }
    if (this.snapshot.reachable) {
      return { connected: true };
    }
    return { connected: false, message: CONNECTION_TEXT.connecting };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidgets() {
    for (const key of Object.values(WIDGET_KEYS)) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  // --- Configuration action ------------------------------------------------------------

  /** "Test the connection": a reading now, and its report in the four languages. */
  async testConnection() {
    logger.info('Connection test requested');
    if (!this.config.host) {
      throw new ActionFailure(
        this.config.invalidHost ? CONNECTION_TEXT.invalidHost : CONNECTION_TEXT.noHost,
      );
    }
    // A refused password waits for its retry delay; a test is worth one try.
    this.retryAfter = 0;
    await this.pollAll();
    if (!this.snapshot.reachable) {
      const reason = ERROR_TEXT[this.snapshot.error?.kind ?? ERROR_KINDS.PROTOCOL];
      throw new ActionFailure(
        Object.fromEntries(
          Object.entries(FAILED_TEXT).map(([language, fn]) => [language, fn(reason[language])]),
        ),
      );
    }
    return Object.fromEntries(
      Object.keys(REPORT_TEXT).map((language) => [language, this.report(language)]),
    );
  }

  report(language) {
    const r = pick(REPORT_TEXT, language);
    const lines = [r.connected(this.client.https ? 'HTTPS' : 'HTTP', routerName(this.router))];
    lines.push(this.snapshot.wireless ? r.clients(this.snapshot.counts) : r.noWireless);
    const wan = this.snapshot.wan;
    if (!wan?.enabled) {
      lines.push(r.noWan);
    } else {
      lines.push(wan.up ? r.wanUp : r.wanDown);
      lines.push(this.wanInterface && this.router.rates ? r.rates(this.wanInterface) : r.noRates);
    }
    if (!this.client.https) {
      lines.push(r.plainHint);
    }
    return lines.join(' ');
  }
}
