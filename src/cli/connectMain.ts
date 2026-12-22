import { runConnectCommand } from './agentConnect.js';

/**
 * Entry point of `deckwerk-connect.mjs`, the single file a collaboration
 * server hands out at `/deckwerk-connect.mjs`:
 *
 *   node deckwerk-connect.mjs '<session url>' [--dir <folder>] [--socket <path>]
 *     [--agent <cmd>|--no-agent] [--name <text>]
 *
 * Bundled by vite.bridge.config.ts with everything it imports and no native
 * or browser dependencies, so the only requirement on the collaborator's
 * machine is Node 22 or newer.
 */

const USAGE = `usage: node deckwerk-connect.mjs '<session url>' [--dir <folder>] [--socket <path>]
         [--agent <command>|--no-agent] [--name <text>]

Mirrors the hosted deck the URL names into a folder on this machine and keeps it
in sync both ways. Point your existing filesystem agent at that folder, or use
--agent to explicitly start a command. The Agent panel prints the complete URL.

The URL may come from DECKWERK_SESSION_URL instead of the command line, which
keeps its participant id out of the process list other users can read.

Reach the server through a Unix socket whenever the bridge runs on a machine
other people use (a cluster login node). A forwarded TCP port is open to every
user there, and the server has no accounts to tell them from you:

  # on the machine that runs the server
  ssh <host> 'mkdir -p -m 700 ~/.deckwerk && rm -f ~/.deckwerk/tunnel.sock' \\
    && ssh -N -R /home/you/.deckwerk/tunnel.sock:localhost:5800 <host>
  # on the shared host: fetch this script through the socket as well
  curl -fsS --unix-socket ~/.deckwerk/tunnel.sock \\
    http://localhost:5800/deckwerk-connect.mjs -o deckwerk-connect.mjs
  DECKWERK_SESSION_URL='<session url>' node deckwerk-connect.mjs --socket ~/.deckwerk/tunnel.sock

With --socket the session URL is http://localhost:<the server's port>/…. ssh
creates the socket readable by you alone; the bridge refuses one that is not,
or that sits under a folder other users can rearrange. ssh will not replace a
stale socket, hence the rm.

The mirror defaults to ~/.deckwerk/mirrors, private to you. Progress goes to
stderr: "Deck mirrored at …", then "Bridge running".
`;

const args = process.argv.slice(2);
let url: string | null = null;
let dir: string | undefined;
let name: string | undefined;
let socket: string | undefined;
let agent: string | false | undefined;
let bad = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--dir') dir = args[++i];
  else if (arg === '--name') name = args[++i];
  else if (arg === '--socket') socket = args[++i];
  else if (arg === '--agent') agent = args[++i];
  else if (arg === '--no-agent') agent = false;
  else if (arg === '--help' || arg === '-h') {
    process.stdout.write(USAGE);
    process.exit(0);
  } else if (arg.startsWith('-') || url) bad = true;
  else url = arg;
}
url ??= process.env.DECKWERK_SESSION_URL || null;
if (!url || bad || (dir === undefined && args.includes('--dir')) || (agent === undefined && args.includes('--agent'))
  || (socket === undefined && args.includes('--socket'))) {
  process.stderr.write(USAGE);
  process.exit(2);
}

const io = {
  out: (text: string) => { process.stdout.write(text); },
  err: (text: string) => { process.stderr.write(text.endsWith('\n') ? text : `${text}\n`); },
  cwd: process.cwd(),
};

try {
  const code = await runConnectCommand({ url, dir, name, socket, agent, io });
  process.exit(code);
} catch (error) {
  io.err(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
