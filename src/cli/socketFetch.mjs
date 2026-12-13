// A `fetch` that reaches the collaboration server through a Unix socket.
//
// Used by the bridge (`deckwerk-connect.mjs --socket <path>`) and by the
// `./deck` command it writes into a mirror, which loads this file from the
// mirror as `.deck-socket.mjs`. Plain JavaScript with Node built-ins only, so
// the same source works bundled and as a loose file beside `./deck`.
//
// Why a socket: on a shared machine (a cluster login node) a TCP port opened
// by `ssh -R 5800:localhost:5800` is reachable by every user on that machine,
// and the server cannot tell them from you. `ssh -R <path>:localhost:5800`
// instead creates a socket file only its owner can open (sshd binds it with
// mode 0600), so only your own processes get through the tunnel.
//
// Covers what the bridge and ./deck send: string, Buffer/Uint8Array or
// ArrayBuffer bodies, header records or Headers, and an AbortSignal. The
// response is a standard `Response`, so callers do not change.

import { request } from 'node:http';
import { Readable } from 'node:stream';

const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

/**
 * @param {string} socketPath
 * @returns {(input: string | URL, init?: RequestInit) => Promise<Response>}
 */
export function socketFetch(socketPath) {
  return (input, init = {}) => new Promise((resolvePromise, reject) => {
    const url = new URL(String(input));
    if (url.protocol !== 'http:') {
      reject(new TypeError(`A socket tunnel carries plain http, not ${url.protocol}`));
      return;
    }
    const headers = {};
    new Headers(init.headers ?? {}).forEach((value, key) => { headers[key] = value; });
    headers.host = url.host;
    let body = init.body ?? null;
    if (body instanceof ArrayBuffer) body = Buffer.from(body);
    else if (body instanceof Uint8Array) body = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    if (body !== null && typeof body !== 'string' && !Buffer.isBuffer(body)) {
      reject(new TypeError('socketFetch sends string, Buffer, Uint8Array or ArrayBuffer bodies only'));
      return;
    }
    if (body !== null) headers['content-length'] = String(Buffer.byteLength(body));

    const signal = init.signal ?? null;
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('aborted'));
      return;
    }
    const req = request({
      socketPath,
      method: (init.method ?? 'GET').toUpperCase(),
      path: `${url.pathname}${url.search}`,
      headers,
    }, (res) => {
      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (Array.isArray(value)) for (const one of value) responseHeaders.append(key, one);
        else if (value !== undefined) responseHeaders.set(key, value);
      }
      const status = res.statusCode ?? 0;
      const nullBody = NULL_BODY_STATUSES.has(status) || req.method === 'HEAD';
      if (nullBody) res.resume();
      resolvePromise(new Response(nullBody ? null : Readable.toWeb(res), {
        status,
        statusText: res.statusMessage ?? '',
        headers: responseHeaders,
      }));
    });
    const onAbort = () => req.destroy(signal.reason ?? new Error('aborted'));
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('close', () => signal?.removeEventListener('abort', onAbort));
    req.on('error', (error) => {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code;
      reject(code === 'ENOENT' || code === 'ECONNREFUSED'
        ? new Error(`Nothing is listening on ${socketPath} (${code}): the ssh tunnel is not up`, { cause: error })
        : error);
    });
    req.end(body ?? undefined);
  });
}
