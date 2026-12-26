import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { GameState, type Player, type AmongUsState } from '../src/common/AmongUsState';
import { CameraLocation, MapType } from '../src/common/AmongusMap';
import type { ILobbySettings, ISettings } from '../src/common/ISettings';
import { decodeMobileFrame, encodeMobileFrame } from '../src/common/protocol/mobileFrame';
import { acceptsSignal, isPeerSignal } from '../src/common/protocol/peerSignal';
import { readLobbySettings } from '../src/common/readLobbySettings';
import { menuState } from '../src/main/gameState';
import { calculateVoiceAudio } from '../src/renderer/voice/spatialAudio';
import { defaultLobbySettings, type VoiceSnapshot } from '../src/renderer/voice/types';
import { initialPhase, nextPhase } from '../src/renderer/voice/voicePhase';
import { announcedDeaths, resolveVoiceHost } from '../src/renderer/voice/voiceState';
import { VoicePublisher } from '../src/renderer/voice/voicePublisher';

function session(): AmongUsState {
	const speaker = {
		id: 2,
		clientId: 11,
		name: 'Crew',
		x: 1,
		y: 0,
		isLocal: false,
		isImpostor: false,
		isDead: false,
		inVent: false,
		disconnected: false,
		isDummy: false,
		bugged: false,
		objectPtr: 32,
		friendCode: 'private',
	} as Player;
	const me = { ...speaker, id: 1, clientId: 10, name: 'Me', x: 0 };
	return {
		...menuState(),
		gameState: GameState.TASKS,
		players: [me, speaker],
		lobbyCode: 'ABCD',
		hostId: 10,
		clientId: 10,
		isHost: true,
		map: MapType.POLUS,
		currentCamera: CameraLocation.NONE,
	};
}

it('publishes only public fields and rejects ambiguous or incomplete versioned frames', () => {
	const frame = encodeMobileFrame(session(), defaultLobbySettings);
	const player = frame.gameState.players[0];
	expect(player).not.toHaveProperty('friendCode');
	expect(player).not.toHaveProperty('objectPtr');
	expect(decodeMobileFrame(frame, 'ABCD')).toEqual(frame);
	expect(decodeMobileFrame(frame, 'EFGH')).toBeUndefined();
	expect(decodeMobileFrame({ ...frame, protocolVersion: 2 }, 'ABCD')).toBeUndefined();
	expect(decodeMobileFrame({ ...frame, lobbySettings: null }, 'ABCD')).toBeUndefined();
	for (const x of [undefined, '1', Infinity, NaN, null]) {
		const gameState = { ...frame.gameState, players: [{ ...player, x }] };
		expect(decodeMobileFrame({ ...frame, gameState }, 'ABCD')).toBeUndefined();
	}
	const legacy = decodeMobileFrame(
		{ gameState: { lobbyCode: 'ABCD', players: [{ name: 'Crew', friendCode: 'private' }] } },
		'ABCD'
	);
	expect(legacy?.gameState.players).toEqual([{ name: 'Crew' }]);
	expect(
		readLobbySettings({ ventFilter: 'wrong', maxDistance: -1, unknown: true, haunting: 42 }, defaultLobbySettings)
	).toEqual(defaultLobbySettings);
});

it('rejects invalid ICE, duplicate offers, stale negotiations and peer messages carrying control fields', () => {
	const offer = { type: 'offer', sdp: 'sdp', connectionId: 'current' } as const;
	const context = {
		offer: offer.sdp,
		connectionId: offer.connectionId,
		peer: { initiator: true, connectionState: 'connected' },
		localId: 'a',
		remoteId: 'b',
	};
	expect(acceptsSignal(offer, context)).toBe(false);
	const pending = { ...context, peer: { initiator: true, connectionState: 'new', awaitingRelayPair: false } };
	const retry = { ...offer, connectionId: 'retry' };
	expect(acceptsSignal(retry, pending)).toBe(false);
	pending.peer.awaitingRelayPair = true;
	expect(acceptsSignal(retry, pending)).toBe(true);
	expect(acceptsSignal(offer, pending)).toBe(false);
	expect(acceptsSignal({ ...offer, connectionId: 'next' }, context)).toBe(true);
	expect(acceptsSignal({ type: 'candidate', candidate: { candidate: 'ice' }, connectionId: 'old' }, context)).toBe(
		false
	);
	expect(isPeerSignal({ type: 'candidate', candidate: { candidate: 'ice', sdpMid: null } })).toBe(true);
	for (const bad of [
		{ ...offer, gameState: {} },
		{ ...offer, mobileHostInfo: {} },
		{ ...offer, sdp: '' },
		{ type: 'candidate', candidate: { candidate: 'ice', sdpMLineIndex: -1 } },
	])
		expect(isPeerSignal(bad)).toBe(false);
});

it('does not renew grace on repeated frames or disclose deaths during tasks', () => {
	const rules = { meetingGhostOnly: true, gracePeriod: 3 };
	const lobby = nextPhase(initialPhase(), GameState.LOBBY, rules, 1);
	const first = nextPhase(lobby, GameState.TASKS, rules, 50);
	expect(first.gracePeriodEndsAt).toBe(3050);
	expect(nextPhase(first, GameState.TASKS, rules, 4000)).toBe(first);
	expect(nextPhase(first, GameState.TASKS, { ...rules, meetingGhostOnly: false }, 100).gracePeriodEndsAt).toBe(0);
	const meeting = nextPhase(first, GameState.DISCUSSION, rules, 5000);
	expect(nextPhase(meeting, GameState.TASKS, rules, 6000).gracePeriodEndsAt).toBe(9000);
	const state = session();
	state.players[1].isDead = true;
	expect(announcedDeaths(state, {})).toEqual({});
	expect(announcedDeaths({ ...state, gameState: GameState.DISCUSSION }, {})).toEqual({ 10: false, 11: true });
	expect(resolveVoiceHost(state, 11)).toMatchObject({ isHost: true, parsedHostId: 10 });
	expect(resolveVoiceHost({ ...state, hostId: 0 }, 11)).toMatchObject({ isHost: false, parsedHostId: 11 });
});

it('deduplicates OBS per target without suppressing mobile heartbeats or reconnects', () => {
	const signalTo = vi.fn();
	const publisher = new VoicePublisher({ signalTo, isMobileRunning: true });
	const state = session();
	const snapshot = {
		playerSocketIds: {},
		socketClients: {},
		otherTalking: {},
		otherDead: {},
		talking: false,
	} as VoiceSnapshot;
	const publish = (target: string) =>
		publisher.publish(state, state.players[0], defaultLobbySettings, snapshot, [], target);
	publish('123456789');
	state.players[1].x++;
	publish('123456789');
	publish('987654321');
	publisher.reset();
	publish('987654321');
	expect(signalTo.mock.calls.map(([target]) => target)).toEqual([
		'ABCD_mobile',
		'123456789',
		'ABCD_mobile',
		'ABCD_mobile',
		'987654321',
		'ABCD_mobile',
		'987654321',
	]);
	expect(signalTo.mock.calls[0][1].gameState.players[1].x).toBe(1);
	expect(signalTo.mock.calls[2][1].gameState.players[1].x).toBe(2);
});

const mobile = resolve(process.env.BCL_MOBILE_REPO ?? '../BCL-Mobile');
const server = resolve(process.env.BCL_SERVER_REPO ?? '../BCL-Server');
const integration = it.skipIf(!existsSync(mobile) || !existsSync(server));

integration('keeps independently built protocol copies in sync', () => {
	execFileSync(process.execPath, ['scripts/sync-protocol.mjs']);
});

integration('replays the same positions and permissions through desktop, server and mobile', async () => {
	const loadModule = (path: string) => import(/* @vite-ignore */ path.replaceAll('\\', '/'));
	const relay: typeof decodeMobileFrame = (await loadModule(resolve(server, 'src/protocol/mobileFrame.ts')))
		.decodeMobileFrame;
	const mobileAudio: typeof calculateVoiceAudio = (await loadModule(resolve(mobile, 'src/app/voice/spatialAudio.ts')))
		.calculateVoiceAudio;
	const readHostFrame: (value: unknown, code: string) => { gameState: AmongUsState; lobbySettings: ILobbySettings } = (
		await loadModule(resolve(mobile, 'src/app/voice/readHostFrame.ts'))
	).readHostFrame;
	const state = session();
	const [me, other] = state.players;
	const rules = { ...defaultLobbySettings, commsSabotage: true, maxDistance: 5 };
	const replay = (gain: number, radio = -1, inGracePeriod = false) => {
		const shared = {
			settings: { enableSpatialAudio: true } as ISettings,
			maxDistance: 5,
			impostorRadioClientId: radio,
			inGracePeriod,
		};
		const result = calculateVoiceAudio({ ...shared, state, me, other, activeLobbySettings: rules });
		expect(result.gain).toBe(gain);
		const sent = encodeMobileFrame(state, rules);
		for (const protocolVersion of [undefined, 1]) {
			const frame = relay(JSON.parse(JSON.stringify({ ...sent, protocolVersion })), state.lobbyCode);
			const received = readHostFrame(frame, state.lobbyCode);
			const [listener, speaker] = received.gameState.players;
			expect(
				mobileAudio({
					...shared,
					state: received.gameState,
					me: listener,
					other: speaker,
					activeLobbySettings: received.lobbySettings,
				})
			).toEqual(result);
		}
	};
	replay(1);
	state.comsSabotaged = true;
	replay(0);
	state.comsSabotaged = false;
	rules.meetingGhostOnly = true;
	replay(0);
	replay(1, -1, true);
	rules.meetingGhostOnly = false;
	other.x = 30;
	replay(0);
	other.y = -15.7;
	state.currentCamera = CameraLocation.East;
	rules.hearThroughCameras = true;
	replay(0);
	me.isLocal = true;
	replay(0.8);
	state.currentCamera = CameraLocation.NONE;
	me.isImpostor = other.isImpostor = true;
	rules.impostorRadioEnabled = rules.impostorRadioPrivate = true;
	replay(1, other.clientId);
	me.isImpostor = false;
	other.x = 1;
	other.y = 0;
	replay(0, other.clientId);
	state.gameState = GameState.DISCUSSION;
	replay(1);
	other.isDead = true;
	replay(0);
	state.gameState = GameState.LOBBY;
	other.isDead = false;
	replay(1);
});
