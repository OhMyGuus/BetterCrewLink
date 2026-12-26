import type { AmongUsState, Player } from '../../common/AmongUsState';
import { GameState } from '../../common/AmongUsState';
import type { ILobbySettings } from '../../common/ISettings';
import type { ObsVoiceState } from '../../common/ObsOverlay';
import { encodeMobileFrame } from '../../common/protocol/mobileFrame';
import type { ConnectionController } from './ConnectionController';
import type { VoiceSnapshot } from './types';

function obsFrame(
	state: AmongUsState,
	myPlayer: Player | undefined,
	snapshot: VoiceSnapshot,
	playerColors: string[][]
): ObsVoiceState {
	const { socketClients, playerSocketIds, otherTalking, otherDead, talking } = snapshot;

	return {
		overlayState: {
			gameState: state.gameState,
			players: state.players.map((player) => ({
				id: player.id,
				clientId: player.clientId,
				inVent: player.inVent,
				isDead: player.isDead,
				name: player.name,
				colorId: player.colorId,
				hatId: player.hatId,
				petId: player.petId,
				skinId: player.skinId,
				visorId: player.visorId,
				disconnected: player.disconnected,
				isLocal: player.isLocal,
				shiftedColor: player.shiftedColor,
				bugged: player.bugged,
				realColor: playerColors[player.colorId],
				usingRadio: player.clientId === snapshot.impostorRadioClientId && myPlayer?.isImpostor,
				connected:
					(playerSocketIds[player.clientId] &&
						socketClients[playerSocketIds[player.clientId]]?.clientId === player.clientId) ||
					false,
			})),
		},
		otherTalking,
		otherDead,
		localTalking: talking,
		localIsAlive: !myPlayer?.isDead,
		mod: state.mod,
		oldMeetingHud: state.oldMeetingHud,
	};
}

export class VoicePublisher {
	private lastObs?: { target: string; payload: string };

	constructor(private readonly output: Pick<ConnectionController, 'isMobileRunning' | 'signalTo'>) {}

	reset(): void {
		this.lastObs = undefined;
	}

	publish(
		state: AmongUsState,
		me: Player | undefined,
		settings: ILobbySettings,
		snapshot: VoiceSnapshot,
		playerColors: string[][],
		target?: string
	): void {
		if (!state.players) return;
		if (this.output.isMobileRunning)
			this.output.signalTo(state.lobbyCode + '_mobile', encodeMobileFrame(state, settings));
		if (target?.length !== 9) {
			this.reset();
			return;
		}
		if (
			(state.gameState === GameState.UNKNOWN || state.gameState === GameState.MENU) &&
			state.oldGameState === state.gameState
		)
			return;
		const frame = obsFrame(state, me, snapshot, playerColors);
		const payload = JSON.stringify(frame);
		if (this.lastObs?.target === target && this.lastObs.payload === payload) return;
		this.lastObs = { target, payload };
		this.output.signalTo(target, frame);
	}
}
