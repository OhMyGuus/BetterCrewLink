import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IpcHandlerMessages } from '../src/common/ipc-messages';
import { defaultVoiceServer, newServer, type ServerChange } from '../src/common/serverBook';
import { initSettingsIpc, serverIceBinding, setVoiceServer } from '../src/main/settingsStore';

const { data, handlers, settings, main } = vi.hoisted(() => ({
	data: new Map<string, unknown>(),
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	settings: { webContents: { send: vi.fn() } },
	main: { webContents: { send: vi.fn() } },
}));
vi.mock('electron', () => ({
	ipcMain: { handle: handlers.set.bind(handlers), on: handlers.set.bind(handlers) },
	BrowserWindow: { getAllWindows: () => [settings, main] },
}));
vi.mock('electron-store', () => ({
	default: class {
		get(key: string) {
			return data.get(key);
		}
		get store() {
			return Object.fromEntries(data);
		}
		delete(key: string) {
			data.delete(key);
		}
		set(key: string | Record<string, unknown>, value: unknown) {
			if (typeof key === 'string') data.set(key, value);
			else for (const [name, field] of Object.entries(key)) data.set(name, field);
		}
	},
}));

const team = { ...newServer('https://team.example'), name: 'Team', favorite: true, iceProfile: 'relay' };
const use: ServerChange = { action: 'use', original: '', entry: team };
const change = (current: string, command: ServerChange, sender = settings.webContents) =>
	handlers.get(IpcHandlerMessages.SERVER_CHANGE)!({ sender }, current, command);

beforeEach(() => {
	vi.stubGlobal('settingsWindow', settings);
	vi.stubGlobal('mainWindow', main);
	data.set('serverURL', defaultVoiceServer);
});
afterEach(() => {
	data.clear();
	handlers.clear();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it('migrates a URL list and rejects stale or unauthorized writes', () => {
	data.set('serverURLs', [defaultVoiceServer, team.url, 'https://TEAM.example/']);
	initSettingsIpc();
	expect(data.has('serverURLs')).toBe(false);
	expect(data.get('voiceServers')).toEqual([newServer(defaultVoiceServer), newServer(team.url)]);
	expect(change(defaultVoiceServer, { ...use, original: team.url }, main.webContents)).toBe(false);
	setVoiceServer('https://from-link.example');
	expect(change(defaultVoiceServer, { ...use, original: team.url })).toBe(false);
	expect(data.get('serverURL')).toBe('https://from-link.example');
});

it('broadcasts paired settings atomically and refreshes ICE only for a changed binding', () => {
	initSettingsIpc();
	expect(change(defaultVoiceServer, use)).toBe(true);
	expect(main.webContents.send.mock.calls).toEqual([
		['settings:changed', { serverURL: team.url, voiceServers: [team, newServer(defaultVoiceServer)] }],
	]);
	expect(serverIceBinding.active()).toBe('relay');
	const edit: ServerChange = { action: 'use', original: team.url, entry: { ...team, iceProfile: 'office' } };
	expect(change(team.url, edit)).toBe(true);
	expect(main.webContents.send).toHaveBeenLastCalledWith('ICE_CHANGED');
	setVoiceServer(defaultVoiceServer);
	expect(serverIceBinding.active()).toBe('');
	setVoiceServer(team.url);
	expect(serverIceBinding.active()).toBe('office');
	serverIceBinding.retain(new Set(['relay']));
	expect(serverIceBinding.active()).toBe('');
});
