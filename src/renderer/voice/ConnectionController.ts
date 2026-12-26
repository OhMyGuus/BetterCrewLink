import io, { Socket } from 'socket.io-client';
import type { ClientEvents, ServerEvents, SignalBody } from '../../common/protocol/events';
import { record, acceptsSignal, isPeerSignal } from '../../common/protocol/peerSignal';
import { chooseIce, isRelayUrl } from '../../common/iceProfiles';
import { Client, GameState, SocketClientMap, numberStringMap } from '../../common/AmongUsState';
import { ILobbySettings } from '../../common/ISettings';
import { GameInfo } from '../../common/GameInfo';
import { PublicLobby } from '../../common/PublicLobby';
import PeerConnection from '../lib/PeerConnection';
import { TypedEmitter } from '../lib/TypedEmitter';
import { peerConfigError } from '../lib/validateClientPeerConfig';
import SettingsStore from '../settings/SettingsStore';
import { ClientPeerConfig, DEFAULT_ICE_CONFIG, DEFAULT_ICE_CONFIG_TURN } from './types';

const ICE_DISCONNECT_TIMEOUT_MS = 12000;
const SIGNALING_RETRY_DELAY_MS = 500;
const PEER_CONNECT_TIMEOUT_MS = 30000;
const PEER_RETRY_DELAY_MS = 1000;
const MAX_PEER_RETRY_DELAY_MS = 15000;
const MOBILE_BEACON_INTERVAL_MS = 5000;

type VoiceSocket = Socket<ServerEvents, ClientEvents>;

export interface ConnectionContext {
	isHost: boolean;
	lobbyCode: string;
	gameState: GameState;
	parsedHostId: number;
	activeLobbySettings: ILobbySettings;
}

interface ConnectionControllerEvents extends Record<string, unknown[]> {
	connected: [];
	disconnected: [];
	error: [string];
	serverHost: [number];
	socketClients: [SocketClientMap];
	peerStream: [peerId: string, stream: MediaStream];
	peerClosed: [peerId: string];
	peerData: [peerId: string, data: Record<string, unknown>];
	vad: [clientId: number, activity: boolean];
	mobileDetected: [];
	lobbyReset: [];
}

function withTcpRelays(servers: RTCIceServer[]): RTCIceServer[] {
	const advertised = new Set(servers.flatMap((server) => ([] as string[]).concat(server.urls).map(String)));
	const out: RTCIceServer[] = [];
	for (const server of servers) {
		out.push(server);
		for (const url of ([] as string[]).concat(server.urls).map(String)) {
			if (!url.startsWith('turn:') || url.includes('transport=')) continue;
			const overTcp = `${url}?transport=tcp`;
			if (advertised.has(overTcp)) continue;
			advertised.add(overTcp);
			out.push({ ...server, urls: overTcp });
		}
	}
	return out;
}

export class ConnectionController extends TypedEmitter<ConnectionControllerEvents> {
	private socket?: VoiceSocket;
	private stream?: MediaStream;
	private started = false;
	private currentLobby = '';
	private iceConfig: RTCConfiguration = DEFAULT_ICE_CONFIG;
	private customIce?: RTCIceServer[];

	private peers = new Map<string, PeerConnection>();
	private peerConnectionIds = new Map<string, string>();
	private peerOffers = new Map<string, string>();
	private iceDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private peerConnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private peerRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private peerRetryAttempts = new Map<string, number>();
	private clients: SocketClientMap = {};
	private mobileBeaconTimer?: ReturnType<typeof setTimeout>;
	private mobileRunning = false;

	private context: ConnectionContext = {
		isHost: false,
		lobbyCode: 'MENU',
		gameState: GameState.UNKNOWN,
		parsedHostId: 0,
		activeLobbySettings: {} as ILobbySettings,
	};

	get socketClients(): SocketClientMap {
		return this.clients;
	}

	get playerSocketIds(): numberStringMap {
		const map: numberStringMap = {};
		for (const socketId of Object.keys(this.clients)) {
			map[this.clients[socketId].clientId] = socketId;
		}
		return map;
	}

	get isMobileRunning(): boolean {
		return this.mobileRunning && SettingsStore.store.mobileHost === true;
	}

	setMobileRunning(running: boolean): void {
		this.mobileRunning = running;
	}

	setContext(context: Partial<ConnectionContext>): void {
		this.context = { ...this.context, ...context };
	}

	start(serverUrl: string, stream: MediaStream, customIce?: RTCIceServer[]): void {
		if (this.started) return;
		this.customIce = customIce;
		this.started = true;
		this.iceConfig = DEFAULT_ICE_CONFIG;
		this.stream = stream;

		const socket: VoiceSocket = io(serverUrl, {
			transports: ['websocket'],
			reconnectionDelay: SIGNALING_RETRY_DELAY_MS,
		});
		this.socket = socket;

		socket.on('error', (error) => {
			const message = typeof error === 'string' ? error : error?.message;
			if (message) this.emit('error', message);
			console.error('socketIO error:', error);
			this.currentLobby = 'MENU';
		});

		socket.on('connect_error', (error) => this.emit('error', error.message));
		socket.on('connect', () => this.emit('connected'));

		socket.on('disconnect', () => {
			this.mobileRunning = false;
			this.currentLobby = 'MENU';
			this.destroyAllPeers();
			this.setClients({});
			this.emit('disconnected');
		});

		socket.on('setHost', (hostId: number) => this.emit('serverHost', hostId));

		socket.on('clientPeerConfig', (clientPeerConfig: ClientPeerConfig) => {
			const error = peerConfigError(clientPeerConfig);
			if (
				clientPeerConfig?.forceRelayOnly &&
				(error || !clientPeerConfig.iceServers.some((server) => isRelayUrl(server.urls)))
			) {
				socket.close();
				this.emit('error', 'The voice server requires a relay but supplied no usable TURN configuration.');
				return;
			}
			if (error) {
				alert(`Server sent a malformed peer config. Default config will be used.\n${error}`);
				return;
			}

			this.iceConfig = {
				iceTransportPolicy: clientPeerConfig.forceRelayOnly ? 'relay' : 'all',
				iceServers: clientPeerConfig.iceServers,
			};
		});

		socket.on('VAD', (data: { activity: boolean; client: Client; socketId: string }) => {
			this.emit('vad', data.client.clientId, data.activity);
		});

		socket.on('setClient', (socketId: string, client: Client) => {
			this.setClients({ ...this.clients, [socketId]: client });
		});

		socket.on('setClients', (clients: SocketClientMap) => {
			this.setClients(clients);
		});

		socket.on('join', (peer: string, client: Client) => {
			this.setClients({ ...this.clients, [peer]: client });
			if (!this.canReconnectPeer(peer) || this.peers.has(peer) || this.peerRetryTimers.has(peer)) return;
			this.createPeerConnection(peer, true, client);
		});

		socket.on('signal', (signal) => {
			if (!signal || !record(signal.data)) return;
			const { data, from } = signal;
			if (record(data.mobilePlayerInfo)) {
				if (
					SettingsStore.store.mobileHost === true &&
					data.mobilePlayerInfo.code === this.currentLobby &&
					this.currentLobby === this.context.lobbyCode &&
					this.context.gameState !== GameState.MENU &&
					this.context.gameState !== GameState.UNKNOWN
				) {
					this.mobileRunning = true;
					this.emit('mobileDetected');
				}
				return;
			}

			if (!this.canReconnectPeer(from)) {
				console.warn('Signal from unknown socket, ignoring');
				return;
			}
			if (!isPeerSignal(data)) return;
			const existing = this.peers.get(from);
			if (
				!acceptsSignal(data, {
					peer: existing,
					offer: this.peerOffers.get(from),
					connectionId: this.peerConnectionIds.get(from),
					localId: socket.id ?? '',
					remoteId: from,
				})
			)
				return;
			if (data.type === 'offer') {
				const peerClient = this.getClient(from);
				if (!peerClient) return;
				const connection = this.createPeerConnection(from, false, peerClient, data.connectionId);
				this.peerOffers.set(from, data.sdp);
				void connection.signal(data);
			} else if (existing) {
				void existing.signal(data);
			}
		});

		this.scheduleMobileBeacon();
	}

	stop(): void {
		if (!this.started) {
			this.removeAllListeners();
			return;
		}
		this.started = false;

		if (this.mobileBeaconTimer) {
			clearTimeout(this.mobileBeaconTimer);
			this.mobileBeaconTimer = undefined;
		}
		this.mobileRunning = false;

		this.connectedSocket?.emit('leave');
		this.destroyAllPeers();
		this.socket?.close();
		this.socket?.removeAllListeners();
		this.socket = undefined;
		this.customIce = undefined;
		this.stream = undefined;
		this.clients = {};
		this.currentLobby = '';
		this.removeAllListeners();
	}

	private get connectedSocket(): VoiceSocket | undefined {
		// Socket.IO buffers events while offline. The connect handler sends a fresh lobby snapshot.
		return this.socket?.connected ? this.socket : undefined;
	}

	private scheduleMobileBeacon(): void {
		this.notifyMobilePlayers();
		this.mobileBeaconTimer = setTimeout(() => this.scheduleMobileBeacon(), MOBILE_BEACON_INTERVAL_MS);
	}

	private notifyMobilePlayers(): void {
		if (!this.started) return;
		const { gameState, lobbyCode, isHost } = this.context;
		if (!SettingsStore.store.mobileHost) return;
		if (gameState === GameState.MENU || gameState === GameState.UNKNOWN) return;

		this.connectedSocket?.emit('signal', {
			to: lobbyCode + '_mobile',
			data: { mobileHostInfo: { isHostingMobile: true, isGameHost: isHost } },
		});
	}

	joinLobby(
		lobbyCode: string,
		playerId: number,
		clientId: number,
		isHost: boolean,
		friendCode = '',
		playerUid = '',
		playerIdentifier = ''
	): void {
		const socket = this.connectedSocket;
		if (!socket) return;

		if (lobbyCode === 'MENU') {
			this.leaveLobby();
			this.emit('lobbyReset');
			return;
		}

		if (this.currentLobby === lobbyCode) return;
		this.mobileRunning = false;

		this.destroyAllPeers();
		this.setClients({});
		socket.emit('leave');
		socket.emit('id', playerId, clientId, friendCode, playerUid, playerIdentifier);
		socket.emit('join', lobbyCode, playerId, clientId, isHost);
		this.currentLobby = lobbyCode;
		this.emit('lobbyReset');
	}

	leaveLobby(): void {
		this.mobileRunning = false;
		this.currentLobby = 'MENU';
		this.connectedSocket?.emit('leave');
		this.destroyAllPeers();
		this.setClients({});
	}

	emitId(playerId: number, clientId: number, friendCode = '', playerUid = '', playerIdentifier = ''): void {
		this.connectedSocket?.emit('id', playerId, clientId, friendCode, playerUid, playerIdentifier);
	}

	emitSetHost(lobbyCode: string, clientId: number): void {
		this.connectedSocket?.emit('setHost', lobbyCode, clientId);
	}

	emitVad(talking: boolean): void {
		this.connectedSocket?.emit('VAD', talking);
	}

	publishLobby(lobbyCode: string, lobby: Omit<PublicLobby, 'stateTime'>): void {
		this.connectedSocket?.emit('lobby', lobbyCode, lobby);
	}

	sendGameInfo(gameInfo: GameInfo): void {
		this.connectedSocket?.emit('gameinfo', gameInfo);
	}

	signalTo(target: string, data: SignalBody): void {
		this.connectedSocket?.emit('signal', { to: target, data });
	}

	replaceOutboundTrack(track: MediaStreamTrack): void {
		this.stream = new MediaStream([track]);
		for (const peer of this.peers.values()) {
			peer.replaceAudioTrack(track);
		}
	}

	broadcast(payload: string): void {
		for (const peer of this.peers.values()) {
			if (!peer.writable) continue;
			try {
				peer.send(payload);
			} catch (error) {
				console.warn('Failed to send to peer:', error);
			}
		}
	}

	sendToPeers(peerIds: string[], payload: string): void {
		for (const peerId of peerIds) {
			const peer = this.peers.get(peerId);
			if (peer?.writable) peer.send(payload);
		}
	}

	getClient(peerId: string): Client | undefined {
		return this.clients[peerId];
	}

	destroyAllPeers(): void {
		for (const peerId of new Set([...this.peers.keys(), ...this.peerRetryTimers.keys()])) {
			this.disconnectPeer(peerId);
		}
	}

	disconnectPeer(peerId: string): void {
		this.destroyPeer(peerId);
		this.peerRetryAttempts.delete(peerId);
	}

	private clearPeerTimer(timers: Map<string, ReturnType<typeof setTimeout>>, peerId: string): void {
		const timer = timers.get(peerId);
		if (timer !== undefined) clearTimeout(timer);
		timers.delete(peerId);
	}

	private destroyPeer(peerId: string): void {
		this.clearPeerTimer(this.iceDisconnectTimers, peerId);
		this.clearPeerTimer(this.peerConnectTimers, peerId);
		this.clearPeerTimer(this.peerRetryTimers, peerId);
		this.peerConnectionIds.delete(peerId);
		this.peerOffers.delete(peerId);

		const connection = this.peers.get(peerId);
		if (!connection) return;

		// Remove ownership before close callbacks can run.
		this.peers.delete(peerId);
		connection.destroy();
		this.emit('peerClosed', peerId);
	}

	private setClients(clients: SocketClientMap): void {
		this.clients = clients;
		for (const peerId of new Set([...this.peers.keys(), ...this.peerRetryTimers.keys()])) {
			if (!clients[peerId]) this.disconnectPeer(peerId);
		}
		this.emit('socketClients', this.clients);
	}

	private canReconnectPeer(peerId: string): boolean {
		return Boolean(
			this.started &&
			this.stream &&
			this.socket?.connected &&
			this.socket.id !== peerId &&
			this.currentLobby &&
			this.currentLobby !== 'MENU' &&
			this.clients[peerId]
		);
	}

	private retryPeer(peerId: string, connection: PeerConnection, reason: string): void {
		if (this.peers.get(peerId) !== connection) return;
		this.destroyPeer(peerId);
		if (!this.canReconnectPeer(peerId)) {
			this.peerRetryAttempts.delete(peerId);
			return;
		}

		const attempt = this.peerRetryAttempts.get(peerId) ?? 0;
		const delay = Math.min(PEER_RETRY_DELAY_MS * 2 ** Math.min(attempt, 4), MAX_PEER_RETRY_DELAY_MS);
		this.peerRetryAttempts.set(peerId, attempt + 1);
		console.warn('Reconnecting peer', peerId, 'in', delay, 'ms:', reason);
		this.peerRetryTimers.set(
			peerId,
			setTimeout(() => {
				this.peerRetryTimers.delete(peerId);
				if (!this.canReconnectPeer(peerId) || this.peers.has(peerId)) return;
				this.createPeerConnection(peerId, true, this.clients[peerId]);
			}, delay)
		);
	}

	private createPeerConnection(
		peer: string,
		initiator: boolean,
		client: Client,
		connectionId: string | undefined = initiator ? crypto.randomUUID() : undefined
	): PeerConnection {
		this.destroyPeer(peer);
		// A player refreshing gets a new socket ID. Retire the old socket's retries too.
		const clients = { ...this.clients };
		for (const [otherPeer, otherClient] of Object.entries(this.clients)) {
			if (otherPeer !== peer && otherClient.clientId === client.clientId) delete clients[otherPeer];
		}
		this.setClients(clients);

		const selected = chooseIce(this.iceConfig, this.customIce, SettingsStore.store.natFix);
		const chosen =
			selected.iceTransportPolicy === 'relay' && !selected.iceServers?.some((s) => isRelayUrl(s.urls))
				? DEFAULT_ICE_CONFIG_TURN
				: selected;
		const config: RTCConfiguration = {
			...chosen,
			iceServers: withTcpRelays(chosen.iceServers ?? []),
			bundlePolicy: 'max-bundle',
		};
		const connection = new PeerConnection({
			stream: this.stream as MediaStream,
			initiator,
			config,
		});
		this.peers.set(peer, connection);
		if (connectionId !== undefined) this.peerConnectionIds.set(peer, connectionId);
		this.peerConnectTimers.set(
			peer,
			setTimeout(() => this.retryPeer(peer, connection, 'connection timed out'), PEER_CONNECT_TIMEOUT_MS)
		);

		connection.on('connect', () => {
			if (this.peers.get(peer) !== connection) return;
			this.clearPeerTimer(this.peerConnectTimers, peer);
			this.clearPeerTimer(this.iceDisconnectTimers, peer);
			this.peerRetryAttempts.delete(peer);
			setTimeout(() => {
				if (this.peers.get(peer) !== connection || !this.context.isHost || !connection.writable) return;
				try {
					connection.send(JSON.stringify(this.context.activeLobbySettings));
				} catch (error) {
					console.warn('failed to send lobby settings: ', error);
				}
			}, 1000);
		});

		connection.on('iceStateChange', (iceState: RTCIceConnectionState) => {
			if (this.peers.get(peer) !== connection) return;
			if (iceState === 'failed' || iceState === 'closed') {
				this.retryPeer(peer, connection, `ICE ${iceState}`);
				return;
			}
			if (iceState === 'connected' || iceState === 'completed') {
				this.clearPeerTimer(this.iceDisconnectTimers, peer);
				return;
			}

			if (iceState === 'disconnected' && !this.iceDisconnectTimers.has(peer)) {
				this.iceDisconnectTimers.set(
					peer,
					setTimeout(() => this.retryPeer(peer, connection, 'ICE stayed disconnected'), ICE_DISCONNECT_TIMEOUT_MS)
				);
			}
		});

		connection.on('stream', (stream: MediaStream) => {
			if (this.peers.get(peer) !== connection) return;
			this.emit('peerStream', peer, stream);
		});

		connection.on('signal', (data) => {
			if (this.peers.get(peer) !== connection || !this.socket?.connected) return;
			this.socket.emit('signal', { data: { ...data, connectionId }, to: peer });
		});

		connection.on('data', (data) => {
			if (this.peers.get(peer) !== connection) return;
			try {
				this.emit('peerData', peer, JSON.parse(data) as Record<string, unknown>);
			} catch (error) {
				console.warn('Failed to parse peer data', error);
			}
		});

		connection.on('close', () => this.retryPeer(peer, connection, 'connection closed'));

		connection.on('error', (error) => {
			this.retryPeer(peer, connection, error.message);
		});

		return connection;
	}
}
