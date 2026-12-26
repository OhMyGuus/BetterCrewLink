import { expect, it } from 'vitest';
import { linkedServer } from '../src/main/serverLink';

it('accepts a single HTTPS origin in a server link', () => {
	expect(linkedServer(['app.exe', 'bettercrewlink://open?server=https%3A%2F%2FVoice.example.org%3A9736%2F'])).toBe(
		'https://voice.example.org:9736'
	);
	expect(linkedServer(['bettercrewlink:?server=https://voice.example.org'])).toBe('https://voice.example.org');
});

it.each([
	'http://example.org',
	'https://user@example.org',
	'https://example.org/path',
	'https://example.org?x=1',
	'https://example.org#hash',
	'file:///c:/',
	'https://discord.gg',
	'https://example.org:65536',
	'%ff',
	'https://example.org&server=https://other.org',
])('ignores a non-origin or ambiguous link %s', (value) => {
	expect(linkedServer(['bettercrewlink://open?server=' + value])).toBeUndefined();
});

it('does not change servers for a plain launch, unknown verb or multiple links', () => {
	const link = 'bettercrewlink://open?server=https://voice.example.org';
	expect(linkedServer(['bettercrewlink://open'])).toBeUndefined();
	expect(linkedServer([link, link])).toBeUndefined();
	expect(linkedServer([link.replace('open', 'other')])).toBeUndefined();
});
