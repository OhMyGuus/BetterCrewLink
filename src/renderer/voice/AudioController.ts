import { Player, AmongUsState } from '../../common/AmongUsState';
import { ISettings, ILobbySettings } from '../../common/ISettings';
import { IpcRendererMessages } from '../../common/ipc-messages';
import { pushToTalkOptions } from '../../common/pushToTalkOptions';
import { ipcRenderer } from '../lib/electron-bridge';
import { TypedEmitter } from '../lib/TypedEmitter';
import VAD from '../lib/vad';
import SettingsStore from '../settings/SettingsStore';
import { calculateVoiceAudio } from './spatialAudio';
import { connectMixLimiter } from './mixLimiter';
import { ExtendedAudioElement, LegacyAudioConstraints, PeerAudioNodes, VadNode } from './types';

interface AudioControllerEvents extends Record<string, unknown[]> {
	talking: [boolean];
	muteStateChanged: [muted: boolean, deafened: boolean];
	peerAudioReady: [peerId: string];
	error: [string];
}

const REVERB_URL = import.meta.env.DEV
	? `${window.location.origin}/sounds/reverb.ogx`
	: 'app://bundle/sounds/reverb.ogx';

const GAIN_RAMP_SECONDS = 0.02;
const PAN_DEPTH = 0.5;

function rampGain(peer: PeerAudioNodes, target: number): void {
	// AudioParam.value can still be at the start of a scheduled fade.
	if (peer.targetGain === target) return;
	const param = peer.gain.gain;
	const current = param.value;
	const now = peer.gain.context.currentTime;
	param.cancelScheduledValues(now);
	param.setValueAtTime(current, now);
	param.linearRampToValueAtTime(target, now + GAIN_RAMP_SECONDS);
	peer.targetGain = target;
}

export class AudioController extends TypedEmitter<AudioControllerEvents> {
	private started = false;
	private startToken = 0;
	private inputStream?: MediaStream;
	private stream?: MediaStream;
	private context?: AudioContext;
	private masterGain?: GainNode;
	private mixLimiter?: WaveShaperNode;
	private masterDestination?: MediaStreamAudioDestinationNode;
	private masterElement?: ExtendedAudioElement;
	private useContextSink = false;
	private microphoneGain?: GainNode;
	private inputSource?: MediaStreamAudioSourceNode;
	private inputDestination?: MediaStreamAudioDestinationNode;
	private audioListener?: VadNode;
	private ghostReverb?: ConvolverNode;
	private peers = new Map<string, PeerAudioNodes>();
	private ipcHandlers: [string, (...args: unknown[]) => void][] = [];

	private pushToTalkMode: number = pushToTalkOptions.VOICE;
	private pushToTalkPressed = false;
	private radioTransmitting = false;
	private phaseMuted = false;
	private mutedState = false;
	private deafenedState = false;
	private maxDistance = 2;
	private exactRange = false;

	get outboundStream(): MediaStream | undefined {
		return this.stream;
	}

	get muted(): boolean {
		return this.mutedState;
	}

	get deafened(): boolean {
		return this.deafenedState;
	}

	get running(): boolean {
		return this.started;
	}

	async start(): Promise<void> {
		if (this.started) return;
		this.started = true;
		const token = ++this.startToken;

		const settings = SettingsStore.store;
		this.pushToTalkMode = settings.pushToTalkMode;

		const context = new AudioContext();
		this.context = context;
		void context.resume().catch(() => {
			/* resumed on first user gesture instead */
		});
		this.createOutputBus(settings.speaker);
		void this.loadConvolverBuffer();

		try {
			await this.createInputChain(settings, token);
		} catch (error) {
			if (token === this.startToken) {
				this.started = false;
				this.teardownGraph();
			}
			throw error;
		}

		if (token !== this.startToken) return;
		if (!this.started) {
			this.teardownInputChain();
			this.teardownGraph();
			return;
		}

		this.applyTrackEnabled();
		this.registerHotkeys();
	}

	async restartInput(): Promise<MediaStreamTrack | undefined> {
		if (!this.started || !this.context) return undefined;
		const token = this.startToken;

		this.teardownInputChain();
		try {
			await this.createInputChain(SettingsStore.store, token);
		} catch {
			return undefined;
		}
		if (token !== this.startToken) return undefined;
		if (!this.started) {
			this.teardownInputChain();
			return undefined;
		}

		this.applyTrackEnabled();
		return this.stream?.getAudioTracks()[0];
	}

	private async createInputChain(settings: ISettings, token: number): Promise<void> {
		const context = this.context;
		if (!context) return;

		const constraints: LegacyAudioConstraints = {
			deviceId: undefined,
			autoGainControl: settings.autoGainControl,
			channelCount: 2,
			echoCancellation: settings.echoCancellation,
			latency: 0,
			noiseSuppression: settings.noiseSuppression,
			googNoiseSuppression: settings.noiseSuppression,
			googEchoCancellation: settings.echoCancellation,
			googTypingNoiseDetection: settings.noiseSuppression,
			sampleRate: settings.oldSampleDebug ? 48000 : undefined,
		};
		if (settings.microphone.toLowerCase() !== 'default') {
			constraints.deviceId = { exact: settings.microphone };
		}

		let inputStream: MediaStream;
		try {
			inputStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: constraints });
		} catch (error) {
			this.emit('error', "Couldn't connect to your microphone:\n" + error);
			throw error;
		}

		if (!this.started || token !== this.startToken) {
			inputStream.getTracks().forEach((track) => track.stop());
			return;
		}

		this.inputStream = inputStream;
		this.stream = inputStream;

		const source = context.createMediaStreamSource(inputStream);
		this.inputSource = source;

		if ((settings.microphoneGainEnabled || settings.micSensitivityEnabled) && !settings.autoGainControl) {
			const microphoneGain = context.createGain();
			const destination = context.createMediaStreamDestination();
			source.connect(microphoneGain);
			microphoneGain.gain.value = settings.microphoneGainEnabled ? settings.microphoneGain / 100 : 1;
			microphoneGain.connect(destination);
			this.microphoneGain = microphoneGain;
			this.inputDestination = destination;
			this.stream = destination.stream;
		}

		const audioListener = VAD(context, source, undefined, {
			onVoiceStart: () => {
				const current = SettingsStore.store;
				if (this.microphoneGain && current.micSensitivityEnabled && !current.autoGainControl) {
					openMicrophoneGate(this.microphoneGain, current.microphoneGainEnabled ? current.microphoneGain / 100 : 1);
				}
				this.emit('talking', true);
			},
			onVoiceStop: () => {
				if (this.microphoneGain && SettingsStore.store.micSensitivityEnabled && !SettingsStore.store.autoGainControl) {
					closeMicrophoneGate(this.microphoneGain);
				}
				this.emit('talking', false);
			},
			noiseCaptureDuration: 0,
			stereo: false,
		}) as VadNode;

		audioListener.options.minNoiseLevel =
			settings.micSensitivityEnabled && !settings.autoGainControl ? settings.micSensitivity : 0.15;
		audioListener.options.maxNoiseLevel = 1;
		audioListener.init();
		this.audioListener = audioListener;
	}

	private teardownInputChain(): void {
		this.audioListener?.destroy();
		this.audioListener = undefined;

		this.inputSource?.disconnect();
		this.inputSource = undefined;

		this.microphoneGain?.disconnect();
		this.microphoneGain = undefined;

		this.inputDestination?.disconnect();
		this.inputDestination = undefined;

		this.inputStream?.getTracks().forEach((track) => track.stop());
		this.inputStream = undefined;
		this.stream = undefined;
	}

	stop(): void {
		this.startToken++;
		if (!this.started) {
			this.removeAllListeners();
			return;
		}
		this.started = false;

		this.unregisterHotkeys();

		for (const peerId of Array.from(this.peers.keys())) {
			this.removePeer(peerId);
		}

		this.teardownInputChain();
		this.teardownGraph();

		this.mutedState = false;
		this.deafenedState = false;
		this.pushToTalkPressed = false;
		this.radioTransmitting = false;
		this.phaseMuted = false;
		this.removeAllListeners();
	}

	private createOutputBus(speaker: string): void {
		const context = this.context;
		if (!context) return;

		const masterGain = context.createGain();
		this.masterGain = masterGain;
		this.mixLimiter = connectMixLimiter(masterGain);

		this.useContextSink = 'setSinkId' in AudioContext.prototype;
		if (this.useContextSink) {
			this.mixLimiter.connect(context.destination);
		} else {
			const masterDestination = context.createMediaStreamDestination();
			this.mixLimiter.connect(masterDestination);
			const element = document.createElement('audio') as ExtendedAudioElement;
			document.body.appendChild(element);
			element.setAttribute('autoplay', '');
			element.srcObject = masterDestination.stream;
			this.masterDestination = masterDestination;
			this.masterElement = element;
		}

		this.setSpeaker(speaker);
	}

	private teardownGraph(): void {
		this.ghostReverb?.disconnect();
		this.ghostReverb = undefined;
		this.masterGain?.disconnect();
		this.masterGain = undefined;
		this.mixLimiter?.disconnect();
		this.mixLimiter = undefined;
		this.masterDestination?.disconnect();
		this.masterDestination = undefined;

		if (this.masterElement) {
			this.teardownAudioElement(this.masterElement);
			this.masterElement = undefined;
		}

		const context = this.context;
		this.context = undefined;
		if (context) {
			context.close().catch(() => {
				/* already closed */
			});
		}
	}

	setSpeaker(deviceId: string): void {
		const sinkId = !deviceId || deviceId.toLowerCase() === 'default' ? '' : deviceId;
		const onError = (error: unknown) => console.warn('Failed to set audio output device', error);

		if (this.useContextSink) {
			const context = this.context as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | undefined;
			context?.setSinkId?.(sinkId).catch(onError);
			return;
		}

		this.masterElement?.setSinkId(sinkId).catch(onError);
	}

	private async loadConvolverBuffer(): Promise<void> {
		const context = this.context;
		if (!context) return;
		try {
			const response = await fetch(REVERB_URL);
			const buffer = await context.decodeAudioData(await response.arrayBuffer());
			if (context !== this.context || !this.masterGain) return;
			const reverb = context.createConvolver();
			reverb.buffer = buffer;
			reverb.connect(this.masterGain);
			this.ghostReverb = reverb;
		} catch (error) {
			console.warn('Failed to load reverb impulse response', error);
		}
	}

	private registerHotkeys(): void {
		const add = (channel: string, handler: (...args: unknown[]) => void) => {
			ipcRenderer.on(channel, handler);
			this.ipcHandlers.push([channel, handler]);
		};

		add(IpcRendererMessages.TOGGLE_DEAFEN, () => this.toggleDeafen());
		add(IpcRendererMessages.TOGGLE_MUTE, () => this.toggleMute());
		add(IpcRendererMessages.PUSH_TO_TALK, (_: unknown, pressing: boolean) => {
			this.pushToTalkPressed = pressing;
			this.applyTrackEnabled();
		});
	}

	private unregisterHotkeys(): void {
		for (const [channel, handler] of this.ipcHandlers) {
			ipcRenderer.off(channel, handler);
		}
		this.ipcHandlers = [];
	}

	private applyTrackEnabled(): void {
		const track = this.inputStream?.getAudioTracks()[0];
		if (!track) return;
		if (this.deafenedState || this.mutedState || this.phaseMuted) {
			track.enabled = false;
			return;
		}
		if (this.radioTransmitting) {
			track.enabled = true;
			return;
		}
		if (this.pushToTalkMode === pushToTalkOptions.PUSH_TO_TALK) {
			track.enabled = this.pushToTalkPressed;
			return;
		}
		track.enabled = this.pushToTalkMode !== pushToTalkOptions.PUSH_TO_MUTE || !this.pushToTalkPressed;
	}

	setPushToTalkMode(mode: number): void {
		this.pushToTalkMode = mode;
		this.applyTrackEnabled();
	}

	setPhaseMuted(muted: boolean): void {
		if (this.phaseMuted === muted) return;
		this.phaseMuted = muted;
		this.applyTrackEnabled();
	}

	setRadioTransmitting(transmitting: boolean): void {
		this.radioTransmitting = transmitting;
		this.applyTrackEnabled();
	}

	toggleMute(): void {
		this.mutedState = !this.mutedState;
		if (this.deafenedState) {
			this.deafenedState = false;
			this.mutedState = false;
		}
		this.applyTrackEnabled();
		this.emit('muteStateChanged', this.mutedState, this.deafenedState);
	}

	toggleDeafen(): void {
		this.deafenedState = !this.deafenedState;
		this.applyTrackEnabled();
		this.emit('muteStateChanged', this.mutedState, this.deafenedState);
	}

	updateMicrophoneSettings(settings: ISettings): void {
		if (!this.microphoneGain?.gain) return;
		if (settings.autoGainControl) return;
		if (!settings.microphoneGainEnabled && !settings.micSensitivityEnabled) return;

		if (!settings.micSensitivityEnabled) {
			this.microphoneGain.gain.value = settings.microphoneGainEnabled ? settings.microphoneGain / 100 : 1;
		}
		if (this.audioListener?.options) {
			this.audioListener.options.minNoiseLevel = settings.micSensitivityEnabled ? settings.micSensitivity : 0.15;
			this.audioListener.init();
		}
	}

	setMaxDistance(maxDistance: number, exact = false): void {
		if (this.maxDistance === maxDistance && this.exactRange === exact) return;
		this.maxDistance = maxDistance;
		this.exactRange = exact;
		for (const peer of this.peers.values()) {
			this.configureRange(peer.pan);
		}
	}

	private configureRange(pan: PannerNode): void {
		// Web Audio measures in 3D while the game radius lies in the XY plane.
		pan.refDistance = this.exactRange ? PAN_DEPTH : 0.1;
		pan.maxDistance = this.exactRange ? Math.hypot(this.maxDistance, PAN_DEPTH) : this.maxDistance;
	}

	hasPeer(peerId: string): boolean {
		return this.peers.has(peerId);
	}

	addPeer(peerId: string, stream: MediaStream): void {
		if (this.peers.get(peerId)?.stream === stream) return;
		this.removePeer(peerId);

		const context = this.context;
		const masterGain = this.masterGain;
		if (!context || !masterGain) return;

		void context.resume().catch(() => {
			/* resumed on first user gesture instead */
		});

		const dummyAudioElement = new Audio();
		dummyAudioElement.srcObject = stream;

		const source = context.createMediaStreamSource(stream);

		const gain = context.createGain();
		gain.gain.value = 0;

		const pan = context.createPanner();
		this.configureRange(pan);
		pan.panningModel = 'equalpower';
		pan.distanceModel = 'linear';
		pan.rolloffFactor = 1;
		pan.positionZ.value = -PAN_DEPTH;

		const muffle = context.createBiquadFilter();
		muffle.type = 'lowpass';

		source.connect(pan);
		pan.connect(gain);
		gain.connect(masterGain);

		this.peers.set(peerId, {
			stream,
			dummyAudioElement,
			gain,
			targetGain: 0,
			positionX: 0,
			positionY: 0,
			pan,
			muffle,
			muffleConnected: false,
			reverbConnected: false,
			source,
		});

		this.emit('peerAudioReady', peerId);
	}

	removePeer(peerId: string): void {
		const peer = this.peers.get(peerId);
		if (!peer) return;
		this.peers.delete(peerId);

		this.teardownAudioElement(peer.dummyAudioElement);
		peer.source.disconnect();
		peer.pan.disconnect();
		peer.gain.disconnect();
		peer.muffle?.disconnect();
	}

	private teardownAudioElement(element: HTMLAudioElement): void {
		element.pause();
		if (element.srcObject) {
			(element.srcObject as MediaStream).getTracks().forEach((track) => track.stop());
		}
		element.removeAttribute('src');
		element.srcObject = null;
		element.load();
		element.remove();
	}

	silenceAllPeers(): void {
		for (const peer of this.peers.values()) {
			rampGain(peer, 0);
		}
	}

	silencePeersExcept(peerIds: string[]): void {
		for (const [peerId, peer] of this.peers) {
			if (!peerIds.includes(peerId)) {
				rampGain(peer, 0);
			}
		}
	}

	setPeerGain(peerId: string, gain: number): void {
		const peer = this.peers.get(peerId);
		if (peer) rampGain(peer, gain);
	}

	/**
	 * Returns the pre-volume gain for the peer, or `null` when the peer has no audio graph yet.
	 */
	applyVoiceAudio(
		peerId: string,
		state: AmongUsState,
		settings: ISettings,
		activeLobbySettings: ILobbySettings,
		me: Player,
		other: Player,
		impostorRadioClientId: number,
		inGracePeriod: boolean
	): number | null {
		const peer = this.peers.get(peerId);
		const destination = this.masterGain;
		if (!peer || !destination) return null;

		const { pan, muffle } = peer;
		const result = calculateVoiceAudio({
			state,
			settings,
			activeLobbySettings,
			me,
			other,
			maxDistance: this.maxDistance,
			impostorRadioClientId,
			inGracePeriod,
		});

		if (result.muffle) {
			const { type, frequency, q } = result.muffle;
			if (muffle.type !== type) muffle.type = type;
			if (muffle.frequency.value !== frequency) muffle.frequency.value = frequency;
			if (muffle.Q.value !== q) muffle.Q.value = q;
		}

		const wantReverb = result.reverb === null ? peer.reverbConnected : result.reverb;
		const wantMuffle = result.muffle === null ? peer.muffleConnected : result.muffle !== false;
		rebuildEffectChain(peer, destination, wantReverb ? this.ghostReverb : undefined, wantMuffle);

		if (result.panPosition) {
			const [x, y] = result.panPosition;
			if (peer.positionX !== x || peer.positionY !== y) {
				const time = pan.context.currentTime;
				if (peer.positionX !== x) pan.positionX.setValueAtTime(x, time);
				if (peer.positionY !== y) pan.positionY.setValueAtTime(y, time);
				peer.positionX = x;
				peer.positionY = y;
			}
		}

		return result.gain;
	}
}

function rebuildEffectChain(
	peer: PeerAudioNodes,
	destination: AudioNode,
	reverb: ConvolverNode | undefined,
	wantMuffle: boolean
): void {
	const useReverb = !!reverb;
	if (peer.reverbConnected === useReverb && peer.muffleConnected === wantMuffle) return;

	peer.gain.disconnect();
	peer.muffle.disconnect();

	const chain: AudioNode[] = [peer.gain];
	if (wantMuffle) chain.push(peer.muffle);
	chain.push(reverb ?? destination);

	try {
		for (let index = 0; index < chain.length - 1; index++) {
			chain[index].connect(chain[index + 1]);
		}
		peer.reverbConnected = useReverb;
		peer.muffleConnected = wantMuffle;
	} catch (error) {
		console.warn('Failed to rebuild audio effect chain', error);
		peer.reverbConnected = false;
		peer.muffleConnected = false;
		try {
			peer.gain.connect(destination);
		} catch {
			/* destination already gone */
		}
	}
}

const MICROPHONE_RELEASE_SECONDS = 0.02;

function openMicrophoneGate(node: GainNode, level: number): void {
	const now = node.context.currentTime;
	node.gain.cancelScheduledValues(now);
	node.gain.setValueAtTime(level, now);
}

function closeMicrophoneGate(node: GainNode): void {
	const current = node.gain.value;
	if (current === 0) return;
	const now = node.context.currentTime;
	node.gain.cancelScheduledValues(now);
	node.gain.setValueAtTime(current, now);
	node.gain.linearRampToValueAtTime(0, now + MICROPHONE_RELEASE_SECONDS);
}
