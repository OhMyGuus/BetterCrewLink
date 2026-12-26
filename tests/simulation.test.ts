import { expect, it } from 'vitest';
import { checkRoster } from '../scripts/simulation/roster.mjs';
import { planInstances, connectInstances } from '../scripts/simulation/instances.mjs';
import { checkTraffic, checkContinuity, checkSources } from '../scripts/simulation/traffic.mjs';

it('distinguishes lobby recovery from data channel and audio readiness', () => {
	const reports = ['a', 'b'].map((id, i) => ({
		id,
		errors: [],
		disconnects: [],
		peers: [i === 0 ? 'b' : 'a'],
		ready: false,
		routed: false,
		active: 0,
	}));
	const sample = () => checkRoster(reports, 2, [0, 0], [], []);
	expect(sample()).toMatchObject({ roster: true, connected: false });
	for (const report of reports) report.ready = true;
	expect(sample()).toMatchObject({ roster: true, connected: true });
	reports[1].peers = [];
	expect(sample()).toMatchObject({ roster: false, connected: false });
});

it('matches received RTP to the opposite sender even when lobby player IDs repeat', () => {
	const receivers = [
		{ from: 'a', to: 'b', receivedSource: 31, sentSource: 47 },
		{ from: 'b', to: 'a', receivedSource: 47, sentSource: 31 },
	];
	expect(checkSources(receivers)).toBe(true);
	expect(checkSources(receivers.slice(0, 1))).toBe(false);
	expect(checkSources([{ ...receivers[0], receivedSource: undefined }, receivers[1]])).toBe(false);
	expect(() => checkSources([{ ...receivers[0], receivedSource: 84 }, receivers[1]])).toThrow('Unexpected RTP sender');
});

it('allows a new connection only for the players that actually reconnected', () => {
	const pair = { from: 'a', to: 'b' };
	const before = new Map([['1', pair]]);
	const replacement = new Map([['2', pair]]);
	checkContinuity(before, before, ['a', 'b', 'c']);
	checkContinuity(before, replacement, ['a', 'new-b']);
	checkContinuity(before, replacement, ['new-a', 'b']);
	expect(() => checkContinuity(before, replacement, ['a', 'b', 'new-c'])).toThrow('Unrelated WebRTC');
});

it('distributes full lobbies without changing player identities or dropping links', async () => {
	const plan = planInstances(2, 15);
	expect(plan.length).toBeGreaterThan(2);
	expect(plan.every(({ count }) => count <= 5)).toBe(true);
	const clients = connectInstances(
		plan.map(({ room, first, count }) => ({
			count,
			call: async (method: string, indexes: number[]) =>
				indexes.map((index) => {
					expect(index).toBeLessThan(count);
					return [room, first + index, method];
				}),
		}))
	);
	expect(await clients.all('report')).toEqual(
		Array.from({ length: 30 }, (_, i) => [Math.floor(i / 15), i % 15, 'report'])
	);
	expect(await clients.invoke(0, 'start')).toEqual([[0, 0, 'start']]);
	expect(await clients.invoke(14, 'interrupt')).toEqual([[0, 14, 'interrupt']]);
	expect(await clients.invoke(15, 'start')).toEqual([[1, 0, 'start']]);
	expect(await clients.invoke(29, 'interrupt')).toEqual([[1, 14, 'interrupt']]);
});

it('keeps partially filled instances in their own room', () => {
	expect(planInstances(4, 15)).toHaveLength(20);
	expect(planInstances(4, 15, 5)).toHaveLength(12);
	expect(planInstances(2, 7, 5)).toEqual([
		{ room: 0, first: 0, count: 5 },
		{ room: 0, first: 5, count: 2 },
		{ room: 1, first: 0, count: 5 },
		{ room: 1, first: 5, count: 2 },
	]);
	for (const count of [0, 1.5, NaN, 16]) expect(() => planInstances(2, 15, count)).toThrow();
	expect(planInstances(2, 15, 15)).toHaveLength(2);
});

it('requires advancing audio on every requested route across distinct measurements', () => {
	const a = { key: '0/1/1', kind: 'relay', packets: 10, missing: 1 };
	const b = { ...a, key: '1/1/1' };
	const first = checkTraffic(undefined, [a, b], 2, true);
	expect(first.passed).toBe(false);
	const later = { ...a, packets: 20, missing: 3 };
	const next = { ...b, packets: 30 };
	expect(checkTraffic(first.current, [later, b], 2, true).passed).toBe(false);
	expect(checkTraffic(first.current, [later, { ...b, missing: 4 }], 2, true)).toMatchObject({
		passed: false,
		advancing: 1,
		received: 10,
		lost: 5,
	});
	expect(checkTraffic(first.current, [later, { ...next, key: '1/1/2' }], 2, true).passed).toBe(false);
	expect(checkTraffic(first.current, [later, { ...next, kind: null }], 2, true).passed).toBe(false);
	expect(checkTraffic(first.current, [later, later], 2, true).passed).toBe(false);
	expect(() => checkTraffic(first.current, [later, next], 2, false)).toThrow('Unexpected WebRTC route');
	expect(() => checkTraffic(first.current, [later, { ...next, kind: 'host' }], 2, true)).toThrow(
		'Unexpected WebRTC route'
	);
	expect(checkTraffic(first.current, [next, later], 2, true)).toMatchObject({
		passed: true,
		advancing: 2,
		received: 30,
		lost: 2,
		routes: { relay: 2 },
	});
});
