import { AmongUsState, GameState, Player } from '../../common/AmongUsState';
import { ISettings, ILobbySettings } from '../../common/ISettings';
import { AmongUsMaps, CameraLocation, MapType, onUpperDeck } from '../../common/AmongusMap';
import { audioObstacle } from '../../common/ColliderMap';
import { ghostVoiceAllowed, globalImpostorVoice, ventFilterEnabled } from '../../common/voiceRules';

export interface MuffleSetting {
	type: BiquadFilterType;
	frequency: number;
	q: number;
}

export interface VoiceAudioInput {
	state: AmongUsState;
	settings: ISettings;
	activeLobbySettings: ILobbySettings;
	me: Player;
	other: Player;
	maxDistance: number;
	impostorRadioClientId: number;
	inGracePeriod: boolean;
}

/**
 * `null` on an effect field means "leave the node as it is"; `false` means "ensure disconnected".
 */
export interface VoiceAudioResult {
	gain: number;
	panPosition: [number, number] | null;
	muffle: MuffleSetting | false | null;
	reverb: boolean | null;
}

function distance(panPos: [number, number]): number {
	return Math.sqrt(panPos[0] * panPos[0] + panPos[1] * panPos[1]);
}

export function calculateVoiceAudio(input: VoiceAudioInput): VoiceAudioResult {
	const { state, settings, activeLobbySettings, me, other, maxDistance, impostorRadioClientId, inGracePeriod } = input;

	const result: VoiceAudioResult = {
		gain: 0,
		panPosition: null,
		muffle: null,
		reverb: null,
	};

	if (me.disconnected || other.disconnected || other.isDummy) {
		return result;
	}

	if (activeLobbySettings.externalVoiceChat) {
		if (state.gameState === GameState.LOBBY) return result;
		if (state.gameState === GameState.DISCUSSION && !(me.isDead && other.isDead)) return result;
		if (state.gameState === GameState.TASKS && me.isDead && other.isDead) return result;
	}

	let panPos: [number, number] = [other.x - me.x, other.y - me.y];
	let endGain: number;
	let wallCheckEnabled = false;
	let skipDistanceCheck = false;
	let muffleEnabled = false;
	let behindDoor = false;
	const onImpostorRadio =
		activeLobbySettings.impostorRadioEnabled &&
		other.isImpostor &&
		!other.isDead &&
		impostorRadioClientId !== -1 &&
		other.clientId === impostorRadioClientId;

	switch (state.gameState) {
		case GameState.MENU:
			return result;

		case GameState.LOBBY:
			endGain = 1;
			break;

		case GameState.TASKS: {
			if (!ghostVoiceAllowed(activeLobbySettings, me, other)) return result;
			endGain = 1;

			const globalGhostVoice = activeLobbySettings.meetingGhostOnly
				? activeLobbySettings.ghostsCanTalkIngame
				: activeLobbySettings.globalGhostVoice;
			if (globalGhostVoice && me.isDead && other.isDead) {
				skipDistanceCheck = true;
			} else if (activeLobbySettings.meetingGhostOnly && !inGracePeriod) {
				return result;
			}
			if (!me.isDead && activeLobbySettings.commsSabotage && state.comsSabotaged && !me.isImpostor) {
				endGain = 0;
			}

			if (
				!(onImpostorRadio && me.isImpostor) &&
				other.inVent &&
				!(activeLobbySettings.hearImpostorsInVents || (activeLobbySettings.impostersHearImpostersInvent && me.inVent))
			) {
				endGain = 0;
			}
			wallCheckEnabled = activeLobbySettings.wallsBlockAudio && !me.isDead;
			if (onImpostorRadio && me.isImpostor) {
				skipDistanceCheck = true;
				muffleEnabled = true;
				result.muffle = { type: 'highpass', frequency: 1000, q: 10 };
			} else if (onImpostorRadio && !me.isDead && activeLobbySettings.impostorRadioPrivate) {
				endGain = 0;
			} else if (globalImpostorVoice(activeLobbySettings, me, other, state.comsSabotaged)) {
				skipDistanceCheck = true;
			}

			if (endGain && !me.isDead && other.isDead && me.isImpostor && activeLobbySettings.haunting) {
				result.reverb = true;
				wallCheckEnabled = false;
				endGain = settings.ghostVolumeAsImpostor / 100;
			}
			break;
		}

		case GameState.DISCUSSION:
			panPos = [0, 0];
			endGain = 1;
			if (!me.isDead && other.isDead) {
				endGain = 0;
			}
			break;

		case GameState.UNKNOWN:
		default:
			endGain = 0;
			break;
	}

	result.reverb ??= false;

	if (activeLobbySettings.deadOnly) {
		panPos = [0, 0];
		if (!me.isDead || !other.isDead) {
			endGain = 0;
		}
	}

	if (
		!skipDistanceCheck &&
		!activeLobbySettings.deadOnly &&
		state.gameState !== GameState.DISCUSSION &&
		(me.bugged || other.bugged || !Number.isFinite(panPos[0]) || !Number.isFinite(panPos[1]))
	) {
		return result;
	}

	// Camera selection belongs to the player who supplied the game state.
	let isOnCamera = me.isLocal && state.currentCamera !== CameraLocation.NONE;
	const crossDeck =
		state.gameState === GameState.TASKS &&
		state.map === MapType.SUBMERGED &&
		!activeLobbySettings.deadOnly &&
		onUpperDeck(me) !== onUpperDeck(other);
	if (!skipDistanceCheck && (crossDeck || distance(panPos) > maxDistance)) {
		if (!activeLobbySettings.hearThroughCameras || state.gameState !== GameState.TASKS) {
			return result;
		}

		const cameras = AmongUsMaps[state.map]?.cameras;
		if (!cameras || !isOnCamera) return result;
		const candidates =
			state.map === MapType.THE_SKELD && state.currentCamera === CameraLocation.Skeld
				? Object.values(cameras)
				: [cameras[state.currentCamera]];
		let closest = Infinity;
		for (const camera of candidates) {
			if (!camera) continue;
			if (state.map === MapType.SUBMERGED && (state.comsSabotaged || onUpperDeck(camera) !== onUpperDeck(other)))
				continue;
			const relative: [number, number] = [other.x - camera.x, other.y - camera.y];
			const cameraDistance = distance(relative);
			if (cameraDistance < closest) {
				closest = cameraDistance;
				panPos = relative;
			}
		}
		if (!Number.isFinite(closest) || closest > maxDistance) return result;
	} else {
		if (!skipDistanceCheck && wallCheckEnabled) {
			const obstacle = audioObstacle(me, other, state.map, state.closedDoors);
			if (obstacle === 'wall' || (obstacle === 'door' && !activeLobbySettings.muffleClosedDoors)) return result;
			behindDoor = obstacle === 'door';
		}
		isOnCamera = false;
	}

	const inVentMuffle = ventFilterEnabled(activeLobbySettings, me, other);
	const cameraMuffle = isOnCamera && activeLobbySettings.cameraFilter !== false;
	if (!muffleEnabled && (inVentMuffle || cameraMuffle || behindDoor) && state.gameState === GameState.TASKS) {
		result.muffle = {
			type: 'lowpass',
			frequency: cameraMuffle ? 2300 : 2000,
			q: cameraMuffle ? -15 : 20,
		};
		if (endGain === 1) endGain = cameraMuffle ? 0.8 : 0.5;
	} else if (!muffleEnabled) {
		result.muffle = false;
	}

	if (!settings.enableSpatialAudio || skipDistanceCheck) {
		panPos = [0, 0];
	}

	result.panPosition = panPos;
	result.gain = endGain;
	return result;
}
