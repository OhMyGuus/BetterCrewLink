import { GameState } from '../../common/AmongUsState';
import type { ILobbySettings } from '../../common/ISettings';

export interface VoicePhase {
	gameState: GameState;
	gracePeriodEndsAt: number;
}

export function initialPhase(): VoicePhase {
	return { gameState: GameState.UNKNOWN, gracePeriodEndsAt: 0 };
}

export function nextPhase(
	previous: VoicePhase,
	current: GameState,
	rules: Pick<ILobbySettings, 'meetingGhostOnly' | 'gracePeriod'>,
	now: number
): VoicePhase {
	if (current === previous.gameState && (!previous.gracePeriodEndsAt || rules.meetingGhostOnly)) return previous;
	const enteringTasks =
		current === GameState.TASKS &&
		(previous.gameState === GameState.LOBBY || previous.gameState === GameState.DISCUSSION);
	const gracePeriodEndsAt =
		enteringTasks && rules.meetingGhostOnly && rules.gracePeriod > 0 ? now + rules.gracePeriod * 1000 : 0;
	return { gameState: current, gracePeriodEndsAt };
}
