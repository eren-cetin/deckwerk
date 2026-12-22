/**
 * The commands the Agent panel prints for bringing a filesystem agent into a
 * hosted deck.
 *
 * Two routes reach the server. The default goes through a Unix socket at the
 * far end of `ssh -R`: on a shared machine (a cluster login node) a forwarded
 * TCP port is open to every user there, and the server cannot tell them from
 * the person who opened it, while the socket is its owner's alone. The direct
 * route is for an agent on a machine that reaches the page's own address.
 */

/** Where the tunnel's socket lives on the agent's machine: a folder only its owner can write. */
export const TUNNEL_SOCKET = '~/.deckwerk/tunnel.sock';

/** One command to run, with a line saying where. */
export interface ConnectStep {
  lead: string;
  command: string;
  /** The same command with its placeholders filled in, shown beneath it. */
  example?: string;
}

/** The far end of the tunnel: the machine an agent runs on, and the home folder there. */
export interface TunnelDestination {
  /** As given to `ssh`: a host name or an alias from ~/.ssh/config. */
  host: string;
  /** Absolute path of the home folder on that host; ssh does not expand `~` there. */
  home: string;
}

/** What the example shows when the server was not told where its agents run. */
export const EXAMPLE_TUNNEL: TunnelDestination = { host: 'login01.cluster', home: '/home/ada' };

/**
 * Whether `destination` can be written into a shell command as it stands:
 * the example is copied and run, so nothing in it may need quoting.
 */
export function isTunnelDestination(destination: TunnelDestination): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(destination.host)
    && /^\/[A-Za-z0-9._/-]*$/.test(destination.home)
    && !destination.home.split('/').includes('..');
}

export interface ConnectInstructions {
  /** Through an ssh socket: the default. Null when the server's own port is unknown. */
  socket: ConnectStep[] | null;
  /** Straight to the address the page was opened at. */
  direct: ConnectStep[];
}

export interface ConnectTarget {
  /** The page's origin: the address that reaches the server from the browser's machine. */
  origin: string;
  /** The port the server listens on at its own machine; the tunnel's near end. */
  localPort: number | null;
  deckId: string;
  participantId: string;
  /** Where this server's agents run, when it was told; fills the tunnel's example. */
  tunnel?: TunnelDestination | null;
}

function sessionUrl(origin: string, target: ConnectTarget): string {
  const url = new URL(origin);
  url.searchParams.set('deck', target.deckId);
  url.searchParams.set('agent', target.participantId);
  return url.href;
}

/** The commands for both routes into `target`'s session. */
export function connectInstructions(target: ConnectTarget): ConnectInstructions {
  const direct: ConnectStep[] = [{
    lead: 'On the machine your agent runs on:',
    command: `curl -fsSL ${target.origin}/deckwerk-connect.mjs -o deckwerk-connect.mjs `
      + `&& node deckwerk-connect.mjs '${sessionUrl(target.origin, target)}'`,
  }];
  if (target.localPort === null) return { socket: null, direct };

  // Through the tunnel the server is always plain http on its own port,
  // whatever address (a tailnet name, https) the browser opened.
  const local = `http://localhost:${target.localPort}`;
  const tunnel = (host: string, home: string): string => `ssh ${host} 'mkdir -p -m 700 ~/.deckwerk && rm -f ${TUNNEL_SOCKET}' `
    + `&& ssh -N -R ${home.replace(/\/+$/, '')}/.deckwerk/tunnel.sock:localhost:${target.localPort} ${host}`;
  const destination = target.tunnel && isTunnelDestination(target.tunnel) ? target.tunnel : EXAMPLE_TUNNEL;
  const socket: ConnectStep[] = [
    {
      lead: '1. On the machine that runs this server, open the tunnel (fill in the host and your home folder there):',
      command: tunnel('<host>', '<remote-home>'),
      example: tunnel(destination.host, destination.home),
    },
    {
      lead: '2. On the machine your agent runs on:',
      // The session URL rides in the environment, where other users' `ps` cannot read it.
      command: `curl -fsS --unix-socket ${TUNNEL_SOCKET} ${local}/deckwerk-connect.mjs -o deckwerk-connect.mjs `
        + `&& DECKWERK_SESSION_URL='${sessionUrl(local, target)}' node deckwerk-connect.mjs --socket ${TUNNEL_SOCKET}`,
    },
  ];
  return { socket, direct };
}
