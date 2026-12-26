// Twelve slider steps double the linear gain. Position zero is silence.
const stepsPerDoubling = 12;
const unity = 88;
export const volumeScale = {
	min: 0,
	max: unity + stepsPerDoubling,
	step: 1,
};

export function volumePosition(gain: number): number {
	return gain > 0 ? Math.max(0, unity + stepsPerDoubling * Math.log2(gain)) : 0;
}

export function volumeGain(position: number): number {
	return position > 0 ? 2 ** ((position - unity) / stepsPerDoubling) : 0;
}

export function volumeLabel(position: number): string {
	const percent = volumeGain(position) * 100;
	return percent.toFixed(percent > 0 && percent < 10 ? 1 : 0) + '%';
}
