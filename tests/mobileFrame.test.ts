import { it, expect } from 'vitest';
import type { AmongUsState } from '../src/common/AmongUsState';
import { encodeMobileFrame as mobileFrame } from '../src/common/protocol/mobileFrame';
import { defaultLobbySettings } from '../src/renderer/voice/types';

it('shares positions and rules without account, memory or extension fields', () => {
	const players = Array.from({ length: 15 }, (_, id) => ({
		id,
		x: id,
		y: -1,
		ptr: 123,
		taskPtr: 1,
		objectPtr: 234,
		friendCode: 'private',
		playerUid: 'private',
		playerIdentifier: 'private',
		internal: 'private',
	}));
	const state = { lobbyCode: 'ABCDEF', players, internal: 'private' } as unknown as AmongUsState;
	const settings = { ...defaultLobbySettings, internal: 'private' };
	const frame = mobileFrame(state, settings);
	expect(frame.gameState.players).toHaveLength(15);
	expect(frame.gameState.players[14]).toMatchObject({ id: 14, x: 14, y: -1 });
	expect(frame.lobbySettings).toEqual(defaultLobbySettings);
	expect(JSON.stringify(frame)).not.toMatch(/private|[Pp]tr/);
	expect(players[0].ptr).toBe(123);
});
