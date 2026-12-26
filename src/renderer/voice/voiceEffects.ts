import { GameState, type Player } from '../../common/AmongUsState';
import type { PeerAudioNodes } from './types';

const sweepSeconds = 0.032;
const maxSemitones = 5;
const controlCycleSeconds = 0.125;
const taps = 2;
const semitonesPerOctave = 12;

type EffectPeer = Pick<PeerAudioNodes, 'gain' | 'muffle' | 'reverbConnected' | 'muffleConnected'>;

/** Only apply the host's effect while the game reports an alternate outfit. */
export function disguiseStrength(phase: GameState, speaker: Player, strength: number): number {
	return phase === GameState.TASKS &&
		!speaker.isDead &&
		!speaker.disconnected &&
		Number.isInteger(speaker.shiftedColor) &&
		speaker.shiftedColor >= 0 &&
		strength > 0 &&
		strength <= 100
		? strength
		: 0;
}

/** One stereo pitch shifter for all disguised voices on the receiver. */
class DisguiseBus {
	readonly input: GainNode;
	private readonly control: AudioBufferSourceNode;
	private readonly splitter: ChannelSplitterNode;
	private readonly outputs: GainNode[] = [];
	private strength = 0;

	constructor(destination: AudioNode) {
		const context = destination.context;
		this.input = context.createGain();
		this.control = context.createBufferSource();
		this.splitter = context.createChannelSplitter(taps * 2);
		const frames = Math.round(context.sampleRate * controlCycleSeconds);
		const buffer = context.createBuffer(taps * 2, frames, context.sampleRate);
		this.control.buffer = buffer;
		this.control.loop = true;
		this.control.connect(this.splitter);

		for (let tap = 0; tap < taps; tap++) {
			const delay = context.createDelay(sweepSeconds);
			const volume = context.createGain();
			this.outputs.push(volume);
			volume.gain.value = 0;
			this.input.connect(delay);
			delay.connect(volume);
			volume.connect(destination);
			const offset = tap * 2;
			this.splitter.connect(delay.delayTime, offset);
			this.splitter.connect(volume.gain, offset + 1);
			const ramp = buffer.getChannelData(offset);
			const window = buffer.getChannelData(offset + 1);
			// Each read head resets at zero gain. The two windows sum to unity.
			for (let i = 0; i < frames; i++) {
				const phase = (i / frames + tap / taps) % 1;
				ramp[i] = phase * sweepSeconds;
				window[i] = Math.sin(Math.PI * phase) ** 2;
			}
		}
	}

	setStrength(value: number): void {
		if (value === this.strength) return;
		const pitchRatio = 2 ** (-(value / 100) * (maxSemitones / semitonesPerOctave));
		const rate = ((1 - pitchRatio) * controlCycleSeconds) / sweepSeconds;
		if (this.strength === 0) {
			this.control.playbackRate.value = rate;
			this.control.start();
		} else {
			this.control.playbackRate.setTargetAtTime(rate, this.input.context.currentTime, 0.02);
		}
		this.strength = value;
	}

	close(): void {
		this.control.stop();
		this.control.disconnect();
		this.splitter.disconnect();
		this.input.disconnect();
		for (const output of this.outputs) output.disconnect();
	}
}

/** Routes each peer to one output, retaining the shared shifter only while needed. */
export class VoiceEffects {
	private readonly disguised = new Set<EffectPeer>();
	private bus?: DisguiseBus;

	remove(peer: EffectPeer): void {
		if (this.disguised.delete(peer) && !this.disguised.size) {
			this.bus?.close();
			this.bus = undefined;
		}
	}

	route(
		peer: EffectPeer,
		destination: AudioNode,
		reverb: ConvolverNode | undefined,
		muffle: boolean,
		strength: number
	): void {
		const disguise = !reverb && strength > 0;
		const useReverb = !!reverb;
		if (disguise && this.bus) this.bus.setStrength(strength);
		if (peer.reverbConnected === useReverb && peer.muffleConnected === muffle && this.disguised.has(peer) === disguise)
			return;

		peer.gain.disconnect();
		peer.muffle.disconnect();
		try {
			if (disguise) {
				if (!this.bus) {
					this.bus = new DisguiseBus(destination);
					this.bus.setStrength(strength);
				}
				this.disguised.add(peer);
			} else {
				this.remove(peer);
			}
			const output = disguise && this.bus ? this.bus.input : (reverb ?? destination);
			if (muffle) peer.gain.connect(peer.muffle);
			(muffle ? peer.muffle : peer.gain).connect(output);
			peer.reverbConnected = useReverb;
			peer.muffleConnected = muffle;
		} catch (error) {
			console.warn('Failed to route voice effects', error);
			this.remove(peer);
			peer.reverbConnected = false;
			peer.muffleConnected = false;
			peer.gain.disconnect();
			peer.gain.connect(destination);
		}
	}
}
