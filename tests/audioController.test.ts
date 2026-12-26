import { afterEach, expect, it, vi } from 'vitest';
import { GameState, type Player } from '../src/common/AmongUsState';
import type { ISettings } from '../src/common/ISettings';
import { menuState } from '../src/main/gameState';
import { defaultLobbySettings } from '../src/renderer/voice/types';

vi.mock('../src/renderer/lib/electron-bridge', () => ({ ipcRenderer: { on: vi.fn(), off: vi.fn() } }));
vi.mock('../src/renderer/settings/SettingsStore', () => ({ default: { store: { microphone: 'default' } } }));
vi.mock('../src/renderer/lib/vad', () => ({ default: () => ({ options: {}, init: vi.fn(), destroy: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

function node() {
	const param = { setValueAtTime: vi.fn() };
	return {
		connect: vi.fn(),
		disconnect: vi.fn(),
		gain: { value: 0, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
		positionX: param,
		positionY: param,
		positionZ: param,
		context: { currentTime: 0, createWaveShaper: vi.fn() },
	};
}

async function startAudio() {
	const track = { enabled: true, stop: vi.fn() };
	const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
	const gains: ReturnType<typeof node>[] = [];
	const pans: ReturnType<typeof node>[] = [];
	const createConvolver = vi.fn(node);
	const limiter = { ...node(), curve: null as Float32Array | null };
	vi.stubGlobal('window', { location: { origin: 'http://localhost' } });
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
	vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(4) }));
	vi.stubGlobal(
		'Audio',
		class {
			pause = vi.fn();
			load = vi.fn();
			remove = vi.fn();
			removeAttribute = vi.fn();
		}
	);
	vi.stubGlobal(
		'AudioContext',
		class {
			createGain() {
				const gain = node();
				gain.context.createWaveShaper.mockReturnValue(limiter);
				gains.push(gain);
				return gain;
			}
			createConvolver = createConvolver;
			createWaveShaper = () => limiter;
			createMediaStreamSource = node;
			createPanner() {
				const pan = node();
				pans.push(pan);
				return pan;
			}
			createBiquadFilter = node;
			async setSinkId() {}
			async resume() {}
			async close() {}
			async decodeAudioData() {
				return {};
			}
		}
	);
	const { AudioController } = await import('../src/renderer/voice/AudioController');
	const audio = new AudioController();
	await audio.start();
	await Promise.resolve();
	return { audio, track, stream, gains, pans, createConvolver, limiter };
}

it('preserves ordinary stereo levels and limits summed peaks at the output', async () => {
	const { audio, gains, limiter } = await startAudio();
	expect(gains[0].connect).toHaveBeenCalledWith(limiter);
	const curve = limiter.curve!;
	const sample = (value: number) => curve[Math.round(((1 + value * gains[0].gain.value) * (curve.length - 1)) / 2)];
	for (const value of [-0.75, -0.5, 0, 0.5, 0.75]) expect(sample(value)).toBe(value);
	for (const value of [1, 2, 4]) {
		expect(sample(value)).toBeLessThan(1);
		expect(sample(value)).toBeGreaterThan(sample(value / 2));
		expect(sample(-value)).toBe(-sample(value));
	}
	audio.stop();
	expect(limiter.disconnect).toHaveBeenCalledOnce();
});

it('cancels a pending fade-in even before the first audio sample changes', async () => {
	const { audio, stream, gains } = await startAudio();
	audio.addPeer('voice', stream as unknown as MediaStream);
	const gain = gains[1].gain;
	audio.setPeerGain('voice', 1);
	audio.setPeerGain('voice', 1);
	audio.silenceAllPeers();
	expect(gain.cancelScheduledValues).toHaveBeenCalledTimes(2);
	expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 0.02);
	audio.stop();
});

it('updates positional automation only for moving axes in a 15-player lobby', async () => {
	const { audio, stream, pans } = await startAudio();
	const state = { ...menuState(), gameState: GameState.TASKS };
	const settings = { enableSpatialAudio: true } as ISettings;
	const me = { x: 0, y: 0 } as Player;
	const others = Array.from({ length: 14 }, (_, index) => ({ x: index % 2 ? 1 : -1, y: 0 }) as Player);
	others.forEach((_, i) => audio.addPeer(String(i), stream as unknown as MediaStream));
	const tick = () =>
		others.forEach((player, i) =>
			audio.applyVoiceAudio(String(i), state, settings, defaultLobbySettings, me, player, -1, false)
		);
	tick();
	const writes = () => pans.reduce((sum, pan) => sum + pan.positionX.setValueAtTime.mock.calls.length, 0);
	const initial = writes();
	for (let i = 0; i < 100; i++) tick();
	expect(writes()).toBe(initial);
	others[2].x += 0.1;
	tick();
	expect(writes()).toBe(initial + 1);
	audio.stop();
});

it('keeps phase and manual mutes independent even during radio transmission', async () => {
	const { audio, track } = await startAudio();
	expect(track.enabled).toBe(true);
	audio.setPhaseMuted(true);
	audio.setRadioTransmitting(true);
	expect(track.enabled).toBe(false);
	audio.toggleMute();
	audio.setPhaseMuted(false);
	expect(track.enabled).toBe(false);
	audio.toggleMute();
	expect(track.enabled).toBe(true);
	audio.stop();
});

it('shares ghost reverb across peers while retaining separate gain and leaving normal voices dry', async () => {
	const { audio, stream, gains, createConvolver } = await startAudio();
	const state = { ...menuState(), gameState: GameState.TASKS };
	const me = { x: 0, y: 0, isImpostor: true } as Player;
	const apply = (id: string, dead: boolean) =>
		audio.applyVoiceAudio(
			id,
			state,
			{ ghostVolumeAsImpostor: 60 } as ISettings,
			{ ...defaultLobbySettings, haunting: true },
			me,
			{ x: 1, y: 0, isDead: dead } as Player,
			-1,
			false
		);
	for (const id of ['a', 'b', 'c']) audio.addPeer(id, stream as unknown as MediaStream);
	expect(apply('a', true)).toBe(0.6);
	expect(apply('b', true)).toBe(0.6);
	expect(apply('c', false)).toBe(1);
	expect(createConvolver).toHaveBeenCalledTimes(1);
	const effect = createConvolver.mock.results[0].value;
	expect(effect.connect).toHaveBeenCalledWith(gains[0]);
	expect(gains[1].connect).toHaveBeenLastCalledWith(effect);
	expect(gains[2].connect).toHaveBeenLastCalledWith(effect);
	expect(gains[3].connect).toHaveBeenLastCalledWith(gains[0]);
	audio.removePeer('a');
	expect(effect.disconnect).not.toHaveBeenCalled();
	expect(apply('b', false)).toBe(1);
	expect(gains[2].connect).toHaveBeenLastCalledWith(gains[0]);
	audio.stop();
	expect(effect.disconnect).toHaveBeenCalled();
});
