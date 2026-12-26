import { GameState } from '../../common/AmongUsState';
import type { ILobbySettings } from '../../common/ISettings';

export function voiceRange(settings: ILobbySettings, phase: GameState, radius: number, impostor: boolean) {
	const factor = settings.visionMultiplier;
	if (settings.visionHearing && Number.isFinite(factor) && factor >= 0.25 && factor <= 3) {
		if (phase !== GameState.TASKS) return { distance: settings.maxDistance, exact: false };
		if (!Number.isFinite(radius) || radius <= 0) return { distance: 1, exact: false };
		return { distance: radius * factor, exact: true };
	}
	const value = settings.visionHearing && !impostor ? radius + 0.5 : settings.maxDistance;
	return { distance: Number.isFinite(value) && value > 0.6 ? value : 1, exact: false };
}
