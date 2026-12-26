import { expect, it } from 'vitest';
import { MapType, onUpperDeck } from '../src/common/AmongusMap';
import { audioObstacle, doorMaps } from '../src/common/ColliderMap';

const map = MapType.SUBMERGED;

it('switches decks when a passenger changes floor', () => {
	const passenger = { x: -6.6, y: -26.5 };
	const neighbour = { x: -6.5, y: -26.4 };
	expect(onUpperDeck({ x: 0, y: -6.19 })).toBe(false);
	expect(onUpperDeck({ x: 0, y: -6.1899 })).toBe(true);
	expect(audioObstacle(passenger, neighbour, map, [])).toBeNull();
	passenger.y += 48.119;
	expect(audioObstacle(passenger, neighbour, map, [])).toBe('wall');
	neighbour.y += 48.119;
	expect(audioObstacle(passenger, neighbour, map, [])).toBeNull();
});

it('separates adjacent western lift shafts on each deck', () => {
	for (const y of [-26.5, 21.619]) {
		expect(audioObstacle({ x: -6.6, y }, { x: -3.64, y }, map, [])).toBe('wall');
	}
});

it('distinguishes every closed gate from the static walls on its deck', () => {
	const paths = Object.entries(doorMaps[map] ?? {});
	expect(paths).toHaveLength(39);
	for (const [id, path] of paths) {
		const [, left, top, direction, end] = path!.split(' ');
		const x = (direction === 'H' ? (+left + +end) / 2 : +left) - 40;
		const y = 40 - (direction === 'V' ? (+top + +end) / 2 : +top);
		const dx = direction === 'V' ? 0.1 : 0;
		const dy = direction === 'H' ? 0.1 : 0;
		const before = { x: x - dx, y: y - dy };
		const after = { x: x + dx, y: y + dy };
		expect(audioObstacle(before, after, map, []), id).toBeNull();
		expect(audioObstacle(before, after, map, [Number(id)]), id).toBe('door');
	}
});
