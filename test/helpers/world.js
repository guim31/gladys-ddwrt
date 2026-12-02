// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake DD-WRT router on a
// fake network, a temporary /data and a manual clock, with the integration
// wired on top through registerHandlers. No timer runs unless `timers: true`
// (with node:test mock timers): the tests read the router with
// `world.hub.pollAll()`. (Adapted from guim31/gladys-openwrt.)
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FakeDdwrt, createNetwork } from './fakeDdwrt.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const HOST = '192.0.2.1';
export const PASSWORD = 'secret-DDWRT-pw';

/** A manual clock, shared by the hub and the tests. */
export function createClock(start = Date.UTC(2026, 11, 2, 10, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const baseConfig = (extra = {}) => ({
  host: HOST,
  username: 'root',
  password: PASSWORD,
  language: 'en',
  ...extra,
});

export async function createWorld({
  clock = createClock(),
  router = new FakeDdwrt(),
  config = baseConfig(),
  devices = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-ddwrt-')),
  timings = {},
  timers = false,
} = {}) {
  const network = createNetwork({ [HOST]: router });
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    seams: { request: (url, options) => network.request(url, options) },
    timers,
    timings,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, network, router, app, hub: app.hub, clock, dataDir };
}

/** Add discovered devices in Gladys, as the user would (all of them by default). */
export async function createAll(world, filter = () => true) {
  for (const device of world.fake.discoveredDevices.filter(filter)) {
    await world.fake.deviceCreated(device);
  }
}

export const ids = (gladys) => ({
  router: (id = '02-00-5e-10-00-01') => gladys.externalIds('router', id),
  client: (mac) => gladys.externalIds('client', mac.toLowerCase()),
});

/** One reading `minutes` later. */
export async function later(world, minutes = 1) {
  world.clock.advance(minutes * 60_000);
  await world.hub.pollAll();
}

export { FakeDdwrt };
