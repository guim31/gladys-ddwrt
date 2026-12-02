// -----------------------------------------------------------------------------
// The errors of the DD-WRT web interface, sorted into a few kinds the rest of
// the code (and the user) can act on. A message never carries the password:
// the client builds it from an HTTP status or a socket code.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address and port (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // HTTPS answers, but its certificate does not verify.
  TLS: 'tls',
  // Something answers, but not the status pages of DD-WRT (another web
  // server, another firmware).
  NOT_DDWRT: 'not_ddwrt',
  // The router refused the user name or the password (HTTP 401).
  AUTH: 'auth',
  // Any other refusal or unexpected answer.
  PROTOCOL: 'protocol',
});

export class DdwrtError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log: never a password nor a session token
   */
  constructor(kind, message) {
    super(message);
    this.name = 'DdwrtError';
    this.kind = kind;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
  'UND_ERR_SOCKET',
]);

// OpenSSL verification failures: the peer speaks TLS, its certificate is not trusted.
const CERTIFICATE_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_GET_ISSUER_CERT',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/**
 * Turn a socket or TLS error into a DdwrtError.
 * @param {Error & { code?: string }} err
 * @param {string} where e.g. "HTTPS"
 */
export function networkError(err, where) {
  if (err instanceof DdwrtError) {
    return err;
  }
  const code = err?.code ?? '';
  if (CERTIFICATE_CODES.has(code)) {
    return new DdwrtError(ERROR_KINDS.TLS, `${where}: certificate not trusted (${code})`);
  }
  if (UNREACHABLE_CODES.has(code)) {
    return new DdwrtError(ERROR_KINDS.UNREACHABLE, `${where}: no answer (${code})`);
  }
  // HTTPS on a port that serves plain HTTP (or the reverse): nothing usable there.
  if (/^ERR_SSL_|^EPROTO$/.test(code) || /handshake|ssl|tls/i.test(err?.message ?? '')) {
    return new DdwrtError(ERROR_KINDS.NOT_DDWRT, `${where}: TLS handshake failed (${code})`);
  }
  return new DdwrtError(
    ERROR_KINDS.UNREACHABLE,
    `${where}: ${code || err?.message || 'connection failed'}`,
  );
}
