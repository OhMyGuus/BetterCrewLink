import { expect, it } from 'vitest';
import { GameState, type Player } from '../src/common/AmongUsState';
import { readLobbySettings } from '../src/common/readLobbySettings';
import { defaultLobbySettings } from '../src/renderer/voice/types';
import { canFilterVoices, filteredOut, nextListeningMode } from '../src/renderer/voice/listening';
import { disguiseStrength } from '../src/renderer/voice/voiceEffects';

it('cycles through local listening modes and never enables a blocked voice', () => {
	const crew = { isDead: false };
	const ghost = { isDead: true };
	expect(nextListeningMode('all')).toBe('living');
	expect(nextListeningMode('living')).toBe('ghosts');
	expect(nextListeningMode('ghosts')).toBe('all');
	expect([crew, ghost].map((p) => filteredOut('all', p))).toEqual([false, false]);
	expect([crew, ghost].map((p) => filteredOut('living', p))).toEqual([false, true]);
	expect([crew, ghost].map((p) => filteredOut('ghosts', p))).toEqual([true, false]);
});

it('limits local voice filters to connected ghosts in tasks or meetings', () => {
	const me = { isDead: true, disconnected: false };
	for (const phase of [GameState.TASKS, GameState.DISCUSSION]) {
		expect(canFilterVoices(phase, me)).toBe(true);
		expect(canFilterVoices(phase, { ...me, isDead: false })).toBe(false);
		expect(canFilterVoices(phase, { ...me, disconnected: true })).toBe(false);
		expect(canFilterVoices(phase, undefined)).toBe(false);
	}
	for (const phase of [GameState.LOBBY, GameState.MENU, GameState.UNKNOWN]) {
		expect(canFilterVoices(phase, me)).toBe(false);
	}
});

it('accepts a bounded opt-in disguise level and resets invalid or missing host values', () => {
	const read = (voiceDisguise: unknown) => readLobbySettings({ voiceDisguise }, defaultLobbySettings).voiceDisguise;
	expect(read(100)).toBe(100);
	expect(read(35)).toBe(35);
	for (const level of [0, -5, 101, Infinity, NaN, true, '70', undefined]) expect(read(level)).toBe(0);
});

it('applies pitch changes only to living, connected players with an active alternate outfit', () => {
	const speaker = { isDead: false, disconnected: false, shiftedColor: 0 } as Player;
	const active = (partial: Partial<Player>) => disguiseStrength(GameState.TASKS, { ...speaker, ...partial }, 65);
	expect(active({})).toBe(65);
	expect(active({ isDead: true })).toBe(0);
	expect(active({ disconnected: true })).toBe(0);
	expect(active({ shiftedColor: -1 })).toBe(0);
	expect(active({ shiftedColor: NaN })).toBe(0);
	expect(disguiseStrength(GameState.DISCUSSION, speaker, 65)).toBe(0);
	expect(disguiseStrength(GameState.TASKS, speaker, 0)).toBe(0);
});
