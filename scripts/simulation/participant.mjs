import { probeServer } from '../../src/common/serverProbe';
import { resolveVoiceHost } from '../../src/renderer/voice/voiceState';
import { VoiceController } from '../../src/renderer/voice/VoiceController';
import { defaultLobbySettings } from '../../src/renderer/voice/types';
import { SettingsStore } from '../../src/renderer/settings/SettingsStore';
import { gameStore } from '../../src/renderer/state/gameStore';
import { GameState } from '../../src/common/AmongUsState';
import { MapType, CameraLocation } from '../../src/common/AmongusMap';

const codes = ['ABCDEF', 'ABCDEX', 'ABCDXY', 'ABCXYZ'];
// Guard bands separate lobbies even when the jitter buffer shifts a tone.
const frequency = (room, index) => 400 + room * 1400 + index * 75;
const voice = new VoiceController();
const { audio, connection } = voice;
const monitors = new Map();
const serials = new WeakMap();
let sequence = 0;
const errors = [];
const disconnects = [];
const tickMs = 50;
let maxDelayMs = 0;
let context, source, sink, options, updateTimer;

function monitor(node) {
	const analyser = context.createAnalyser();
	analyser.smoothingTimeConstant = 0;
	node.connect(analyser);
	const bins = new Float32Array(analyser.frequencyBinCount);
	const binWidth = context.sampleRate / analyser.fftSize;
	return (expected) => {
		analyser.getFloatFrequencyData(bins);
		let peak = 0;
		for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
		if (bins[peak] < -55) return false;
		const measured = peak * binWidth;
		if (Math.abs(measured - expected) <= 2 * binWidth) return true;
		for (let room = 0; room < codes.length; room++) {
			if (
				room !== options.room &&
				measured >= frequency(room, 0) - binWidth &&
				measured <= frequency(room, options.players - 1) + binWidth
			) {
				errors.push('Foreign tone ' + measured + ' Hz, expected ' + expected);
			}
		}
		return false;
	};
}

export async function prepare(params) {
	options = params;
	const { index, room, players, disguise } = options;
	if (index === 0 && (await probeServer(options.url, new AbortController().signal)) !== 'online')
		throw new Error('Voice server capability check failed');
	const lobbySettings = { ...defaultLobbySettings, voiceDisguise: disguise ? 100 : 0 };
	const state = {
		gameState: GameState.TASKS,
		lobbyCode: codes[room],
		clientId: index + 1,
		hostId: 1,
		isHost: index === 0,
		map: MapType.FUNGLE,
		currentCamera: CameraLocation.NONE,
		closedDoors: [],
		players: Array.from({ length: players }, (_, id) => ({
			id,
			clientId: 1 + id,
			name: 'Player ' + id,
			playerConfigId: id,
			shiftedColor: disguise ? (id + 1) % players : -1,
			x: (id % 3) * 0.65,
			y: (id % 5) * 0.4,
			isLocal: id === index,
			isDead: false,
			isImpostor: false,
			inVent: false,
			disconnected: false,
		})),
	};
	Object.assign(SettingsStore.store, {
		enableSpatialAudio: true,
		masterVolume: 100,
		crewVolumeAsGhost: 100,
		ghostVolumeAsImpostor: 100,
		myLobbySettings: lobbySettings,
	});
	gameStore.getSnapshot = () => ({ gameState: state, playerColors: [] });
	context = new AudioContext({ sinkId: { type: 'none' }, sampleRate: 48000 });
	await context.resume();
	audio.context = context;
	audio.setSpeaker = () => {};
	audio.createOutputBus('default');
	source = context.createOscillator();
	sink = context.createMediaStreamDestination();
	const volume = context.createGain();
	volume.gain.value = 0.025;
	source.frequency.value = frequency(room, index);
	source.connect(volume).connect(sink);
	source.start();
	voice.wireAudio();
	voice.wireConnection();
	audio.setMaxDistance(defaultLobbySettings.maxDistance);
	audio.on('peerAudioReady', (id) => monitors.set(id, monitor(audio.peers.get(id).source)));
	connection.on('peerClosed', (id) => monitors.delete(id));
	connection.on('error', (message) => errors.push(message));
	voice.host = resolveVoiceHost(state, 0);
	if (state.isHost) voice.patch({ activeLobbySettings: lobbySettings });
	connection.setContext({
		gameState: state.gameState,
		lobbyCode: state.lobbyCode,
		isHost: state.isHost,
		parsedHostId: state.hostId,
		activeLobbySettings: voice.activeLobbySettings,
	});
	let last = performance.now();
	updateTimer = setInterval(() => {
		const now = performance.now();
		maxDelayMs = Math.max(maxDelayMs, Math.round(now - last - tickMs));
		last = now;
		voice.updatePeerAudio(state, state.players[index]);
	}, tickMs);
}

export function start() {
	connection.start(options.url, sink.stream);
	connection.socket.on('disconnect', (reason) => disconnects.push(reason));
}

export function interrupt() {
	connection.socket.io.engine.close();
}

export function report() {
	const peers = Object.keys(connection.socketClients);
	const expectedEffects = options.disguise ? options.players - 1 : 0;
	const ready =
		connection.peers.size === options.players - 1 &&
		!connection.peerRetryTimers.size &&
		peers.every((id) => {
			const peer = connection.peers.get(id);
			return peer?.writable && peer.connectionState === 'connected';
		});
	const active = peers.filter((id) =>
		monitors.get(id)?.(frequency(options.room, connection.getClient(id).playerId))
	).length;
	const states = peers.map((id) => {
		const peer = connection.peers.get(id);
		if (!peer) return connection.peerRetryTimers.has(id) ? 'retry' : 'absent';
		if (peer.writable && peer.connectionState === 'connected') return 'open';
		const pc = peer.pc;
		const candidates = (sdp) => sdp?.match(/^a=candidate:/gm)?.length ?? 0;
		return [
			peer.connectionState,
			pc.signalingState,
			pc.iceConnectionState,
			pc.iceGatheringState,
			'local=' + candidates(pc.localDescription?.sdp),
			'remote=' + candidates(pc.remoteDescription?.sdp),
			peer.dataChannel?.readyState ?? 'no-channel',
		].join('/');
	});
	return {
		id: connection.socket.id,
		peers,
		ready,
		routed: audio.effects.disguised.size === expectedEffects,
		active,
		errors,
		disconnects,
		states,
		maxDelayMs,
	};
}

export function routes() {
	return Promise.all(
		[...connection.peers].map(async ([other, peer]) => {
			if (!serials.has(peer)) serials.set(peer, ++sequence);
			const key = [options.room, options.index, serials.get(peer)].join('/');
			const stats = await peer.pc.getStats();
			let transport, inbound, outbound;
			for (const record of stats.values()) {
				if (record.type === 'transport') transport = record;
				if (record.kind !== 'audio') continue;
				if (record.type === 'inbound-rtp') inbound = record;
				if (record.type === 'outbound-rtp') outbound = record;
			}
			const pair = stats.get(transport?.selectedCandidatePairId);
			return {
				key,
				from: connection.socket.id,
				to: other,
				receivedSource: inbound?.ssrc,
				sentSource: outbound?.ssrc,
				kind: stats.get(pair?.localCandidateId)?.candidateType,
				packets: inbound?.packetsReceived,
				missing: inbound?.packetsLost ?? 0,
			};
		})
	);
}

export async function stop() {
	clearInterval(updateTimer);
	connection.stop();
	source.stop();
	await context.close();
	return monitors.size;
}
