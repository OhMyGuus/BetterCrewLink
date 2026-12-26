export const linkProtocol = 'bettercrewlink';

export function linkedServer(args: string[]): string | undefined {
	const links = args.filter((arg) => arg.toLowerCase().startsWith(linkProtocol + ':'));
	if (links.length !== 1) return;
	const match = /^bettercrewlink:(?:\/\/open\/?)?\?server=([^&#\s]+)$/i.exec(links[0]);
	if (!match) return;
	try {
		const value = decodeURIComponent(match[1]);
		if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value)) return;
		const url = new URL(value);
		if (url.hostname === 'discord.gg' || url.hostname.endsWith('.') || url.port === '0') return;
		return url.origin;
	} catch {
		return;
	}
}
