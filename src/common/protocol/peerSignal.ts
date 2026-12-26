export function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface Candidate {
	candidate?: string;
	sdpMLineIndex?: number | null;
	sdpMid?: string | null;
	usernameFragment?: string | null;
}

export type PeerSignal = (
	{ type: 'offer'; sdp: string } | { type: 'answer'; sdp: string } | { type: 'candidate'; candidate: Candidate }
) & { connectionId?: string };

function isCandidate(value: unknown): value is Candidate {
	if (!record(value)) return false;
	const { candidate, sdpMLineIndex, sdpMid, usernameFragment } = value;
	return (
		typeof candidate === 'string' &&
		(sdpMLineIndex == null || (Number.isInteger(sdpMLineIndex) && Number(sdpMLineIndex) >= 0)) &&
		(sdpMid == null || typeof sdpMid === 'string') &&
		(usernameFragment == null || typeof usernameFragment === 'string')
	);
}

export function isPeerSignal(data: unknown): data is PeerSignal {
	if (!record(data) || (data.connectionId !== undefined && typeof data.connectionId !== 'string')) return false;
	if ('gameState' in data || 'mobilePlayerInfo' in data || 'mobileHostInfo' in data || 'overlayState' in data)
		return false;
	if (data.type === 'candidate') return isCandidate(data.candidate);
	return (data.type === 'offer' || data.type === 'answer') && typeof data.sdp === 'string' && data.sdp.length > 0;
}

interface Negotiation {
	offer?: string;
	connectionId?: string;
	peer?: { initiator: boolean; connectionState: string; awaitingRelayPair?: boolean };
	localId: string;
	remoteId: string;
}

/** The lower socket ID keeps its outgoing offer when both peers initiate. */
export function acceptsSignal(signal: PeerSignal, current: Negotiation): boolean {
	const { offer, connectionId, peer, localId, remoteId } = current;
	if (signal.type === 'offer') {
		if (peer && offer === signal.sdp && signal.connectionId === connectionId) return false;
		// Once the answer is applied, a fresh relay offer replaces a stalled pair without glare.
		if (peer?.awaitingRelayPair && connectionId && signal.connectionId && signal.connectionId !== connectionId)
			return true;
		return !(
			peer?.initiator &&
			(peer.connectionState === 'new' || peer.connectionState === 'connecting') &&
			localId < remoteId
		);
	}
	if (!peer || (signal.connectionId !== undefined && signal.connectionId !== connectionId)) return false;
	return signal.type !== 'answer' || peer.initiator;
}
