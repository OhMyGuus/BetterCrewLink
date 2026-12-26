import { it, expect } from 'vitest';
import { relativePoint, placementStyle } from '../src/renderer/views/overlayPlacement';

it('fits the whole overlay inside the viewport after dragging and resizing', () => {
	const p = relativePoint(700, 300, 1000, 600, 300, 200);
	expect(p).toEqual({ x: 1, y: 0.75 });
	expect(placementStyle(p)).toMatchObject({ left: '100%', top: '75%', transform: 'translate(-100%, -75%)' });
	expect(relativePoint(-60, 800, 400, 200, 120, 40)).toEqual({ x: 0, y: 1 });
	expect(relativePoint(80, 40, 200, 100, 300, 120)).toEqual({ x: 0, y: 0 });
});
