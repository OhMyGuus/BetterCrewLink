import type { PeerSignal as SignalData } from '../../common/protocol/peerSignal';
export type { SignalData };

interface PeerConnectionEvents {
	connect: [];
	stream: [MediaStream];
	signal: [SignalData];
	data: [string];
	close: [];
	error: [Error];
	iceStateChange: [RTCIceConnectionState, RTCIceGatheringState];
}

type Listener<E extends keyof PeerConnectionEvents> = (...args: PeerConnectionEvents[E]) => void;

const setupTimeoutMs = 30000;
const relayCheckMs = 8000;

export interface PeerConnectionOptions {
	retrying?: boolean;
	relayPacketTimeMs?: 20 | 40;
	initiator: boolean;
	stream: MediaStream;
	config: RTCConfiguration;
}

/** Request 40 ms Opus packets only for unconstrained, active audio sections. */
export function preferLongOpusPackets(sdp: string): string {
	return sdp
		.split(/(?=^m=)/m)
		.map((section) => {
			if (!/^m=audio [1-9]/.test(section) || !/^a=rtpmap:\d+ opus\/48000/im.test(section)) return section;
			if (/^a=ptime:/m.test(section) || /^a=inactive/m.test(section)) return section;
			const max = section.match(/^a=maxptime:(\d+)/m);
			if (max && Number(max[1]) < 40) return section;
			return section.replace(
				/^a=rtpmap:\d+ opus\/48000[^\r\n]*(\r?\n)/im,
				(line, newline) => line + 'a=ptime:40' + newline
			);
		})
		.join('');
}

export default class PeerConnection {
	readonly initiator: boolean;
	private readonly relayOnly: boolean;
	private readonly longRelayPackets: boolean;
	private setupTimer: ReturnType<typeof setTimeout>;
	private pc: RTCPeerConnection;
	private dataChannel: RTCDataChannel | null = null;
	private destroyed = false;
	private remoteDescriptionSet = false;
	private pendingCandidates: RTCIceCandidateInit[] = [];
	private localDescriptionEmitted = false;
	private pendingLocalCandidates: RTCIceCandidateInit[] = [];
	private signalQueue: Promise<void> = Promise.resolve();
	private readonly listeners: { [E in keyof PeerConnectionEvents]: Listener<E>[] } = {
		connect: [],
		stream: [],
		signal: [],
		data: [],
		close: [],
		error: [],
		iceStateChange: [],
	};

	constructor({ initiator, stream, config, retrying, relayPacketTimeMs }: PeerConnectionOptions) {
		this.initiator = initiator;
		this.pc = new RTCPeerConnection(config);
		this.relayOnly = config.iceTransportPolicy === 'relay';
		this.longRelayPackets = this.relayOnly && relayPacketTimeMs === 40;

		stream.getTracks().forEach((track) => this.pc.addTrack(track, stream));

		this.pc.onicecandidate = (event) => {
			if (this.destroyed) return;
			if (!event.candidate) {
				if (
					this.relayOnly &&
					!retrying &&
					this.pc.iceGatheringState === 'complete' &&
					this.pc.iceConnectionState === 'new' &&
					this.pc.localDescription &&
					!/^a=candidate:/m.test(this.pc.localDescription.sdp)
				)
					this.emit('error', new Error('TURN gathering ended without a candidate'));
				return;
			}
			const candidate = event.candidate.toJSON();
			if (this.localDescriptionEmitted) this.emit('signal', { type: 'candidate', candidate });
			else this.pendingLocalCandidates.push(candidate);
		};

		this.pc.ontrack = (event) => {
			const [remoteStream] = event.streams;
			if (remoteStream) this.emit('stream', remoteStream);
		};

		this.pc.oniceconnectionstatechange = () => {
			this.emit('iceStateChange', this.pc.iceConnectionState, this.pc.iceGatheringState);
		};

		this.pc.onconnectionstatechange = () => {
			if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') {
				this.emit('close');
			}
		};

		if (initiator) {
			const channel = this.pc.createDataChannel('data');
			this.setupDataChannel(channel);
			this.signalQueue = this.createOffer().catch((err) => {
				this.emit('error', err instanceof Error ? err : new Error(String(err)));
			});
		} else {
			this.pc.ondatachannel = (event) => this.setupDataChannel(event.channel);
		}
		this.setupTimer = this.watchSetup(this.relayOnly && !retrying);
	}

	private watchSetup(checkRelay: boolean): ReturnType<typeof setTimeout> {
		const expire = () => this.emit('error', new Error('connection timed out'));
		if (!checkRelay) return setTimeout(expire, setupTimeoutMs);
		// After the initial stalled relay attempt, allow the full ICE timeout on retries.
		return setTimeout(() => {
			if (this.awaitingRelayPair) {
				this.emit('error', new Error('no TURN candidate pair'));
				return;
			}
			this.setupTimer = setTimeout(expire, setupTimeoutMs - relayCheckMs);
		}, relayCheckMs);
	}

	private setupDataChannel(channel: RTCDataChannel): void {
		if (this.destroyed) return;
		this.dataChannel = channel;
		channel.onopen = () => {
			clearTimeout(this.setupTimer);
			this.emit('connect');
		};
		channel.onmessage = (event) => this.emit('data', event.data);
		channel.onclose = () => this.emit('close');
		channel.onerror = () => this.emit('error', new Error('Data channel error'));
	}

	get writable(): boolean {
		return !this.destroyed && this.dataChannel?.readyState === 'open';
	}

	get awaitingRelayPair(): boolean {
		return (
			this.relayOnly &&
			this.pc.signalingState === 'stable' &&
			!!this.pc.remoteDescription &&
			this.pc.iceConnectionState === 'new'
		);
	}

	get connectionState(): RTCPeerConnectionState {
		return this.pc.connectionState;
	}

	on<E extends keyof PeerConnectionEvents>(event: E, listener: Listener<E>): void {
		if (this.destroyed) return;
		this.listeners[event].push(listener);
	}

	private emit<E extends keyof PeerConnectionEvents>(event: E, ...args: PeerConnectionEvents[E]): void {
		for (const listener of this.listeners[event]) {
			if (this.destroyed) return;
			listener(...args);
		}
	}

	private async createOffer(): Promise<void> {
		const offer = await this.pc.createOffer();
		if (this.destroyed) return;
		await this.pc.setLocalDescription(offer);
		if (this.destroyed) return;
		this.emitLocalDescription('offer');
	}

	private emitLocalDescription(type: 'offer' | 'answer'): void {
		const sdp = this.pc.localDescription?.sdp;
		if (this.destroyed || !sdp) return;
		// A candidate can arrive before setLocalDescription resolves. Send the SDP first
		// so the receiver can associate every candidate with this negotiation.
		this.emit('signal', { type, sdp: this.longRelayPackets ? preferLongOpusPackets(sdp) : sdp });
		if (this.destroyed) return;
		this.localDescriptionEmitted = true;
		for (const candidate of this.pendingLocalCandidates.splice(0)) {
			this.emit('signal', { type: 'candidate', candidate });
		}
	}

	signal(data: SignalData): Promise<void> {
		this.signalQueue = this.signalQueue
			.then(() => this.processSignal(data))
			.catch((err) => {
				this.emit('error', err instanceof Error ? err : new Error(String(err)));
			});
		return this.signalQueue;
	}

	private async processSignal(data: SignalData): Promise<void> {
		if (this.destroyed) return;
		// Each connection owns one offer. Reapplying its answer fails in the stable state.
		if (data.type === 'answer' && this.remoteDescriptionSet) return;
		if (data.type === 'offer' || data.type === 'answer') {
			await this.pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
			if (this.destroyed) return;
			this.remoteDescriptionSet = true;
			while (this.pendingCandidates.length) {
				await this.pc.addIceCandidate(this.pendingCandidates.shift()!);
				if (this.destroyed) return;
			}
			if (data.type === 'offer') {
				this.localDescriptionEmitted = false;
				const answer = await this.pc.createAnswer();
				if (this.destroyed) return;
				await this.pc.setLocalDescription(answer);
				if (this.destroyed) return;
				this.emitLocalDescription('answer');
			}
		} else if (data.type === 'candidate') {
			if (this.remoteDescriptionSet) {
				await this.pc.addIceCandidate(data.candidate);
			} else {
				this.pendingCandidates.push(data.candidate);
			}
		}
	}

	replaceAudioTrack(track: MediaStreamTrack): void {
		if (this.destroyed) return;
		const sender = this.pc.getSenders().find((candidate) => candidate.track?.kind === 'audio');
		sender?.replaceTrack(track).catch((error) => {
			if (!this.destroyed) console.warn('Failed to replace outgoing audio track:', error);
		});
	}

	send(data: string): void {
		if (this.writable) {
			this.dataChannel!.send(data);
		}
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		clearTimeout(this.setupTimer);
		for (const listeners of Object.values(this.listeners)) listeners.length = 0;
		this.pendingCandidates = [];
		this.pendingLocalCandidates = [];
		this.pc.onicecandidate = null;
		this.pc.ontrack = null;
		this.pc.oniceconnectionstatechange = null;
		this.pc.onconnectionstatechange = null;
		this.pc.ondatachannel = null;
		if (this.dataChannel) {
			this.dataChannel.onopen = null;
			this.dataChannel.onmessage = null;
			this.dataChannel.onclose = null;
			this.dataChannel.onerror = null;
		}
		try {
			this.dataChannel?.close();
		} catch {
			/* empty */
		}
		try {
			this.pc.close();
		} catch {
			/* empty */
		}
		this.dataChannel = null;
	}
}
