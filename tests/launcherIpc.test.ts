import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import { links } from '../src/common/externalLinks';
import { DefaultGamePlatforms, GamePlatform } from '../src/common/GamePlatform';
import { IpcMessages } from '../src/common/ipc-messages';
import { initializeIpcHandlers, initializeIpcListeners } from '../src/main/ipc-handlers';
import { lockRenderer } from '../src/main/rendererSecurity';

const { channels, openExternal } = vi.hoisted(() => ({
	channels: new Map<string, (...args: unknown[]) => unknown>(),
	openExternal: vi.fn(async (_url: string) => undefined),
}));
vi.mock('electron', () => ({
	ipcMain: { handle: channels.set.bind(channels), on: channels.set.bind(channels) },
	shell: { openExternal },
}));
vi.mock('os', () => ({ platform: () => 'win32' }));
vi.mock('registry-js', () => ({
	default: { HKEY: {}, enumerateKeys: () => [], enumerateValues: () => [{ name: 'URL Protocol' }] },
}));
vi.mock('../src/main/settingsStore', () => ({ settingsStore: { get: () => ({}) } }));

function frame() {
	const entry = new URL('file:///bcl/index.html');
	const sender = Object.assign(new EventEmitter(), {
		isDestroyed: () => false,
		mainFrame: {},
		getURL: () => entry.href,
		setWindowOpenHandler: vi.fn(),
	});
	lockRenderer(sender as unknown as WebContents, entry);
	return { sender, senderFrame: sender.mainFrame };
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	channels.clear();
});

it('resolves a known game key only when the main window requests it', async () => {
	const main = frame();
	vi.stubGlobal('mainWindow', { webContents: main.sender });
	initializeIpcHandlers();
	initializeIpcListeners();
	await channels.get(IpcMessages.REQUEST_PLATFORMS_AVAILABLE)!(main);
	const launch = channels.get(IpcMessages.OPEN_AMONG_US_GAME)!;
	await launch(main, DefaultGamePlatforms.STEAM);
	await launch(frame(), GamePlatform.STEAM);
	await launch({ ...main, senderFrame: {} }, GamePlatform.STEAM);
	expect(openExternal).not.toHaveBeenCalled();
	for (const key of [GamePlatform.STEAM, GamePlatform.EPIC]) {
		await launch(main, key);
		expect(openExternal).toHaveBeenLastCalledWith(DefaultGamePlatforms[key].runPath);
	}
});

it('only forwards the exact links used by the app', async () => {
	initializeIpcHandlers();
	const open = channels.get('open-external')!;
	const main = frame();
	await open(main, 'https://example.org/');
	await open(main, links.repository + '/other');
	expect(openExternal).not.toHaveBeenCalled();
	for (const link of Object.values(links)) {
		await open(main, link);
		expect(openExternal).toHaveBeenLastCalledWith(link);
	}
});
