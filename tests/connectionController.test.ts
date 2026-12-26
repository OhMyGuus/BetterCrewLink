import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConnectionController } from '../src/renderer/voice/ConnectionController';

const socket = vi.hoisted(() => ({
	connected: false,
	id: 'local',
	on: vi.fn(),
	emit: vi.fn(),
	close: vi.fn(),
	removeAllListeners: vi.fn(),
}));
const connect = vi.hoisted(() => vi.fn(() => socket));
vi.mock('socket.io-client', () => ({ default: connect }));
const prefs = vi.hoisted(() => ({ mobileHost: false }));
vi.mock('../src/renderer/settings/SettingsStore', () => ({ default: { store: prefs } }));

const connection = new ConnectionController();

function receive(name: string, ...args: unknown[]) {
	const handler = socket.on.mock.calls.find(([event]) => event === name)?.[1];
	expect(handler).toBeTypeOf('function');
	handler(...args);
}

beforeEach(() => {
	TestPeer.peers = [];
	vi.stubGlobal('RTCPeerConnection', TestPeer);
	vi.useFakeTimers();
	socket.connected = true;
	connection.start('local', { getTracks: () => [] } as unknown as MediaStream);
	connection.joinLobby('FIRST', 0, 1, true);
	socket.emit.mockClear();
});

it('uses a short initial signaling retry with Socket.IO backoff and jitter', () => {
	expect(connect).toHaveBeenLastCalledWith('local', { transports: ['websocket'], reconnectionDelay: 500 });
});

afterEach(() => {
	connection.stop();
	vi.clearAllMocks();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('accepts mobile requests only while the host opts in for the current lobby', () => {
	connection.setContext({ gameState: 0, lobbyCode: 'FIRST' });
	const request = () => receive('signal', { data: { mobilePlayerInfo: { code: 'FIRST' } } });
	request();
	expect(connection.isMobileRunning).toBe(false);
	prefs.mobileHost = true;
	request();
	expect(connection.isMobileRunning).toBe(true);
	connection.joinLobby('SECOND', 0, 1, true);
	expect(connection.isMobileRunning).toBe(false);
	prefs.mobileHost = false;
});

it('does not buffer stale signaling or replay lobby changes when the socket reconnects', () => {
	socket.connected = false;
	receive('disconnect');
	connection.emitVad(true);
	connection.emitVad(false);
	connection.emitSetHost('FIRST', 1);
	connection.emitId(0, 1);
	connection.signalTo('FIRST_mobile', { mobileHostInfo: { isHostingMobile: true, isGameHost: true } });
	connection.joinLobby('OLD', 0, 1, true);
	connection.leaveLobby();
	connection.joinLobby('CURRENT', 0, 1, true);
	expect(socket.emit).not.toHaveBeenCalled();
	connection.on('connected', () => connection.joinLobby('CURRENT', 0, 1, true));
	socket.connected = true;
	receive('connect');
	expect(socket.emit.mock.calls.map(([name]) => name)).toEqual(['leave', 'id', 'join']);
	expect(socket.emit).toHaveBeenLastCalledWith('join', 'CURRENT', 0, 1, true);
});

class TestPeer {
	static peers: TestPeer[] = [];
	channel = {
		readyState: 'open',
		onopen: undefined as (() => void) | undefined,
		onclose: undefined as (() => void) | undefined,
		close: vi.fn(),
	};
	localDescription = { type: 'offer', sdp: 'offer' };
	remoteDescription = { type: 'answer', sdp: 'answer' };
	signalingState: RTCSignalingState = 'stable';
	iceConnectionState: RTCIceConnectionState = 'new';
	onicecandidate?: (event: { candidate: null }) => void;
	iceGatheringState: RTCIceGatheringState = 'complete';
	oniceconnectionstatechange?: () => void;
	setRemoteDescription = vi.fn(async () => {});
	addIceCandidate = vi.fn(async () => {});
	close = vi.fn();
	constructor(readonly config: RTCConfiguration) {
		TestPeer.peers.push(this);
	}
	createDataChannel() {
		return this.channel;
	}
	async createOffer() {
		return this.localDescription;
	}
	async setLocalDescription() {}
	ice(state: RTCIceConnectionState) {
		this.iceConnectionState = state;
		this.oniceconnectionstatechange?.();
	}
}

function join(index: number) {
	receive('join', 'remote' + index, { clientId: index + 1 });
	return TestPeer.peers.at(-1)!;
}

function useRelay() {
	receive('clientPeerConfig', {
		forceRelayOnly: true,
		iceServers: [{ urls: 'turn:relay.example.org?transport=udp', username: 'test', credential: 'test' }],
	});
}

it('replaces an empty final relay allocation without waiting for the setup deadline', async () => {
	const direct = join(1);
	useRelay();
	const empty = join(2);
	const usable = join(3);
	usable.localDescription.sdp = 'a=candidate:relay';
	await vi.advanceTimersByTimeAsync(0);
	for (const peer of [direct, empty, usable]) peer.onicecandidate!({ candidate: null });
	expect(empty.close).toHaveBeenCalledOnce();
	expect(usable.close).not.toHaveBeenCalled();
	expect(direct.close).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1000);
	expect(TestPeer.peers).toHaveLength(4);
});

it('retries a stalled relay once early, then allows a full gathering interval', async () => {
	useRelay();
	const peer = join(1);
	await vi.advanceTimersByTimeAsync(7999);
	expect(peer.close).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1001);
	expect(TestPeer.peers).toHaveLength(2);
	expect(peer.close).toHaveBeenCalledOnce();
	await vi.advanceTimersByTimeAsync(29999);
	expect(TestPeer.peers[1].close).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(2001);
	expect(TestPeer.peers).toHaveLength(3);
});

it('allows direct candidates and progressing relay negotiations the full setup interval', async () => {
	const direct = join(1);
	useRelay();
	const checking = join(2);
	const connected = join(3);
	const waitingForAnswer = join(4);
	waitingForAnswer.signalingState = 'have-local-offer';
	checking.ice('checking');
	connected.channel.onopen!();
	await vi.advanceTimersByTimeAsync(29999);
	for (const peer of [direct, checking, connected, waitingForAnswer]) expect(peer.close).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1001);
	expect(connected.close).not.toHaveBeenCalled();
	expect(TestPeer.peers).toHaveLength(7);
});

it('cancels the early relay retry when the lobby is left during backoff', async () => {
	useRelay();
	const peer = join(1);
	await vi.advanceTimersByTimeAsync(8000);
	expect(peer.close).toHaveBeenCalledOnce();
	connection.leaveLobby();
	await vi.advanceTimersByTimeAsync(60000);
	expect(TestPeer.peers).toHaveLength(1);
});

it('applies local endpoints until the server mandates a relay and resets them on restart', () => {
	const stream = { getTracks: () => [] } as unknown as MediaStream;
	const local = [{ urls: 'stun:local.example.org' }];
	const relay = [{ urls: 'turn:relay.example.org?transport=udp', username: 'user', credential: 'test' }];
	connection.stop();
	connection.start('local', stream, local);
	connection.joinLobby('FIRST', 0, 1, true);
	receive('clientPeerConfig', { forceRelayOnly: false, iceServers: relay });
	expect(join(1).config.iceServers).toEqual(local);
	receive('clientPeerConfig', { forceRelayOnly: true, iceServers: relay });
	expect(join(2).config).toMatchObject({ iceTransportPolicy: 'relay', iceServers: relay });
	connection.stop();
	connection.start('other', stream);
	connection.joinLobby('NEXT', 0, 1, true);
	receive('clientPeerConfig', { forceRelayOnly: false, iceServers: [] });
	expect(join(3).config).toMatchObject({ iceTransportPolicy: 'all', iceServers: [] });
});

it.each([[], [{ urls: 'stun:server.example.org' }], null])(
	'stops when mandatory TURN is missing (%j)',
	(iceServers) => {
		const error = vi.fn();
		connection.on('error', error);
		receive('clientPeerConfig', { forceRelayOnly: true, iceServers });
		expect(socket.close).toHaveBeenCalledOnce();
		expect(error).toHaveBeenCalledWith(expect.stringContaining('TURN'));
	}
);

it('accepts only one answer per offer and keeps processing ICE candidates', async () => {
	const peer = join(1);
	await vi.advanceTimersByTimeAsync(0);
	const { connectionId } = socket.emit.mock.calls.find(([event]) => event === 'signal')![1].data;
	const signal = (data: object) =>
		receive('signal', { from: 'remote1', client: { clientId: 2 }, data: { connectionId, ...data } });
	signal({ type: 'answer', sdp: 'stale', connectionId: 'obsolete' });
	signal({ type: 'answer', sdp: 'valid' });
	signal({ type: 'answer', sdp: 'valid' });
	signal({ type: 'candidate', candidate: { candidate: 'candidate' } });
	await vi.advanceTimersByTimeAsync(0);
	expect(peer.setRemoteDescription.mock.calls).toEqual([[{ type: 'answer', sdp: 'valid' }]]);
	expect(peer.addIceCandidate).toHaveBeenCalledOnce();
});

it('cancels the ICE timeout after a short disruption and retries a sustained failure only once', async () => {
	const peer = join(1);
	peer.channel.onopen!();
	peer.ice('disconnected');
	await vi.advanceTimersByTimeAsync(10000);
	peer.ice('completed');
	await vi.advanceTimersByTimeAsync(25000);
	expect(peer.close).not.toHaveBeenCalled();
	peer.ice('disconnected');
	await vi.advanceTimersByTimeAsync(11999);
	expect(peer.close).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1001);
	expect(peer.close).toHaveBeenCalledOnce();
	expect(TestPeer.peers).toHaveLength(2);
});

it('clears all pending retries when 14 peers fail and the player leaves', async () => {
	const peers = Array.from({ length: 14 }, (_, i) => join(i + 1));
	for (const peer of peers) peer.ice('failed');
	connection.leaveLobby();
	await vi.advanceTimersByTimeAsync(60000);
	expect(TestPeer.peers).toHaveLength(14);
	expect(connection.playerSocketIds).toEqual({});
	for (const peer of peers) expect(peer.close).toHaveBeenCalledOnce();
});

it('keeps the refreshed socket when the old connection is waiting to retry', async () => {
	const peer = join(1);
	peer.ice('failed');
	receive('join', 'replacement', { clientId: 2 });
	await vi.advanceTimersByTimeAsync(2000);
	expect(TestPeer.peers).toHaveLength(2);
	expect(connection.playerSocketIds).toEqual({ 2: 'replacement' });
});
