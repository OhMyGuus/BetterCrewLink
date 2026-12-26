import { validIceUrl } from '../../common/iceProfiles';
import type { ClientPeerConfig } from '../voice/types';

export function peerConfigError(config: ClientPeerConfig): string | undefined {
	if (typeof config?.forceRelayOnly !== 'boolean') return 'forceRelayOnly must be a boolean.';
	if (!Array.isArray(config.iceServers)) return 'iceServers must be an array.';
	for (const [index, server] of config.iceServers.entries()) {
		const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
		if (!urls.length || !urls.every(validIceUrl)) return `Invalid STUN or TURN address at iceServers[${index}].`;
		for (const field of ['username', 'credential'] as const) {
			if (server[field] !== undefined && typeof server[field] !== 'string')
				return `iceServers[${index}].${field} must be a string.`;
		}
	}
}
