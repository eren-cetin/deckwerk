import { describe, expect, it } from 'vitest';
import { connectInstructions, isTunnelDestination } from '../src/shared/agentConnectCommand.js';

const target = {
  origin: 'https://deck.example.ts.net',
  localPort: 5800,
  deckId: 'talks/weekly sync',
  participantId: 'participant-abc12345',
};

describe('the Agent panel\'s connect commands', () => {
  it('goes through an ssh socket by default, at the server\'s own port', () => {
    const { socket } = connectInstructions(target);
    expect(socket).toHaveLength(2);
    const [tunnel, connect] = socket!;
    // The tunnel is opened from the server's machine, into a private folder,
    // over whatever stale socket an earlier tunnel left.
    expect(tunnel.command).toContain(`ssh <host> 'mkdir -p -m 700 ~/.deckwerk && rm -f ~/.deckwerk/tunnel.sock'`);
    expect(tunnel.command).toContain('ssh -N -R <remote-home>/.deckwerk/tunnel.sock:localhost:5800 <host>');
    // Bridge and session both ride the socket: plain http on the server's port,
    // whatever address the browser opened.
    expect(connect.command).toContain(
      'curl -fsS --unix-socket ~/.deckwerk/tunnel.sock http://localhost:5800/deckwerk-connect.mjs');
    expect(connect.command).toContain('node deckwerk-connect.mjs --socket ~/.deckwerk/tunnel.sock');
    expect(connect.command).not.toContain('deck.example.ts.net');
  });

  it('shows the tunnel filled in: for the server\'s own agents when it was told, else for nobody\'s', () => {
    const generic = connectInstructions(target).socket![0];
    expect(generic.example).toBe(
      `ssh login01.cluster 'mkdir -p -m 700 ~/.deckwerk && rm -f ~/.deckwerk/tunnel.sock' `
      + '&& ssh -N -R /home/ada/.deckwerk/tunnel.sock:localhost:5800 login01.cluster');

    const told = connectInstructions({ ...target, tunnel: { host: 'login06.hpc', home: '/p/home/ada/' } }).socket![0];
    expect(told.example).toBe(
      `ssh login06.hpc 'mkdir -p -m 700 ~/.deckwerk && rm -f ~/.deckwerk/tunnel.sock' `
      + '&& ssh -N -R /p/home/ada/.deckwerk/tunnel.sock:localhost:5800 login06.hpc');
    // The command above it keeps its placeholders, and only the tunnel has an example.
    expect(told.command).toContain('<remote-home>/.deckwerk/tunnel.sock');
    expect(connectInstructions(target).socket![1].example).toBeUndefined();
  });

  it('never writes a destination that would need quoting into the example', () => {
    expect(isTunnelDestination({ host: 'ada@login06.hpc', home: '/p/home/ada' })).toBe(true);
    for (const hostile of [
      { host: 'x; rm -rf ~', home: '/home/a' }, { host: '-oProxyCommand=x', home: '/home/a' },
      { host: 'h', home: '~/x' }, { host: 'h', home: '/home/$(id)' }, { host: 'h', home: '/home/../etc' },
      { host: '', home: '/home/a' },
    ]) {
      expect(isTunnelDestination(hostile), JSON.stringify(hostile)).toBe(false);
      const [tunnel] = connectInstructions({ ...target, tunnel: hostile }).socket!;
      expect(tunnel.example).toContain('ssh login01.cluster ');
    }
  });

  it('keeps the participant id off the command line other users can list', () => {
    const [, connect] = connectInstructions(target).socket!;
    const url = 'http://localhost:5800/?deck=talks%2Fweekly+sync&agent=participant-abc12345';
    expect(connect.command).toContain(`DECKWERK_SESSION_URL='${url}' node deckwerk-connect.mjs`);
    // Nothing after the program name carries it.
    expect(connect.command.split('node deckwerk-connect.mjs')[1]).not.toContain('participant-abc12345');
  });

  it('still offers the direct route, at the address the page was opened at', () => {
    const { direct } = connectInstructions(target);
    expect(direct).toHaveLength(1);
    expect(direct[0].command).toBe(
      'curl -fsSL https://deck.example.ts.net/deckwerk-connect.mjs -o deckwerk-connect.mjs '
      + `&& node deckwerk-connect.mjs 'https://deck.example.ts.net/?deck=talks%2Fweekly+sync&agent=participant-abc12345'`);
  });

  it('offers only the direct route when an older server does not say its port', () => {
    expect(connectInstructions({ ...target, localPort: null }).socket).toBeNull();
  });
});
