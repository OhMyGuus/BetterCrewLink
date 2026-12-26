import { expect, it } from 'vitest';
import { volumeGain, volumeLabel, volumePosition, volumeScale } from '../src/renderer/settings/volumeScale';

it.each([0, 0.01, 0.1, 0.5, 0.84, 1, 1.26, 2])('round-trips saved gain %f', (gain) => {
	expect(volumeGain(volumePosition(gain))).toBeCloseTo(gain, 10);
});

it('keeps silence, unity and maximum selectable with evenly spaced gain ratios', () => {
	expect(volumeLabel(volumeScale.min)).toBe('0%');
	expect(volumeLabel(volumeScale.max)).toBe('200%');
	expect(volumeLabel(volumePosition(1))).toBe('100%');
	expect(volumePosition(1) % volumeScale.step).toBe(0);
	for (let i = 1; i < volumeScale.max; i++) {
		expect(volumeGain(i + 1) / volumeGain(i)).toBeCloseTo(volumeGain(2) / volumeGain(1), 10);
	}
});
