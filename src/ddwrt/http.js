// -----------------------------------------------------------------------------
// The one function the DD-WRT client uses to reach the network: a GET on
// node:http / node:https. Not on fetch: fetch cannot accept the self-signed
// certificate of one device only (DD-WRT serves HTTPS with a certificate made
// on the router), node:https can, per request.
//
// The client takes this function as a parameter: the tests replace it with an
// in-memory DD-WRT router (test/helpers/fakeDdwrt.js).
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// A status page of a few hundred clients stays well below this.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * @param {string} url absolute URL
 * @param {object} [options]
 * @param {Record<string, string>} [options.headers]
 * @param {boolean} [options.insecure] accept a certificate that does not verify (HTTPS only)
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: string }>}
 */
export function httpRequest(url, { headers = {}, insecure = false, timeoutMs = 10_000 } = {}) {
  const target = new URL(url);
  const isHttps = target.protocol === 'https:';

  return new Promise((resolve, reject) => {
    const request = (isHttps ? https : http).request(
      target,
      {
        method: 'GET',
        headers: { accept: 'text/html,*/*', ...headers },
        timeout: timeoutMs,
        // Never reuse a socket across routers or credentials.
        agent: false,
        ...(isHttps ? { rejectUnauthorized: !insecure } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            request.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            // DD-WRT pages are UTF-8 since years; latin1 host names stay readable enough.
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', reject);
      },
    );
    request.on('timeout', () => {
      const error = new Error(`Timed out after ${timeoutMs} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', reject);
    request.end();
  });
}
