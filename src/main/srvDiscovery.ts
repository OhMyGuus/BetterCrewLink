import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { SrvRecord } from 'node:dns';
import { validHostname } from '../common/iceProfiles';

const resolver = new Resolver({ timeout: 2500, tries: 1 });

export async function discoverServer(
	input: string,
	lookup: (name: string) => Promise<SrvRecord[]> = (name) => resolver.resolveSrv(name),
	random = Math.random
): Promise<string | null> {
	if (typeof input !== 'string' || !/^https?:\/\/[a-z0-9.-]+\/?$/i.test(input) || !URL.canParse(input)) return null;
	const { protocol, hostname } = new URL(input);
	if (!validHostname(hostname) || isIP(hostname) || !hostname.includes('.')) return null;
	const records = await lookup('_bettercrewlink._tcp.' + hostname);
	if (!records.length) return null;
	const priority = Math.min(...records.map((r) => r.priority));
	const choices = records.filter((r) => r.priority === priority);
	const total = choices.reduce((sum, r) => sum + r.weight, 0);
	let draw = random() * (total || choices.length);
	const target = choices.find((r) => (draw -= total ? r.weight : 1) < 0);
	if (!target || target.port < 1 || target.port > 65535) return null;
	const host = target.name.replace(/\.$/, '').toLowerCase();
	if (!validHostname(host) || !host.includes('.') || isIP(host) || host === 'discord.gg') return null;
	return new URL(protocol + '//' + host + ':' + target.port).origin;
}
