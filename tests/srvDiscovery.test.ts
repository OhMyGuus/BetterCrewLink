import { it, expect, vi } from 'vitest';
import { discoverServer } from '../src/main/srvDiscovery';

const a = { name: 'voice.example.org.', port: 9736, priority: 5, weight: 1 };
it('keeps HTTPS, honors priority and uses weight among equal priorities', async () => {
	const resolve = vi.fn(async () => [
		{ ...a, priority: 10, weight: 100 },
		a,
		{ ...a, name: 'second.example.org', weight: 3 },
	]);
	expect(await discoverServer('https://example.org', resolve, () => 0.8)).toBe('https://second.example.org:9736');
	expect(resolve).toHaveBeenCalledWith('_bettercrewlink._tcp.example.org');
	expect(await discoverServer('http://example.org/', resolve, () => 0)).toBe('http://voice.example.org:9736');
});
it.each([
	'https://example.org:443',
	'http://example.org:9000',
	'http://127.0.0.1',
	'https://[::1]',
	'https://user@example.org',
	'https://example.org/path',
	'ftp://example.org',
])('preserves explicit or ineligible endpoint %s', async (input) => {
	const resolve = vi.fn();
	expect(await discoverServer(input, resolve)).toBeNull();
	expect(resolve).not.toHaveBeenCalled();
});
it('does not redirect to disabled, empty or malformed targets', async () => {
	for (const name of ['.', '', 'test.example.org:200', 'test.example.org/path', 'a@b.org', 'discord.gg'])
		expect(await discoverServer('https://example.org', async () => [{ ...a, name }])).toBeNull();
	expect(await discoverServer('https://example.org', async () => [])).toBeNull();
});
