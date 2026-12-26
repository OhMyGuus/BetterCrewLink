import type { PeerSignal } from './peerSignal';
import type { MobileFrame } from './mobileFrame';

export interface Client {
	playerId: number;
	clientId: number;
}

export interface Listing {
	id: number;
	title: string;
	host: string;
	current_players: number;
	max_players: number;
	language: string;
	mods: string;
	isPublic: boolean;
	mobileHost?: boolean;
	isPublic2?: boolean;
	server?: string;
	gameState: number;
	stateTime: number;
}

export interface PeerConfig {
	relayPacketTimeMs?: 20 | 40;
	forceRelayOnly: boolean;
	iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}

export interface IncomingSignal {
	from: string;
	client?: Client;
	data: unknown;
}

export type SignalBody =
	| PeerSignal
	| MobileFrame
	| { mobileHostInfo: { isHostingMobile: boolean; isGameHost: boolean } }
	| { mobilePlayerInfo: { code: string; askingForHost: true } }
	| { overlayState: object };

export const signalingVersion = 1;

export interface VoiceCapabilities {
	signaling: number;
	mobileFrame: number;
}

export interface ClientEvents {
	voice_capabilities: (reply: (features: VoiceCapabilities) => void) => void;
	join: (code: string, playerId: number, clientId: number, hostOrUsername?: boolean | string) => void;
	leave: () => void;
	id: (playerId: number, clientId: number, friendCode?: string, playerUid?: string, identifier?: string) => void;
	signal: (signal: { to: string; data: SignalBody }) => void;
	setHost: (code: string, clientId: number) => void;
	VAD: (activity: boolean) => void;
	lobby: (code: string, listing: Omit<Listing, 'stateTime'>) => void;
	remove_lobby: (code: string) => void;
	lobbybrowser: (open: boolean) => void;
	join_lobby: (id: number, reply: (status: number, message: string, server?: string, lobby?: Listing) => void) => void;
	join_mobile_lobby: (id: number, reply: (status: number, message: string) => void) => void;
	gameinfo: (info: object) => void;
}

export interface ServerEvents {
	error: (error: string | { message?: string }) => void;
	clientPeerConfig: (config: PeerConfig) => void;
	setClients: (clients: Record<string, Client>) => void;
	setClient: (peer: string, client: Client) => void;
	setHost: (hostId: number) => void;
	join: (peer: string, client: Client) => void;
	signal: (signal: IncomingSignal) => void;
	VAD: (message: { activity: boolean; client: Client; socketId: string }) => void;
	new_lobbies: (list: Listing[]) => void;
	update_lobby: (listing: Listing) => void;
	remove_lobby: (id: number) => void;
}
