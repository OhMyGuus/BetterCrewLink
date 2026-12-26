import { expect, it } from 'vitest';
import { GameState, type Player } from '../src/common/AmongUsState';
import { AmongUsMaps, MapType, CameraLocation, submergedTabs } from '../src/common/AmongusMap';
import type { ISettings } from '../src/common/ISettings';
import { menuState } from '../src/main/gameState';
import { calculateVoiceAudio, type VoiceAudioInput } from '../src/renderer/voice/spatialAudio';
import { defaultLobbySettings, lobbySettingsChanged } from '../src/renderer/voice/types';

it('distinguishes lobby changes from copies sent with local settings', () => {
	const copy = structuredClone(defaultLobbySettings);
	expect(lobbySettingsChanged(null, copy)).toBe(true);
	expect(lobbySettingsChanged(defaultLobbySettings, copy)).toBe(false);
	for (const [key, value] of Object.entries(copy)) {
		const changed = typeof value === 'boolean' ? !value : typeof value === 'number' ? value + 1 : value + 'x';
		expect(lobbySettingsChanged(defaultLobbySettings, { ...copy, [key]: changed }), key).toBe(true);
	}
});

function nearby(): VoiceAudioInput {
	return {
		state: { ...menuState(), gameState: GameState.TASKS, map: MapType.FUNGLE },
		me: { x: 0, y: 0, isLocal: true } as Player,
		other: { x: 1, y: 0 } as Player,
		settings: { enableSpatialAudio: true } as ISettings,
		activeLobbySettings: { ...defaultLobbySettings, commsSabotage: true },
		maxDistance: 5,
		impostorRadioClientId: -1,
		inGracePeriod: false,
	};
}

it('routes private radio over distance without exposing it to nearby living crew', () => {
	const input = nearby();
	input.me.isImpostor = true;
	input.other.isImpostor = true;
	input.other.clientId = input.impostorRadioClientId = 8;
	input.activeLobbySettings.impostorRadioEnabled = true;
	input.activeLobbySettings.impostorRadioPrivate = true;
	input.other.x = 25;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [0, 0] });
	input.me.isImpostor = false;
	input.other.x = 1;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.activeLobbySettings.impostorRadioPrivate = false;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [1, 0] });
});

it('keeps private radio available in vents without sharing nearby conversations', () => {
	const input = nearby();
	input.other.isImpostor = input.me.isImpostor = input.other.inVent = true;
	input.other.clientId = input.impostorRadioClientId = 5;
	input.activeLobbySettings.impostorRadioEnabled = input.activeLobbySettings.impostorRadioPrivate = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, muffle: { type: 'highpass' } });
	input.me.isImpostor = false;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.impostorRadioClientId = -1;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('separates Submerged decks even at extended hearing range', () => {
	const input = nearby();
	input.state.map = MapType.SUBMERGED;
	input.me.y = 14;
	input.other.y = -34.119;
	input.maxDistance = 60;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.state.gameState = GameState.DISCUSSION;
	expect(calculateVoiceAudio(input).gain).toBe(1);
});

it.each(submergedTabs)('routes only the selected working Submerged camera %i', (tab) => {
	const input = nearby();
	input.state.map = MapType.SUBMERGED;
	input.state.currentCamera = tab;
	input.activeLobbySettings.hearThroughCameras = true;
	Object.assign(input.me, { x: -3.0261, y: -34.8552 });
	Object.assign(input.other, AmongUsMaps[MapType.SUBMERGED].cameras[tab]);
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.8, panPosition: [0, 0] });
	input.state.comsSabotaged = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.state.comsSabotaged = false;
	input.me.isLocal = false;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.me.isLocal = true;
	input.state.currentCamera = CameraLocation.Skeld;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('isolates the selected Submerged deck even when a distant camera has a large hearing radius', () => {
	const input = nearby();
	input.state.map = MapType.SUBMERGED;
	input.state.currentCamera = CameraLocation.SubmergedLowerLobby;
	input.activeLobbySettings.hearThroughCameras = true;
	input.maxDistance = 60;
	input.me.y = -34;
	input.other.y = 12;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.state.currentCamera = CameraLocation.SubmergedUpperLobby;
	expect(calculateVoiceAudio(input).gain).toBe(0.8);
});

it('restores nearby voices during discussion and after repairs', () => {
	const input = nearby();
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [1, 0] });
	input.state.comsSabotaged = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.state.gameState = GameState.DISCUSSION;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [0, 0] });
	input.state.gameState = GameState.TASKS;
	input.state.comsSabotaged = false;
	expect(calculateVoiceAudio(input).gain).toBe(1);
});

it.each(['me', 'other'] as const)('does not place two invalid positions together (%s)', (participant) => {
	const input = nearby();
	input.me.x = input.other.x = 9999;
	input[participant].bugged = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('ignores a stale camera during a map change', () => {
	const input = nearby();
	input.other.x = 20;
	input.state.currentCamera = CameraLocation.East;
	input.activeLobbySettings.hearThroughCameras = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('preserves working cameras and distance checks', () => {
	const input = nearby();
	input.other.x = 29;
	input.other.y = -15.7;
	input.state.map = MapType.POLUS;
	input.state.currentCamera = CameraLocation.East;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.activeLobbySettings.hearThroughCameras = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.8, panPosition: [0, 0] });
	input.me.isLocal = false;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('preserves the direction of voices near a camera', () => {
	const input = nearby();
	input.state.map = MapType.POLUS;
	input.state.currentCamera = CameraLocation.East;
	input.activeLobbySettings.hearThroughCameras = true;
	input.other.x = 30;
	input.other.y = -15.7;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.8, panPosition: [1, 0] });
	input.other.x = 28;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.8, panPosition: [-1, 0] });
	input.other.x = 35;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('keeps ghost audio private when meetings are the only allowed voice channel', () => {
	const input = nearby();
	input.other.isDead = true;
	input.me.isImpostor = true;
	input.activeLobbySettings.meetingGhostOnly = true;
	input.activeLobbySettings.haunting = true;
	input.settings.ghostVolumeAsImpostor = 75;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('lets the host muffle closed doors without making walls transparent', () => {
	const input = nearby();
	input.state.map = MapType.MIRA_HQ;
	input.activeLobbySettings.wallsBlockAudio = true;
	input.me.x = input.other.x = 6;
	input.me.y = 2.8;
	input.other.y = 3.1;
	expect(calculateVoiceAudio(input).gain).toBe(1);
	input.state.closedDoors = [0];
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.activeLobbySettings.muffleClosedDoors = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.5, muffle: { type: 'lowpass' } });
	input.state.closedDoors = [];
	input.other.x = 3;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it.each([
	[GameState.LOBBY, false, false, 0],
	[GameState.TASKS, false, false, 1],
	[GameState.TASKS, true, false, 1],
	[GameState.TASKS, true, true, 0],
	[GameState.DISCUSSION, false, false, 0],
	[GameState.DISCUSSION, true, false, 0],
	[GameState.DISCUSSION, false, true, 0],
	[GameState.DISCUSSION, true, true, 1],
] as const)('supplements external chat in phase %i with dead flags %s and %s', (phase, listener, speaker, gain) => {
	const input = nearby();
	input.activeLobbySettings.externalVoiceChat = true;
	input.state.gameState = phase;
	input.me.isDead = listener;
	input.other.isDead = speaker;
	expect(calculateVoiceAudio(input).gain).toBe(gain);
});

it('keeps global ghost voice opt-in during normal tasks', () => {
	const input = nearby();
	input.me.isDead = input.other.isDead = true;
	input.other.x = 30;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.activeLobbySettings.globalGhostVoice = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [0, 0] });
	input.me.isDead = false;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});
