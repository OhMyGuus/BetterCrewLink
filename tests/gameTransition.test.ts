import { expect, it, vi } from 'vitest';
import { GameState, type Player } from '../src/common/AmongUsState';
import { IpcOverlayMessages, IpcRendererMessages } from '../src/common/ipc-messages';
import { ipcGameOutput } from '../src/main/gameOutput';
import { menuState } from '../src/main/gameState';
import { advanceGame, gamePhase, initialHistory, LOCAL_GAME_ID, type CapturedFrame } from '../src/main/gameTransition';

function frame(gameState: GameState, playerListId = 1): CapturedFrame {
	return {
		playerListId,
		hasLocalPlayer: gameState !== GameState.MENU,
		snapshot: {
			...menuState(),
			gameState,
			lobbyCode: 'ABCD',
			lobbyCodeInt: gameState === GameState.MENU ? -1 : 100,
			hostId: 4,
			clientId: 4,
		},
	};
}

it.each([
	[0, 0, false, GameState.MENU],
	[1, 2, false, GameState.LOBBY],
	[1, 4, true, GameState.TASKS],
	[2, 3, false, GameState.DISCUSSION],
	[2, 4, false, GameState.TASKS],
	[3, 4, true, GameState.LOBBY],
] as const)('maps network state %i and meeting %i with free play %s', (network, meeting, freePlay, expected) => {
	expect(gamePhase(network, meeting, freePlay)).toBe(expected);
});

it('waits for a fresh player list and a local player, then exposes lobby identity and light changes', () => {
	const menu = advanceGame(initialHistory(), frame(GameState.MENU));
	const waiting = advanceGame(menu, frame(GameState.LOBBY));
	expect(waiting.state.gameState).toBe(GameState.MENU);
	const next = frame(GameState.LOBBY, 2);
	const pending = advanceGame(waiting, { ...next, hasLocalPlayer: false });
	expect(pending.state.gameState).toBe(GameState.MENU);
	const lobby = advanceGame(pending, next);
	expect(lobby.state).toMatchObject({
		gameState: GameState.LOBBY,
		oldGameState: GameState.MENU,
		lobbyCode: 'ABCD',
		isHost: true,
		lightRadiusChanged: false,
	});
	const tasks = frame(GameState.TASKS, 2);
	tasks.snapshot.lightRadius = 2.5;
	expect(advanceGame(lobby, tasks).state).toMatchObject({ oldGameState: GameState.LOBBY, lightRadiusChanged: true });
	expect(lobby.state.lightRadius).toBe(1);
});

it('bounds waiting time for a reused player list', () => {
	let state = advanceGame(initialHistory(), frame(GameState.MENU));
	const lobby = frame(GameState.LOBBY);
	for (let i = 0; i < 20; i++) state = advanceGame(state, lobby);
	expect(state.state.gameState).toBe(GameState.MENU);
	expect(advanceGame(state, lobby).state.gameState).toBe(GameState.LOBBY);
});

it('keeps the derived local game code when the host is missing in a later frame', () => {
	const local = frame(GameState.TASKS);
	local.snapshot.lobbyCodeInt = LOCAL_GAME_ID;
	local.snapshot.players = [{ clientId: 4, nameHash: 100007 } as Player];
	const joined = advanceGame(initialHistory(), local);
	expect(joined.state.lobbyCode).toBe('8');
	const missing = { ...local, snapshot: { ...local.snapshot, players: [] } };
	expect(advanceGame(joined, missing).state.lobbyCode).toBe('8');
});

it('publishes live frames, suppresses repeated menus and clears the UI before closing', () => {
	const send = vi.fn<Electron.WebContents['send']>();
	const output = ipcGameOutput(send);
	const menu = advanceGame(initialHistory(), frame(GameState.MENU));
	const tasks = advanceGame(menu, frame(GameState.TASKS));
	output.opened();
	output.publish(menu);
	output.publish(advanceGame(menu, frame(GameState.MENU)));
	output.publish(tasks);
	output.colors([['red', 'black']]);
	output.closed(menuState());
	expect(send.mock.calls).toEqual([
		[IpcRendererMessages.NOTIFY_GAME_OPENED, true],
		[IpcRendererMessages.NOTIFY_GAME_STATE_CHANGED, menu.state],
		[IpcRendererMessages.NOTIFY_GAME_STATE_CHANGED, tasks.state],
		[IpcOverlayMessages.NOTIFY_PLAYERCOLORS_CHANGED, [['red', 'black']]],
		[IpcRendererMessages.NOTIFY_GAME_STATE_CHANGED, menuState()],
		[IpcRendererMessages.NOTIFY_GAME_OPENED, false],
	]);
});
