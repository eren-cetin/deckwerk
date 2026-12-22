// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { AgentPanel, type AgentPanelApi } from '../src/renderer/editor/agentPanel.js';
import { connectInstructions } from '../src/shared/agentConnectCommand.js';
import type { AgentPanelState } from '../src/shared/ipc.js';

function state(overrides: Partial<AgentPanelState> = {}): AgentPanelState {
  return {
    deckPath: 'talk', connection: 'unavailable', agentName: null,
    scratchpad: null, busy: false, activity: null, messages: [], error: null, ...overrides,
  };
}

function api(initial: AgentPanelState): AgentPanelApi & { publish: (next: AgentPanelState) => void } {
  const listeners = new Set<(value: AgentPanelState) => void>();
  return {
    getState: vi.fn(async () => initial),
    onState: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    publish: (next) => { for (const listener of listeners) listener(next); },
  };
}

describe('filesystem agent panel', () => {
  it('onboards an existing agent without chat, account, or model controls', async () => {
    const transport = api(state());
    const panel = new AgentPanel({
      api: transport, currentDeckPath: () => 'talk', connectCommand: 'slide-agent connect https://deck/session',
    });
    panel.show();
    await Promise.resolve();
    expect(panel.element.textContent).toContain('Run this command');
    expect(panel.element.textContent).toContain('slide-agent connect');
    expect(panel.element.querySelector('textarea')).toBeNull();
    expect(panel.element.textContent).not.toContain('Sign in');
    expect(panel.element.textContent).not.toContain('Model');
  });

  it('hands a local deck root directly to an agent without a connection API', () => {
    const panel = new AgentPanel({
      currentDeckPath: () => '/talk', connectCommand: '/talk', mode: 'local',
    });
    panel.show();
    expect(panel.element.textContent).toContain('/talk');
    expect(panel.element.textContent).toContain('Open your agent here');
    expect(panel.element.textContent).not.toContain('AGENTS.md');
    expect(panel.element.textContent).not.toContain('server');
    expect(panel.element.textContent).not.toContain('mirror');
    expect(panel.element.textContent).not.toContain('Waiting for your agent');
    expect(panel.element.textContent).not.toContain('Connection and editing activity');
    expect(panel.element.children).toHaveLength(1);
    expect(panel.element.firstElementChild?.className).toBe('agent-chat-connect');
    expect(panel.element.querySelector('.panel-resize-handle')).toBeNull();
  });

  it('keeps the connect command available once an agent is connected', () => {
    const transport = api(state());
    const panel = new AgentPanel({
      api: transport, currentDeckPath: () => 'talk', connectCommand: 'slide-agent connect session',
    });
    transport.publish(state({ connection: 'ready', agentName: 'Codex' }));
    const card = panel.element.querySelector<HTMLElement>('.agent-chat-connect')!;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain('Connect another agent');
    expect(card.querySelector('code')?.textContent).toBe('slide-agent connect session');
  });

  it('shows the ssh socket route first and the direct one on request', () => {
    const transport = api(state());
    const instructions = connectInstructions({
      origin: 'http://localhost:5800', localPort: 5800, deckId: 'talk', participantId: 'participant-abc12345',
    });
    const panel = new AgentPanel({ api: transport, currentDeckPath: () => 'talk', connectCommand: instructions });
    const card = panel.element.querySelector<HTMLElement>('.agent-chat-connect')!;
    const commands = () => [...card.querySelectorAll('code')].map((code) => code.textContent);
    // The tunnel command, its filled-in example straight beneath it, then the connect command.
    const [tunnel, connect] = instructions.socket!;
    const routeCommands = (steps: typeof instructions.socket) =>
      steps!.flatMap((step) => (step.example ? [step.command, step.example] : [step.command]));
    expect(commands()).toEqual([tunnel.command, tunnel.example, connect.command]);
    const exampleLabel = [...card.querySelectorAll('p')].find((line) => line.textContent === 'Example:')!;
    expect(exampleLabel.previousElementSibling?.querySelector('code')?.textContent).toBe(tunnel.command);
    expect(exampleLabel.nextElementSibling?.querySelector('code')?.textContent).toBe(tunnel.example);
    expect(card.textContent).toContain('ssh socket only you can open');

    card.querySelector<HTMLButtonElement>('.agent-chat-connect-alt button')!.click();
    expect(commands()).toEqual([instructions.direct[0].command]);
    expect(card.textContent).toContain('open to every user there');

    // The chosen route survives the commands changing under it (a deck rename).
    const renamed = connectInstructions({
      origin: 'http://localhost:5800', localPort: 5800, deckId: 'renamed', participantId: 'participant-abc12345',
    });
    panel.setConnectCommand(renamed);
    expect(commands()).toEqual([renamed.direct[0].command]);
    card.querySelector<HTMLButtonElement>('.agent-chat-connect-alt button')!.click();
    expect(commands()).toEqual(routeCommands(renamed.socket));

    transport.publish(state({ connection: 'ready', agentName: 'Codex' }));
    expect(card.textContent).toContain('Connect another agent the same way');
  });

  it('shows bridge activity and opens the latest source/import scratchpad', () => {
    const transport = api(state());
    const panel = new AgentPanel({
      api: transport, currentDeckPath: () => 'talk', connectCommand: 'slide-agent connect session',
    });
    transport.publish(state({ connection: 'ready', agentName: 'Codex' }));
    transport.publish(state({
      connection: 'ready', agentName: 'Codex',
      messages: [{ id: 'm1', role: 'assistant', text: 'applied slides: Add interactive chart' }],
      scratchpad: {
        draftId: 'd1', slideCount: 2, sourceUrl: '/draft/source', importedUrl: '/draft/imported',
        comparisonUrl: '/draft/compare', sourceContactSheetUrl: '/draft/source.png',
        importedContactSheetUrl: '/draft/imported.png',
      },
    }));
    expect(panel.element.textContent).toContain('applied slides: Add interactive chart');
    expect(panel.element.textContent).toContain('Scratchpad · 2 slides');
    expect([...document.querySelectorAll<HTMLIFrameElement>('.agent-scratchpad-panel iframe')].at(-1)?.src)
      .toContain('/draft/source?scratchpad=slides');
  });

  it('keeps an old scratchpad closed when the deck is opened, and opens the next new one', () => {
    for (const node of document.querySelectorAll('.agent-scratchpad-panel')) node.remove();
    const transport = api(state());
    const panel = new AgentPanel({
      api: transport, currentDeckPath: () => 'talk', connectCommand: 'slide-agent connect session',
    });
    const draft = (draftId: string) => ({
      draftId, slideCount: 1, sourceUrl: `/draft/${draftId}`, importedUrl: `/draft/${draftId}/imported`,
      comparisonUrl: '', sourceContactSheetUrl: '', importedContactSheetUrl: '',
    });
    const scratchpad = () => document.querySelector<HTMLElement>('.agent-scratchpad-panel')!;
    transport.publish(state({ scratchpad: draft('old') }));
    expect(panel.element.textContent).toContain('Scratchpad · 1 slide');
    expect(scratchpad().hidden).toBe(true);
    transport.publish(state({ scratchpad: draft('old') }));
    expect(scratchpad().hidden).toBe(true);
    transport.publish(state({ scratchpad: draft('new') }));
    expect(scratchpad().hidden).toBe(false);
  });
});
