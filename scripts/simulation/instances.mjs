import assert from 'node:assert/strict';

// Each Electron instance shares one network service across its renderers.
const defaultGroupSize = 5;
const fullRoomGroupSize = 3;

export function planInstances(
	lobbies,
	players,
	limit = lobbies === 4 && players === 15 ? fullRoomGroupSize : defaultGroupSize
) {
	assert(Number.isInteger(limit) && limit >= 1 && limit <= 15, 'Expected 1 to 15 players per Electron instance');
	const groups = [];
	for (let room = 0; room < lobbies; room++) {
		for (let first = 0; first < players; first += limit)
			groups.push({ room, first, count: Math.min(limit, players - first) });
	}
	return groups;
}

export function connectInstances(instances) {
	const batches = instances.map(({ count, call }) => ({
		call,
		indexes: Array.from({ length: count }, (_, index) => index),
	}));
	const clients = batches.flatMap(({ call, indexes }) => indexes.map((index) => (method) => call(method, [index])));
	return {
		all: async (method) => (await Promise.all(batches.map(({ call, indexes }) => call(method, indexes)))).flat(),
		invoke: (index, method) => clients[index](method),
	};
}
