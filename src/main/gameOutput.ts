import { GameState, type AmongUsState } from '../common/AmongUsState';
import { IpcOverlayMessages, IpcRendererMessages } from '../common/ipc-messages';
import type { GameHistory } from './gameTransition';

export interface GameOutput {
	opened(): void;
	closed(state: AmongUsState): void;
	publish(frame: GameHistory): void;
	colors(palette: string[][]): void;
}

export function ipcGameOutput(send: Electron.WebContents['send']): GameOutput {
	const stateChanged = (state: AmongUsState) => send(IpcRendererMessages.NOTIFY_GAME_STATE_CHANGED, state);
	return {
		opened: () => send(IpcRendererMessages.NOTIFY_GAME_OPENED, true),
		closed(state) {
			stateChanged(state);
			send(IpcRendererMessages.NOTIFY_GAME_OPENED, false);
		},
		publish({ phase, state }) {
			if (phase !== GameState.MENU || state.oldGameState !== GameState.MENU) stateChanged(state);
		},
		colors: (palette) => send(IpcOverlayMessages.NOTIFY_PLAYERCOLORS_CHANGED, palette),
	};
}
