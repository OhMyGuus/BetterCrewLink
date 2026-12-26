import { expect, it } from 'vitest';
import { GameState, type Player } from '../src/common/AmongUsState';
import { MapType, CameraLocation } from '../src/common/AmongusMap';
import type { ISettings } from '../src/common/ISettings';
import { defaultVoiceRules, voiceRuleOptions } from '../src/common/voiceRules';
import { menuState } from '../src/main/gameState';
import { calculateVoiceAudio, type VoiceAudioInput } from '../src/renderer/voice/spatialAudio';
import { defaultLobbySettings } from '../src/renderer/voice/types';

function pair(): VoiceAudioInput {
	const player = { x: 0, y: 0, isDead: false, isImpostor: false, inVent: false } as Player;
	return {
		state: { ...menuState(), gameState: GameState.TASKS, map: MapType.FUNGLE },
		me: { ...player, isLocal: true },
		other: { ...player, x: 1, clientId: 7 },
		settings: { enableSpatialAudio: true, ghostVolumeAsImpostor: 60 } as ISettings,
		activeLobbySettings: { ...defaultLobbySettings },
		maxDistance: 5,
		impostorRadioClientId: -1,
		inGracePeriod: false,
	};
}

const participants = [
	{ isDead: false, isImpostor: false },
	{ isDead: false, isImpostor: true },
	{ isDead: true, isImpostor: false },
	{ isDead: true, isImpostor: true },
];

it.each(participants)('preserves legacy host defaults for listener %o', (listener) => {
	const input = pair();
	Object.assign(input.me, listener);
	for (const key of Object.keys(defaultVoiceRules)) delete input.activeLobbySettings[key];
	for (const haunting of [false, true]) {
		input.activeLobbySettings.haunting = haunting;
		for (const speaker of participants) {
			Object.assign(input.other, speaker);
			const ghostGain = listener.isImpostor && haunting ? 0.6 : 0;
			const expected = !listener.isDead && speaker.isDead ? ghostGain : 1;
			expect(calculateVoiceAudio(input).gain).toBe(expected);
		}
	}
});

it.each([true, false])('intersects role and life status for both ghosts (impostor listener %s)', (impostor) => {
	const input = pair();
	input.me.isDead = input.other.isDead = true;
	input.me.isImpostor = impostor;
	input.other.isImpostor = !impostor;
	input.other.x = 50;
	const rules = input.activeLobbySettings;
	rules.globalGhostVoice = true;
	const hear = impostor ? 'impostorGhostHear' : 'crewGhostHear';
	const talk = impostor ? 'crewGhostTalk' : 'impostorGhostTalk';
	for (const source of voiceRuleOptions[hear]) {
		for (const target of voiceRuleOptions[talk]) {
			rules[hear] = source;
			rules[talk] = target;
			const canHear = source === 'all' || source === (impostor ? 'crew' : 'impostors');
			const canTalk = target === 'all' || target === (impostor ? 'impostors' : 'crew');
			expect(calculateVoiceAudio(input).gain).toBe(canHear && canTalk ? 1 : 0);
		}
	}
	rules[hear] = rules[talk] = 'all';
	rules.ghostHearStatus = 'living';
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.ghostHearStatus = 'dead';
	rules.ghostTalkStatus = 'living';
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.ghostTalkStatus = 'dead';
	expect(calculateVoiceAudio(input).gain).toBe(1);
	rules.externalVoiceChat = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('requires explicit permission to speak to living crew and respects higher priority mutes', () => {
	const input = pair();
	input.other.isDead = true;
	const rules = input.activeLobbySettings;
	rules.haunting = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.ghostTalkStatus = 'living';
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, reverb: false });
	rules.ghostTalkStatus = 'all';
	rules.commsSabotage = input.state.comsSabotaged = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.state.comsSabotaged = false;
	for (const key of ['deadOnly', 'meetingGhostOnly'] as const) {
		rules[key] = true;
		expect(calculateVoiceAudio(input).gain).toBe(0);
		rules[key] = false;
	}
	input.me.isImpostor = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.6, reverb: true });
	rules.ghostTalkStatus = 'dead';
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.ghostTalkStatus = 'all';
	input.state.gameState = GameState.DISCUSSION;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it('limits global team voice to living impostors and keeps radio and vent restrictions independent', () => {
	const input = pair();
	const rules = input.activeLobbySettings;
	input.me.isImpostor = input.other.isImpostor = true;
	input.other.x = 20;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.impostorChannel = 'globalExceptComms';
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [0, 0] });
	input.state.comsSabotaged = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.other.x = 1;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, panPosition: [1, 0] });
	input.other.x = 20;
	rules.impostorChannel = 'global';
	expect(calculateVoiceAudio(input).gain).toBe(1);
	input.me.isDead = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	input.me.isDead = false;
	input.other.inVent = true;
	expect(calculateVoiceAudio(input).gain).toBe(0);
	rules.impostorRadioEnabled = rules.impostorRadioPrivate = true;
	input.impostorRadioClientId = input.other.clientId;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, muffle: { type: 'highpass' } });
	input.me.isImpostor = input.other.inVent = false;
	input.other.x = 1;
	expect(calculateVoiceAudio(input).gain).toBe(0);
});

it.each([
	['all', 0.5, 0.5],
	['inside', 0.5, 1],
	['outside', 1, 0.5],
	['off', 1, 1],
] as const)('filters vents for the selected listeners (%s)', (mode, inside, outside) => {
	const input = pair();
	input.activeLobbySettings.ventFilter = mode;
	input.activeLobbySettings.hearImpostorsInVents = true;
	input.me.inVent = true;
	expect(calculateVoiceAudio(input).gain).toBe(inside);
	input.me.inVent = false;
	input.other.inVent = true;
	expect(calculateVoiceAudio(input).gain).toBe(outside);
});

it('disables camera filtering without disabling positional sound or vent filters', () => {
	const input = pair();
	input.state.map = MapType.POLUS;
	input.state.currentCamera = CameraLocation.East;
	input.activeLobbySettings.hearThroughCameras = true;
	input.activeLobbySettings.cameraFilter = false;
	input.other.x = 30;
	input.other.y = -15.7;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 1, muffle: false, panPosition: [1, 0] });
	input.me.inVent = true;
	expect(calculateVoiceAudio(input)).toMatchObject({ gain: 0.5, muffle: { frequency: 2000 } });
});
