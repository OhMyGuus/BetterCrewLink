import { it, expect } from 'vitest';
import { GameState } from '../src/common/AmongUsState';
import { defaultLobbySettings } from '../src/renderer/voice/types';
import { voiceRange } from '../src/renderer/voice/voiceRange';

const vision = { ...defaultLobbySettings, visionHearing: true, visionMultiplier: 1 };
it.each([true, false])('matches the live radius for either role (%s)', (impostor) => {
	for (const radius of [0.2, 0.5, 2, 5.32, 10]) {
		expect(voiceRange(vision, GameState.TASKS, radius, impostor)).toEqual({ distance: radius, exact: true });
		expect(voiceRange({ ...vision, visionMultiplier: 0.75 }, GameState.TASKS, radius, impostor).distance).toBeCloseTo(
			radius * 0.75
		);
	}
});
it('keeps existing lobby settings, unavailable reads and meetings predictable', () => {
	const legacy = { ...vision, visionMultiplier: 0 };
	expect(voiceRange(legacy, GameState.TASKS, 2, false).distance).toBe(2.5);
	expect(voiceRange(legacy, GameState.TASKS, 2, true).distance).toBe(5.32);
	expect(voiceRange(defaultLobbySettings, GameState.TASKS, 2, false).distance).toBe(5.32);
	for (const bad of [-1, 0, NaN, Infinity])
		expect(voiceRange(vision, GameState.TASKS, bad, false)).toEqual({ distance: 1, exact: false });
	expect(voiceRange(vision, GameState.DISCUSSION, 0.2, false)).toEqual({ distance: 5.32, exact: false });
});
