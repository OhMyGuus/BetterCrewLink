import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const directory = join(process.cwd(), 'static', 'locales');
const read = (locale: string): unknown => JSON.parse(readFileSync(join(directory, locale, 'translation.json'), 'utf8'));

function messages(value: unknown, path = ''): [string, string][] {
	if (typeof value === 'string') return [[path, value]];
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid translation at ' + path);
	return Object.entries(value).flatMap(([key, child]) => messages(child, path ? path + '.' + key : key));
}

const variables = (text: string) => (text.match(/{{[^{}]+}}/g) ?? []).sort();
const english = messages(read('en'));
const locales = readdirSync(directory, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name);
it.each(locales)('provides every English message and preserves placeholders in %s', (locale) => {
	const actual = new Map(messages(read(locale)));
	for (const [key, source] of english) {
		const translated = actual.get(key)?.trim() ?? '';
		expect(translated, key).not.toBe('');
		expect(variables(translated), key).toEqual(variables(source));
	}
});
