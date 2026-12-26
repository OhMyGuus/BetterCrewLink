import assert from 'node:assert/strict';

export function summarize(reports, players) {
	const rooms = [];
	for (let start = 0; start < reports.length; start += players) {
		const group = reports.slice(start, start + players);
		const states = {};
		for (const { states: values } of group) for (const value of values) states[value] = (states[value] ?? 0) + 1;
		rooms.push({
			lobby: rooms.length + 1,
			active: group.reduce((count, r) => count + r.active, 0),
			expected: players * (players - 1),
			maxClientDelayMs: Math.max(...group.map((r) => r.maxDelayMs)),
			states,
		});
	}
	return rooms;
}

export function checkRoster(reports, players, expected, reset, previous) {
	const ids = reports.map((r) => r.id);
	for (const [index, r] of reports.entries()) {
		assert.deepEqual(r.errors, [], 'Unexpected audio or connection error for ' + index + ': ' + r.errors.join(', '));
		assert.ok(
			r.disconnects.length <= expected[index],
			'Unexpected disconnect for ' + index + ' (' + r.disconnects.join(', ') + ')'
		);
		if (previous.length && !reset.includes(index)) assert.equal(r.id, previous[index], 'Unrelated socket changed');
		for (const peer of r.peers) {
			const other = ids.indexOf(peer);
			if (other >= 0) assert.equal(Math.floor(other / players), Math.floor(index / players), 'Cross-lobby peer');
		}
	}
	const roster = reports.every(
		(r, i) =>
			r.id &&
			r.disconnects.length === expected[i] &&
			(!reset.includes(i) || r.id !== previous[i]) &&
			r.peers.length === players - 1 &&
			r.peers.every((id) => ids.includes(id))
	);
	return { ids, roster, connected: roster && reports.every((r) => r.ready) };
}
