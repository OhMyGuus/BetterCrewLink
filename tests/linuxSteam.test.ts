import { beforeEach, expect, it, vi } from 'vitest';
import { hasLinuxSteamGame } from '../src/main/linuxSteam';

const files = vi.hoisted(() => new Map<string, string>());
vi.mock('node:os', () => ({ homedir: () => '/home/deck' }));
vi.mock('node:fs/promises', () => ({
	readFile: async (file: string) => {
		if (!files.has(file)) throw Object.assign(new Error(file), { code: 'ENOENT' });
		return files.get(file);
	},
}));
const steam = '/home/deck/.local/share/Steam/steamapps';
const manifest = 'appmanifest_945360.acf';
const game = '"AppState"\n{\n"appid" "945360"\n"StateFlags" "6"\n}';
beforeEach(() => files.clear());

it.each([steam, '/home/deck/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps'])(
	'detects installed games awaiting updates in %s without a registry',
	async (apps) => {
		files.set(`${apps}/${manifest}`, game);
		expect(await hasLinuxSteamGame()).toBe(true);
	}
);

it.each(['"/run/media/deck/SD Card"', '{\n"path" "/run/media/deck/SD Card"\n}'])(
	'checks externally mounted libraries in Steam format %s',
	async (entry) => {
		files.set(`${steam}/libraryfolders.vdf`, `"LibraryFolders"\n{\n"1" ${entry}\n}`);
		expect(await hasLinuxSteamGame()).toBe(false);
		files.set(`/run/media/deck/SD Card/steamapps/${manifest}`, game);
		expect(await hasLinuxSteamGame()).toBe(true);
	}
);

it('keeps registry fallback when a library is malformed', async () => {
	files.set(`${steam}/libraryfolders.vdf`, '"libraryfolders"\n{');
	files.set(
		'/home/deck/.steam/registry.vdf',
		'"Registry" {"HKCU" {"Software" {"Valve" {"Steam" {"Apps" {"945360" {"installed" "1"}}}}}}}'
	);
	expect(await hasLinuxSteamGame()).toBe(true);
});

it.each([game.replace('945360', '1'), game.replace('"6"', '"2"')])(
	'rejects unrelated or uninstalled manifests',
	async (contents) => {
		files.set(`${steam}/${manifest}`, contents);
		expect(await hasLinuxSteamGame()).toBe(false);
	}
);
