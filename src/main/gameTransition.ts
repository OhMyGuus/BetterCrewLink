import { GameState, type AmongUsState } from '../common/AmongUsState';
import { menuState } from './gameState';

const LOBBY_WAIT_FRAMES = 20;
export const LOCAL_GAME_ID = 32;
const LOCAL_CODE_MODULUS = 99999;

export interface CapturedFrame {
	snapshot: Omit<AmongUsState, 'oldGameState' | 'lightRadiusChanged' | 'isHost'>;
	playerListId: number;
	hasLocalPlayer: boolean;
}

export interface GameHistory {
	state: AmongUsState;
	phase: GameState;
	code: string;
	playerListId: number;
	waitFrames: number;
}

export function initialHistory(): GameHistory {
	return { state: menuState(), phase: GameState.UNKNOWN, code: '', playerListId: 0, waitFrames: LOBBY_WAIT_FRAMES };
}

export function gamePhase(networkState: number, meetingState: number, freePlay: boolean): GameState {
	if (networkState === 0) return GameState.MENU;
	if (networkState === 3 || (networkState === 1 && !freePlay)) return GameState.LOBBY;
	return meetingState < 4 ? GameState.DISCUSSION : GameState.TASKS;
}

function frameCode(previous: GameHistory, snapshot: CapturedFrame['snapshot']): string {
	if (snapshot.gameState === GameState.MENU) return '';
	if (snapshot.lobbyCodeInt === LOCAL_GAME_ID) {
		const host = snapshot.players.find((player) => player.clientId === snapshot.hostId);
		if (host) return String(host.nameHash % LOCAL_CODE_MODULUS);
	}
	return snapshot.lobbyCodeInt === previous.state.lobbyCodeInt ? previous.code : snapshot.lobbyCode;
}

/** Delays a lobby transition while its player list still belongs to the menu. */
export function advanceGame(previous: GameHistory, frame: CapturedFrame): GameHistory {
	const { snapshot, playerListId, hasLocalPlayer } = frame;
	const waiting =
		previous.phase === GameState.MENU &&
		snapshot.gameState === GameState.LOBBY &&
		previous.waitFrames > 0 &&
		(previous.playerListId === playerListId || !hasLocalPlayer);
	const phase = waiting ? GameState.MENU : snapshot.gameState;
	const code = frameCode(previous, snapshot);
	const lobbyCode = phase === GameState.MENU ? 'MENU' : code || 'MENU';
	return {
		phase,
		code,
		playerListId: waiting ? previous.playerListId : playerListId,
		waitFrames: waiting ? previous.waitFrames - 1 : LOBBY_WAIT_FRAMES,
		state: {
			...snapshot,
			lobbyCode,
			gameState: lobbyCode === 'MENU' ? GameState.MENU : phase,
			oldGameState: previous.phase,
			isHost: snapshot.hostId > 0 && snapshot.hostId === snapshot.clientId,
			lightRadiusChanged: snapshot.lightRadius !== previous.state.lightRadius,
		},
	};
}
