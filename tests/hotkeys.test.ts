import { afterEach, expect, it, vi } from 'vitest';
import { IpcHandlerMessages, IpcRendererMessages } from '../src/common/ipc-messages';

const { handlers, keys, settings } = vi.hoisted(() => ({
	handlers: new Map<string, (event?: unknown) => Promise<void>>(),
	keys: new Map<string, (id: number) => void>(),
	settings: new Map<string, string>(),
}));
vi.mock('electron', () => ({
	app: {},
	ipcMain: { handle: handlers.set.bind(handlers), on: handlers.set.bind(handlers) },
}));
vi.mock('node-keyboard-watcher', () => ({
	default: { keyboardWatcher: { on: keys.set.bind(keys), addKeyHook: vi.fn(), start: vi.fn() } },
}));
vi.mock('electron-store', () => ({
	default: class {
		get(key: string, fallback: string) {
			return settings.get(key) ?? fallback;
		}
	},
}));
vi.mock('../src/main/GameReader', () => ({
	default: class {
		loadedMod = { id: 'NONE' };
		async loop() {
			return null;
		}
	},
}));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('matches numpad keys, releases held PTT on reset and toggles only once per key release', async () => {
	vi.useFakeTimers();
	const win = {
		isFocused: vi.fn(() => false),
		isMinimized: () => true,
		focus: vi.fn(),
		show: vi.fn(),
		minimize: vi.fn(),
		restore: vi.fn(),
	};
	vi.stubGlobal('mainWindow', win);
	await import('../src/main/hook');
	const send = vi.fn();
	await handlers.get(IpcHandlerMessages.START_HOOK)!({ sender: { send } });
	const down = keys.get('keydown')!;
	const up = keys.get('keyup')!;
	const reset = handlers.get(IpcHandlerMessages.RESET_KEYHOOKS)!;
	down(88);
	up(88);
	expect(win.focus).not.toHaveBeenCalled();
	expect(send).not.toHaveBeenCalled();
	for (const [name, id] of [
		['NumpadDivide', 0x6f],
		['NumpadMultiply', 0x6a],
		['NumpadSubtract', 0x6d],
	] as const) {
		settings.set('pushToTalkShortcut', name);
		await reset();
		down(id);
		down(id);
		up(id);
		expect(send.mock.calls).toEqual([
			[IpcRendererMessages.PUSH_TO_TALK, true],
			[IpcRendererMessages.PUSH_TO_TALK, false],
		]);
		send.mockClear();
	}
	down(0x6d);
	settings.set('focusShortcut', 'X');
	settings.set('ghostChatShortcut', 'G');
	settings.set('livingChatShortcut', 'L');
	await reset();
	up(0x6d);
	expect(send).toHaveBeenLastCalledWith(IpcRendererMessages.PUSH_TO_TALK, false);
	send.mockClear();
	down(71);
	down(71);
	up(71);
	up(71);
	expect(send.mock.calls).toEqual([[IpcRendererMessages.TOGGLE_GHOST_CHAT]]);
	send.mockClear();
	down(76);
	down(76);
	up(76);
	up(76);
	expect(send.mock.calls).toEqual([[IpcRendererMessages.TOGGLE_LIVING_CHAT]]);
	down(88);
	up(88);
	expect(win.restore).toHaveBeenCalledOnce();
	expect(win.focus).toHaveBeenCalledOnce();
	win.isFocused.mockReturnValue(true);
	down(88);
	up(88);
	expect(win.minimize).toHaveBeenCalledOnce();
});
