import { expect, it } from 'vitest';
import {
	changeServer,
	defaultVoiceServer,
	newServer,
	readServerBook,
	sortedServers,
	serverOrigin,
} from '../src/common/serverBook';

it('retains the active origin and deduplicates legacy HTTP and WebSocket servers', () => {
	const book = readServerBook('HTTPS://VOICE.EXAMPLE:443/', [
		defaultVoiceServer,
		'wss://VOICE.example/',
		'https://voice.example',
		null,
		{ url: 'http://voice.example:8080', name: ' LAN ', credentials: 'discard' },
	]);
	expect(book.serverURL).toBe('https://voice.example');
	expect(book.voiceServers).toEqual([
		newServer('https://voice.example'),
		newServer(defaultVoiceServer),
		{ ...newServer('http://voice.example:8080'), name: 'LAN' },
	]);
	expect(serverOrigin('ws://[::1]:8080/')).toBe('http://[::1]:8080');
});

it('rejects credentials, invalid ports and URLs with ambiguous or additional components', () => {
	for (const url of [
		'ftp://a',
		'https://u@a',
		'https://a/path',
		'https://a:0',
		'http://a:99999',
		'https://a?x',
		'http://a#x',
		'https://a/..',
		'http://discord.gg/',
		'http://foo\\bar',
		'https://host.',
		'http://a b',
	]) {
		expect(serverOrigin(url)).toBeUndefined();
	}
});

it('sorts favorites first without losing selection order, ICE bindings or the original data', () => {
	const favorite = { ...newServer('https://team.example'), favorite: true, name: 'Team', iceProfile: 'relay' };
	const book = readServerBook(defaultVoiceServer, [favorite, 'https://other.example']);
	const recent = changeServer(book, { action: 'use', original: '', entry: newServer('https://voice.example') })!;
	expect(sortedServers(recent).map((item) => item.url)).toEqual([
		favorite.url,
		'https://voice.example',
		defaultVoiceServer,
		'https://other.example',
	]);
	expect(book.voiceServers[0].url).toBe(defaultVoiceServer);
	const selected = readServerBook(favorite.url, recent.voiceServers);
	expect(selected.voiceServers[0]).toEqual(favorite);
	const edited = changeServer(selected, {
		action: 'use',
		original: favorite.url,
		entry: { ...favorite, url: 'https://new.example' },
	})!;
	expect(edited.voiceServers[0].iceProfile).toBe('relay');
	expect(edited.voiceServers.some((server) => server.url === favorite.url)).toBe(false);
	const removed = changeServer(edited, { action: 'remove', original: defaultVoiceServer })!;
	expect(removed.voiceServers.length).toBe(3);
	expect(removed.serverURL).toBe('https://new.example');
});

it('protects the active entry and refuses stale edits, duplicate targets and malformed updates', () => {
	const book = readServerBook(defaultVoiceServer, ['https://other.example']);
	expect(changeServer(book, { action: 'remove', original: defaultVoiceServer })).toBeUndefined();
	expect(
		changeServer(book, { action: 'use', original: 'https://gone.example', entry: newServer('http://example.org') })
	).toBeUndefined();
	expect(
		changeServer(book, { action: 'use', original: defaultVoiceServer, entry: newServer('https://OTHER.example:443/') })
	).toBeUndefined();
	expect(
		changeServer(book, { action: 'use', original: '', entry: newServer('https://guest@other.example') })
	).toBeUndefined();
	expect(
		changeServer(book, { action: 'use', original: '', entry: { ...newServer('http://a'), name: 'a'.repeat(65) } })
	).toBeUndefined();
});
