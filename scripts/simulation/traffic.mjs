import assert from 'node:assert/strict';

/** Validate each incoming RTP source against the opposite socket's outgoing audio. */
export function checkSources(routes) {
	const outgoing = new Map(routes.map(({ from, to, sentSource }) => [from + '/' + to, sentSource]));
	let complete = true;
	for (const { from, to, receivedSource, key } of routes) {
		const expected = outgoing.get(to + '/' + from);
		if (!Number.isInteger(expected) || !Number.isInteger(receivedSource)) complete = false;
		else assert.equal(receivedSource, expected, 'Unexpected RTP sender for ' + key);
	}
	return complete;
}

/** Require the same peer connections to deliver additional RTP packets on the requested route. */
export function checkTraffic(before, after, streams, relay) {
	const routes = {};
	const current = new Map();
	let received = 0,
		lost = 0,
		advancing = 0;
	for (const { key, kind, packets, missing, from, to } of after) {
		if (kind == null) continue;
		assert.ok(relay ? kind === 'relay' : ['host', 'srflx', 'prflx'].includes(kind), 'Unexpected WebRTC route: ' + kind);
		if (!Number.isFinite(packets)) continue;
		routes[kind] = (routes[kind] ?? 0) + 1;
		const previous = before?.get(key);
		if (previous) {
			if (packets > previous.packets) advancing++;
			received += Math.max(0, packets - previous.packets);
			lost += Math.max(0, missing - previous.missing);
		}
		current.set(key, { packets, missing, from, to });
	}
	const complete = current.size === streams && after.length === streams;
	return {
		current: complete ? current : undefined,
		passed: complete && advancing === streams,
		routes,
		received,
		lost,
		advancing,
	};
}

/** Uninterrupted players must retain the same WebRTC connections between stages. */
export function checkContinuity(previous, current, ids) {
	const active = new Set(ids);
	for (const [key, { from, to }] of previous) {
		if (!active.has(from) || !active.has(to)) continue;
		const stream = current.get(key);
		assert.ok(stream?.from === from && stream?.to === to, 'Unrelated WebRTC connection restarted: ' + key);
	}
}
