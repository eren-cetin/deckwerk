/** A `fetch` that reaches the server through a Unix socket; see socketFetch.mjs. */
export function socketFetch(socketPath: string): (input: string | URL, init?: RequestInit) => Promise<Response>;
