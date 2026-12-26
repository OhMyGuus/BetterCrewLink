export const defaultVoiceServer = 'https://bettercrewl.ink';
export const serverNameLimit = 64;

export interface VoiceServer {
	url: string;
	name: string;
	favorite: boolean;
	iceProfile: string;
}

export type ServerChange =
	{ action: 'use'; original: string; entry: VoiceServer } | { action: 'remove'; original: string };

export interface ServerBook {
	serverURL: string;
	voiceServers: VoiceServer[];
}

/** Normalize equivalent HTTP and WebSocket origins before comparing or connecting. */
export function serverOrigin(value: unknown): string | undefined {
	if (typeof value !== 'string') return;
	const input = value.trim();
	if (!/^(?:https?|wss?):\/\/(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d+)?\/?$/i.test(input)) return;
	try {
		const url = new URL(input);
		if (url.hostname === 'discord.gg' || url.hostname.endsWith('.') || url.port === '0') return;
		return url.origin.replace(/^ws/, 'http');
	} catch {
		return;
	}
}

export function newServer(url = ''): VoiceServer {
	return { url, name: '', favorite: false, iceProfile: '' };
}

function readEntry(value: unknown): VoiceServer | undefined {
	if (typeof value === 'string') value = newServer(value);
	if (!value || typeof value !== 'object' || !('url' in value)) return;
	const url = serverOrigin(value.url);
	if (!url) return;
	const name = 'name' in value && typeof value.name === 'string' ? value.name.trim() : '';
	const iceProfile = 'iceProfile' in value && typeof value.iceProfile === 'string' ? value.iceProfile : '';
	if (name.length > serverNameLimit || iceProfile.length > serverNameLimit) return;
	return { url, name, favorite: 'favorite' in value && value.favorite === true, iceProfile };
}

/** The active server is first, followed by previously selected origins in recency order. */
export function readServerBook(current: unknown, saved: unknown): ServerBook {
	const serverURL = serverOrigin(current) ?? defaultVoiceServer;
	const entries = new Map<string, VoiceServer>();
	if (Array.isArray(saved)) {
		for (const item of saved) {
			const entry = readEntry(item);
			if (entry && !entries.has(entry.url)) entries.set(entry.url, entry);
		}
	}
	const active = entries.get(serverURL) ?? newServer(serverURL);
	entries.delete(serverURL);
	return { serverURL, voiceServers: [active, ...entries.values()] };
}

export function sortedServers(book: ServerBook): VoiceServer[] {
	return [...book.voiceServers].sort((a, b) => Number(b.favorite) - Number(a.favorite));
}

export function serverConflict(book: ServerBook, original: string, value: string): boolean {
	const url = serverOrigin(value);
	return original !== url && book.voiceServers.some((item) => item.url === url);
}

export function changeServer(book: ServerBook, change: ServerChange): ServerBook | undefined {
	if (!change || typeof change.original !== 'string') return;
	const { original } = change;
	const rest = book.voiceServers.filter((item) => item.url !== original);
	if (original && rest.length === book.voiceServers.length) return;
	if (change.action === 'remove') {
		if (!original || original === book.serverURL) return;
		return { serverURL: book.serverURL, voiceServers: rest };
	}
	if (change.action !== 'use') return;
	const entry = readEntry(change.entry);
	if (!entry || serverConflict(book, original, entry.url)) return;
	return { serverURL: entry.url, voiceServers: [entry, ...rest] };
}
