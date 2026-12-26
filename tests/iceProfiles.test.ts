import { it, expect } from 'vitest';
import { validBook, iceServers, chooseIce } from '../src/common/iceProfiles';
const stun = { name: 'Main', urls: ['stun:stun.example.org:3478'], username: '', credential: '' };
const relay = {
	name: 'Relay',
	urls: ['turn:turn.example.org:3478?transport=udp', 'turns:turn.example.org:5349?transport=tcp'],
	username: 'example',
	credential: 'test',
};
it('creates separate STUN and TURN entries without copying credentials to STUN', () => {
	const mixed = { ...relay, urls: [...stun.urls, ...relay.urls] };
	expect(validBook({ selected: mixed.name, profiles: [mixed] })).toBe(true);
	expect(iceServers(mixed)).toEqual([
		{ urls: stun.urls[0] },
		...relay.urls.map((urls) => ({ urls, username: relay.username, credential: relay.credential })),
	]);
});
it('requires valid endpoints, unique names, complete credentials and an existing selection', () => {
	for (const urls of [
		[],
		['http://a.example'],
		['turn:example.org:70000'],
		['turn:user@example.org'],
		['turns:example.org?transport=udp'],
		['stun:bad host'],
		['turn:example.org:0'],
	]) {
		expect(validBook({ selected: 'Relay', profiles: [{ ...relay, urls }] })).toBe(false);
	}
	for (const profiles of [
		[stun, stun],
		[{ ...relay, credential: '' }],
		[{ ...stun, name: '' }],
		[{ ...stun, urls: ['turn:a.example'] }],
		[],
	])
		expect(validBook({ selected: 'Main', profiles })).toBe(false);
});
it('respects mandatory server relay and NAT fix without discarding the user choice otherwise', () => {
	const own = iceServers(stun);
	const server = { iceServers: iceServers(relay) };
	const forced = { ...server, iceTransportPolicy: 'relay' as const };
	expect(chooseIce(forced, own, false)).toEqual(forced);
	expect(chooseIce(server, own, false)).toEqual({ iceServers: own, iceTransportPolicy: 'all' });
	expect(chooseIce(server, own, true)).toEqual(forced);
	expect(chooseIce(server, undefined, false)).toEqual(server);
	expect(chooseIce(server, iceServers(relay), true)).toEqual(forced);
});
