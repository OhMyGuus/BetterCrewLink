import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix as path } from 'node:path';
import vdfParser from 'vdf-parser';

const gameId = '945360';
const fullyInstalled = 4;

async function readVdf(file: string): Promise<unknown> {
	try {
		return vdfParser.parse(await readFile(file, 'utf8'), false);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Cannot read Steam metadata', file);
		return undefined;
	}
}

function field(node: unknown, ...keys: string[]): unknown {
	for (const key of keys) {
		if (!node || typeof node !== 'object') return undefined;
		node = Object.entries(node).find(([name]) => name.toLowerCase() === key)?.[1];
	}
	return node;
}

async function hasManifest(root: string) {
	const manifest = await readVdf(path.join(root, 'steamapps', `appmanifest_${gameId}.acf`));
	const state = field(manifest, 'appstate');
	return field(state, 'appid') === gameId && (Number(field(state, 'stateflags')) & fullyInstalled) !== 0;
}

export async function hasLinuxSteamGame(): Promise<boolean> {
	const home = homedir();
	const flatpak = path.join(home, '.var/app/com.valvesoftware.Steam');
	const roots = new Set([
		path.join(home, '.local/share/Steam'),
		path.join(home, '.steam/steam'),
		path.join(home, '.steam/root'),
		path.join(flatpak, '.local/share/Steam'),
	]);
	if (process.env.XDG_DATA_HOME) roots.add(path.join(process.env.XDG_DATA_HOME, 'Steam'));
	const libraries = new Set<string>();
	for (const root of roots) {
		if (await hasManifest(root)) return true;
		const folders = field(await readVdf(path.join(root, 'steamapps/libraryfolders.vdf')), 'libraryfolders');
		if (!folders || typeof folders !== 'object') continue;
		for (const [key, entry] of Object.entries(folders)) {
			if (!/^\d+$/.test(key)) continue;
			const folder = typeof entry === 'string' ? entry : field(entry, 'path');
			if (typeof folder === 'string' && path.isAbsolute(folder) && !roots.has(folder)) libraries.add(folder);
		}
	}
	for (const library of libraries) {
		if (await hasManifest(library)) return true;
	}
	for (const base of [home, flatpak]) {
		const registry = await readVdf(path.join(base, '.steam/registry.vdf'));
		if (field(registry, 'registry', 'hkcu', 'software', 'valve', 'steam', 'apps', gameId, 'installed') === '1')
			return true;
	}
	return false;
}
