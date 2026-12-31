/**
 * Decoupled shell commands. Any module can open shell surfaces without prop drilling:
 *   import { shellCommands } from '../shell/shellEvents';
 *   shellCommands.startTour('galaxy-gen');
 *   shellCommands.openSupport({ subject: 'Galaxy map froze' });
 */
export type CampaignManagerCommandTab = 'saves' | 'checkpoints' | 'multiplayer';

export type ShellCommand =
  | { type: 'start-tour'; tourId: string }
  | { type: 'open-support'; subject?: string }
  | { type: 'open-auth' }
  | { type: 'set-cinema'; value: boolean }
  | { type: 'open-campaign-manager'; tab?: CampaignManagerCommandTab }
  | { type: 'open-codex'; tab?: string }
  | { type: 'open-new-game' };

const EVENT = 'zk:shell-command';

export function dispatchShellCommand(cmd: ShellCommand): void {
  window.dispatchEvent(new CustomEvent<ShellCommand>(EVENT, { detail: cmd }));
}

export function onShellCommand(handler: (cmd: ShellCommand) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<ShellCommand>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

export const shellCommands = {
  startTour: (tourId: string) => dispatchShellCommand({ type: 'start-tour', tourId }),
  openSupport: (subject?: string) => dispatchShellCommand({ type: 'open-support', subject }),
  openAuth: () => dispatchShellCommand({ type: 'open-auth' }),
  setCinema: (value: boolean) => dispatchShellCommand({ type: 'set-cinema', value }),
  openCampaignManager: (tab?: CampaignManagerCommandTab) =>
    dispatchShellCommand({ type: 'open-campaign-manager', tab }),
  openCodex: (tab?: string) => dispatchShellCommand({ type: 'open-codex', tab }),
  openNewGame: () => dispatchShellCommand({ type: 'open-new-game' }),
};
