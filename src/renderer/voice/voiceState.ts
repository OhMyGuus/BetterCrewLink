import { GameState, type AmongUsState, type ClientBoolMap } from '../../common/AmongUsState';
export function resolveVoiceHost(state: Pick<AmongUsState, 'hostId' | 'isHost' | 'clientId'>, serverHostId: number) {
	return {
		serverHostId,
		parsedHostId: state.hostId > 0 ? state.hostId : serverHostId,
		isHost: state.hostId > 0 ? state.isHost : serverHostId === state.clientId,
	};
}
export function announcedDeaths(
	state: Pick<AmongUsState, 'gameState' | 'players'>,
	previous: ClientBoolMap
): ClientBoolMap {
	switch (state.gameState) {
		case GameState.MENU:
		case GameState.LOBBY:
			return {};
		case GameState.TASKS:
			return previous;
		default: {
			const updated = { ...previous };
			for (const player of state.players ?? []) updated[player.clientId] = player.isDead || player.disconnected;
			return updated;
		}
	}
}
