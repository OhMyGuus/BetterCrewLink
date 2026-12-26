import { expect, it } from 'vitest';
import { peerConfigError } from '../src/renderer/lib/validateClientPeerConfig';
import type { ClientPeerConfig } from '../src/renderer/voice/types';

const relay = { urls: 'turns:relay.example.org:5349', username: 'name', credential: 'secret' };
const valid = { forceRelayOnly: false, iceServers: [relay] };

it('allows a single URL, multiple ICE URLs, credentials and an empty server list', () => {
	expect(peerConfigError(valid)).toBeUndefined();
	expect(peerConfigError({ ...valid, iceServers: [] })).toBeUndefined();
	expect(
		peerConfigError({
			forceRelayOnly: true,
			iceServers: [{ urls: ['stun:[::1]:3478', 'stun:server.example.org'] }, relay],
		})
	).toBeUndefined();
});

it.each([
	null,
	{},
	{ iceServers: [] },
	{ ...valid, forceRelayOnly: 1 },
	{ ...valid, iceServers: null },
	{ ...valid, iceServers: [null] },
	{ ...valid, iceServers: [{}] },
	{ ...valid, iceServers: [{ urls: 1 }] },
	{ ...valid, iceServers: [{ urls: [] }] },
	{ ...valid, iceServers: [{ urls: ['stun:server.example.org', 'not-an-address'] }] },
	{ ...valid, iceServers: [{ urls: 'https://example.org/' }] },
	{ ...valid, iceServers: [{ ...relay, username: false }] },
	{ ...valid, iceServers: [{ ...relay, credential: 42 }] },
])('rejects invalid peer configuration %# without including credentials', (config) => {
	const error = peerConfigError(config as ClientPeerConfig);
	expect(error).toBeTruthy();
	expect(error).not.toContain(relay.credential);
});
