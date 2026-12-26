import { expect, it } from 'vitest';
import { meetingGeometry, meetingSize } from '../src/renderer/views/meetingSize';

it('keeps meeting highlights centered within the game viewport on ultrawide displays', () => {
	const standard = meetingSize(2560, 1440, false);
	expect(standard.width).toBeCloseTo(2560 / 1.192);
	expect(meetingSize(5120, 1440, false)).toEqual(standard);
});

it.each([
	[0, 0],
	[800, 600],
	[1280, 720],
	[5120, 1440],
])('fits both tablets inside %i by %i', (w, h) => {
	for (const legacy of [true, false]) {
		const { width, height } = meetingSize(w, h, legacy);
		expect(height).toBeLessThanOrEqual(h);
		expect(width).toBeLessThanOrEqual(w);
		expect(width).toBeCloseTo(height * (legacy ? 854 / 579 : 1.72));
	}
});

it.each([true, false])('keeps auto aligned to the game and honors manual layouts with legacy=%s', (legacy) => {
	const viewport = [1920, 1080] as const;
	const geometry = meetingGeometry(...viewport, legacy, 'auto');
	expect(geometry).toEqual(meetingGeometry(...viewport, !legacy, legacy ? 'classic' : 'standard'));
	expect(geometry).toMatchObject(meetingSize(...viewport, legacy));
});
it.each([
	['classic', 2],
	['standard', 3],
	['aleLudu', 4],
] as const)('fits the expected columns for %s', (layout, columns) => {
	const { slot } = meetingGeometry(1920, 1080, false, layout);
	const width = [slot.width, slot.marginLeft, slot.marginRight].reduce((sum, value) => sum + parseFloat(value), 0);
	expect(Math.floor(100 / width)).toBe(columns);
});
it('keeps AleLudu highlights inside the centered game viewport', () => {
	const geometry = meetingGeometry(5120, 1440, true, 'aleLudu');
	expect(geometry).toEqual(meetingGeometry(2560, 1440, false, 'aleLudu'));
	expect(geometry.tablet).toEqual({ width: '76%', height: '56%', left: '12.5%', top: '19%' });
});
