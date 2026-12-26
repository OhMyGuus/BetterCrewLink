// WaveShaper clamps its input to [-1, 1]. Reserve headroom for the summed voices.
const headroom = 8;
const knee = 0.875;
const samplesPerUnit = 512;

function limit(sample: number): number {
	const excess = Math.abs(sample) - knee;
	if (excess <= 0) return sample;
	const span = 1 - knee;
	return Math.sign(sample) * (knee + (span * excess) / (span + excess));
}

const curve = Float32Array.from({ length: 2 * headroom * samplesPerUnit + 1 }, (_, index) =>
	limit(index / samplesPerUnit - headroom)
);

export function connectMixLimiter(mix: GainNode): WaveShaperNode {
	const limiter = mix.context.createWaveShaper();
	limiter.curve = curve;
	mix.gain.value = 1 / headroom;
	mix.connect(limiter);
	return limiter;
}
