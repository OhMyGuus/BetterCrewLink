import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { IpcHandlerMessages as Channel } from '../src/common/ipc-messages';
import { registerNetworkSettings } from '../src/main/networkSettings';
import { registerOverlayPlacement } from '../src/main/overlayPlacement';

const { handlers, storage, available, seal } = vi.hoisted(() => ({
	handlers: new Map<string, (event: { sender: object }, value?: unknown) => unknown>(),
	storage: new Map<string, unknown>(),
	available: vi.fn(async () => true),
	seal: vi.fn(async (_text: string) => Buffer.from('sealed')),
}));
vi.mock('electron', () => ({
	ipcMain: { handle: handlers.set.bind(handlers), on: handlers.set.bind(handlers) },
	safeStorage: {
		isAsyncEncryptionAvailable: available,
		getSelectedStorageBackend: () => 'keyring',
		encryptStringAsync: seal,
		decryptStringAsync: async () => ({ result: seal.mock.calls[0][0] }),
	},
}));
vi.mock('electron-store', () => ({
	default: class {
		constructor() {
			return storage;
		}
	},
}));

function windowStub() {
	return Object.assign(new EventEmitter(), {
		webContents: { send: vi.fn() },
		isDestroyed: () => false,
		isVisible: () => true,
		setIgnoreMouseEvents: vi.fn(),
	});
}
const settings = windowStub(),
	overlay = windowStub(),
	main = windowStub();
function invoke(name: string, win: ReturnType<typeof windowStub>, value?: unknown) {
	return handlers.get(name)!({ sender: win.webContents }, value);
}
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('settingsWindow', settings);
	vi.stubGlobal('overlay', overlay);
	vi.stubGlobal('mainWindow', main);
	registerNetworkSettings();
	registerOverlayPlacement();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	handlers.clear();
	storage.clear();
});
const profile = { name: 'relay', urls: ['turn:example.org'], username: 'user', credential: 'test' };
const book = { selected: 'relay', profiles: [profile] };
it('limits profile access and only notifies the voice window without secrets', async () => {
	expect(await invoke(Channel.ICE_PROFILES, main, book)).toBeNull();
	expect(await invoke(Channel.ICE_PROFILES, settings, book)).toBe(true);
	expect(storage.get('book')).toBe(Buffer.from('sealed').toString('base64'));
	expect(main.webContents.send.mock.calls).toEqual([['ICE_CHANGED']]);
	expect(await invoke(Channel.ICE_PROFILES, settings)).toEqual(book);
	expect(await invoke(Channel.ACTIVE_ICE, overlay)).toBeUndefined();
	expect(await invoke(Channel.ACTIVE_ICE, main)).toEqual([
		{ urls: 'turn:example.org', username: 'user', credential: 'test' },
	]);
	invoke('settings:clear', settings);
	expect(await invoke(Channel.ACTIVE_ICE, main)).toBeUndefined();
});
it('prevents insecure persistence and stale saves after reset', async () => {
	available.mockResolvedValueOnce(false);
	await expect(invoke(Channel.ICE_PROFILES, settings, book)).rejects.toThrow('Secure storage');
	expect(storage.size).toBe(0);
	const pending = invoke(Channel.ICE_PROFILES, settings, book);
	invoke('settings:clear', settings);
	expect(await pending).toBe(false);
	expect(storage.size).toBe(0);
});
it('selects only the active server override and returns profile names without credentials', async () => {
	const retain = vi.fn();
	let active = 'local';
	registerNetworkSettings({ active: () => active, retain });
	const local = { name: 'local', urls: ['stun:lan.example'], username: '', credential: '' };
	expect(await invoke(Channel.ICE_PROFILES, settings, { ...book, profiles: [profile, local] })).toBe(true);
	expect(retain).toHaveBeenCalledWith(new Set(['relay', 'local']));
	expect(await invoke(Channel.ICE_PROFILE_NAMES, main)).toBeNull();
	expect(await invoke(Channel.ICE_PROFILE_NAMES, settings)).toEqual(['relay', 'local']);
	expect(await invoke(Channel.ACTIVE_ICE, main)).toEqual([{ urls: 'stun:lan.example' }]);
	active = '';
	expect(await invoke(Channel.ACTIVE_ICE, main)).toEqual([
		{ urls: 'turn:example.org', username: 'user', credential: 'test' },
	]);
});
it.each(['timeout', 'hide', 'close', 'drop'])('releases mouse capture on %s', (reason) => {
	expect(invoke(Channel.EDIT_OVERLAY, main, true)).toBe(false);
	expect(invoke(Channel.EDIT_OVERLAY, settings, true)).toBe(true);
	expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
	if (reason === 'timeout') vi.advanceTimersByTime(20000);
	else if (reason === 'hide') overlay.emit('hide');
	else if (reason === 'close') settings.emit('closed');
	else invoke(Channel.EDIT_OVERLAY, overlay, false);
	expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
	expect(vi.getTimerCount()).toBe(0);
	expect(overlay.listenerCount('hide')).toBe(0);
	expect(settings.listenerCount('closed')).toBe(0);
});
