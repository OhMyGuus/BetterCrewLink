export interface IceProfile {
	name: string;
	urls: string[];
	username: string;
	credential: string;
}

export interface IceBook {
	selected: string;
	profiles: IceProfile[];
}

export function validHostname(name: string): boolean {
	return name.length <= 253 && name.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export function isRelayUrl(urls: RTCIceServer['urls']): boolean {
	return (Array.isArray(urls) ? urls : [urls]).some((url) => /^turns?:/i.test(url));
}

export function validIceUrl(value: string): boolean {
	if (typeof value !== 'string') return false;
	const parsed = /^(stun|turn|turns):(\[[a-f0-9:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?(?:\?transport=(tcp|udp))?$/i.exec(
		value
	);
	if (!parsed) return false;
	const [, scheme, host, port, transport] = parsed;
	if (port !== undefined && (+port < 1 || +port > 65535)) return false;
	if (scheme.toLowerCase() === 'stun' && transport) return false;
	if (scheme.toLowerCase() === 'turns' && transport?.toLowerCase() === 'udp') return false;
	if (!host.startsWith('[') && !validHostname(host)) return false;
	return URL.canParse('http://' + host);
}

function validProfile(profile: IceProfile): boolean {
	if (!profile || typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 64) return false;
	const { urls, username, credential } = profile;
	if (!Array.isArray(urls) || !urls.length || urls.length > 16 || !urls.every(validIceUrl)) return false;
	if (typeof username !== 'string' || typeof credential !== 'string') return false;
	return isRelayUrl(urls) ? Boolean(username.trim() && credential) : !username && !credential;
}

export function validBook(book: unknown): book is IceBook {
	if (
		!book ||
		typeof book !== 'object' ||
		!('selected' in book) ||
		!('profiles' in book) ||
		typeof book.selected !== 'string' ||
		!Array.isArray(book.profiles) ||
		book.profiles.length > 32 ||
		!book.profiles.every(validProfile)
	)
		return false;
	const names = new Set(book.profiles.map((p) => p.name));
	return names.size === book.profiles.length && (!book.selected || names.has(book.selected));
}

export function iceServers(profile: IceProfile): RTCIceServer[] {
	return profile.urls.map((url) => {
		const urls = url.toLowerCase();
		return isRelayUrl(urls) ? { urls, username: profile.username, credential: profile.credential } : { urls };
	});
}

export function chooseIce(
	server: RTCConfiguration,
	local: RTCIceServer[] | undefined,
	natFix: boolean
): RTCConfiguration {
	if (server.iceTransportPolicy === 'relay') return server;
	if (!local?.length || (natFix && !local.some((s) => isRelayUrl(s.urls))))
		return natFix ? { ...server, iceTransportPolicy: 'relay' } : server;
	return { iceServers: local, iceTransportPolicy: natFix ? 'relay' : 'all' };
}
