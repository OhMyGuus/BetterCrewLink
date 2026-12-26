import { expect, it } from 'vitest';
import { meetingSize } from '../src/renderer/views/meetingSize';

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
