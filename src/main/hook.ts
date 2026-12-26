import { app, ipcMain, WebContents } from 'electron';
import GameReader from './GameReader';
import keyboardWatcherModule from 'node-keyboard-watcher';
const { keyboardWatcher } = keyboardWatcherModule;
import Store from 'electron-store';
import { ISettings } from '../common/ISettings';
import { IpcHandlerMessages, IpcMessages, IpcRendererMessages, IpcSyncMessages } from '../common/ipc-messages';

const store = new Store<ISettings>();

let readingGame = false;
export let gameReader: GameReader;

let pushToTalkShortcut: K | undefined;
let deafenShortcut: K | undefined;
let muteShortcut: K | undefined;
let impostorRadioShortcut: K | undefined;
let keySender: WebContents | undefined;
let pushToTalkHeld = false;
let impostorRadioHeld = false;
let focusShortcut: K = 'Disabled';
let ghostChatShortcut: K = 'Disabled';
let livingChatShortcut: K = 'Disabled';
const toggleGrants = new Map<
	number,
	{ mute: boolean; deafen: boolean; focus: boolean; ghostChat: boolean; livingChat: boolean }
>();

function releaseHeldKeys(): void {
	if (pushToTalkHeld) {
		pushToTalkHeld = false;
		keySender?.send(IpcRendererMessages.PUSH_TO_TALK, false);
	}
	if (impostorRadioHeld) {
		impostorRadioHeld = false;
		keySender?.send(IpcRendererMessages.IMPOSTOR_RADIO, false);
	}
}

function resetKeyHooks(): void {
	releaseHeldKeys();
	pushToTalkShortcut = store.get('pushToTalkShortcut', 'V') as K;
	deafenShortcut = store.get('deafenShortcut', 'RControl') as K;
	muteShortcut = store.get('muteShortcut', 'RAlt') as K;
	impostorRadioShortcut = store.get('impostorRadioShortcut', 'F') as K;
	focusShortcut = store.get('focusShortcut', 'Disabled') as K;
	ghostChatShortcut = store.get('ghostChatShortcut', 'Disabled') as K;
	livingChatShortcut = store.get('livingChatShortcut', 'Disabled') as K;
	addKeyHandler(livingChatShortcut);
	addKeyHandler(focusShortcut);
	addKeyHandler(ghostChatShortcut);
	addKeyHandler(pushToTalkShortcut);
	addKeyHandler(deafenShortcut);
	addKeyHandler(muteShortcut);
	addKeyHandler(impostorRadioShortcut);
}

ipcMain.on(IpcHandlerMessages.RESET_KEYHOOKS, () => {
	resetKeyHooks();
});

ipcMain.on(IpcHandlerMessages.JOIN_LOBBY, (event, lobbycode, server) => {
	const tryjoin = gameReader?.joinGame(lobbycode, server);
	console.log('JOIN LOBBY:', lobbycode, tryjoin);

	if (!tryjoin) {
		event.reply(IpcHandlerMessages.JOIN_LOBBY_ERROR, lobbycode, server);
	}
});

ipcMain.on(IpcSyncMessages.GET_INITIAL_STATE, (event) => {
	if (!readingGame) {
		console.error('Recieved GET_INITIAL_STATE message before the START_HOOK message was received');
		event.returnValue = null;
		return;
	}
	event.returnValue = gameReader.lastState;
});

ipcMain.handle(IpcMessages.REQUEST_MOD, () => {
	return gameReader?.loadedMod.id ?? 'NONE';
});

ipcMain.handle(IpcMessages.REQUEST_GAME_INFO, () => {
	if (!readingGame) return null;
	return gameReader.getGameInfo();
});

ipcMain.handle(IpcHandlerMessages.START_HOOK, async (event) => {
	if (!readingGame) {
		readingGame = true;
		keySender = event.sender;
		resetKeyHooks();

		keyboardWatcher.on('keydown', (keyId: number) => {
			if (keyCodeMatches(pushToTalkShortcut!, keyId) && !pushToTalkHeld) {
				pushToTalkHeld = true;
				event.sender.send(IpcRendererMessages.PUSH_TO_TALK, true);
			}
			if (keyCodeMatches(impostorRadioShortcut!, keyId) && !impostorRadioHeld) {
				impostorRadioHeld = true;
				event.sender.send(IpcRendererMessages.IMPOSTOR_RADIO, true);
			}
			if (!toggleGrants.has(keyId)) {
				toggleGrants.set(keyId, {
					mute: keyCodeMatches(muteShortcut!, keyId),
					deafen: keyCodeMatches(deafenShortcut!, keyId),
					focus: keyCodeMatches(focusShortcut, keyId),
					ghostChat: keyCodeMatches(ghostChatShortcut, keyId),
					livingChat: keyCodeMatches(livingChatShortcut, keyId),
				});
			}
		});

		keyboardWatcher.on('keyup', (keyId: number) => {
			if (keyCodeMatches(pushToTalkShortcut!, keyId) && pushToTalkHeld) {
				pushToTalkHeld = false;
				event.sender.send(IpcRendererMessages.PUSH_TO_TALK, false);
			}
			const grant = toggleGrants.get(keyId);
			toggleGrants.delete(keyId);
			if (grant?.focus) {
				const win = global.mainWindow;
				if (win?.isFocused()) win.minimize();
				else if (win) {
					if (win.isMinimized()) win.restore();
					win.show();
					win.focus();
				}
			}
			if (grant?.ghostChat) event.sender.send(IpcRendererMessages.TOGGLE_GHOST_CHAT);
			else if (grant?.livingChat) event.sender.send(IpcRendererMessages.TOGGLE_LIVING_CHAT);
			if (grant?.deafen) {
				event.sender.send(IpcRendererMessages.TOGGLE_DEAFEN);
			}
			if (grant?.mute) {
				event.sender.send(IpcRendererMessages.TOGGLE_MUTE);
			}
			if (keyCodeMatches(impostorRadioShortcut!, keyId) && impostorRadioHeld) {
				impostorRadioHeld = false;
				event.sender.send(IpcRendererMessages.IMPOSTOR_RADIO, false);
			}
		});

		keyboardWatcher.start();

		// Read game memory
		gameReader = new GameReader(event.sender.send.bind(event.sender));
		let gotError = false;
		let previousMod = gameReader.loadedMod.id;
		const frame = async () => {
			const err = await gameReader.loop();
			if (previousMod !== gameReader.loadedMod.id) {
				previousMod = gameReader.loadedMod.id;
				global.lobbyBrowser?.webContents.send(IpcRendererMessages.MOD_CHANGED, previousMod);
			}
			if (err) {
				// readingGame = false;
				gotError = true;
				event.sender.send(IpcRendererMessages.ERROR, err);
				setTimeout(frame, 7500);
			} else {
				if (gotError) {
					event.sender.send(IpcRendererMessages.ERROR, '');
					gotError = false;
				}

				setTimeout(frame, 1000 / 5);
			}
		};
		await frame();
	} else if (gameReader) {
		gameReader.requestReconnect();
	}
});

type WindowTarget = 'main' | 'lobbies' | 'settings';

function targetWindow(target: WindowTarget = 'main') {
	switch (target) {
		case 'lobbies':
			return global.lobbyBrowser;
		case 'settings':
			return global.settingsWindow;
		default:
			return global.mainWindow;
	}
}

ipcMain.on('reload', async (_, target: WindowTarget) => {
	targetWindow(target)?.reload();
});

ipcMain.on('minimize', async (_, target: WindowTarget) => {
	targetWindow(target)?.minimize();
});

ipcMain.handle('getlocale', () => {
	return app.getLocale();
});

ipcMain.on('relaunch', async () => {
	app.relaunch();
	app.exit();
});

const keycodeMap = {
	Space: 0x20,
	Backspace: 0x08,
	Delete: 0x2e,
	Enter: 0x0d,
	Up: 0x26,
	Down: 0x28,
	Left: 0x25,
	Right: 0x27,
	Home: 0x24,
	End: 0x23,
	PageUp: 0x21,
	PageDown: 0x22,
	Escape: 0x1b,
	Control: 0x11,
	LShift: 0xa0,
	RShift: 0xa1,
	RAlt: 0xa5,
	LAlt: 0xa4,
	RControl: 0xa3,
	LControl: 0xa2,
	Shift: 0x10,
	Alt: 0x12,
	F1: 0x70,
	F2: 0x71,
	F3: 0x72,
	F4: 0x73,
	F5: 0x74,
	F6: 0x75,
	F7: 0x76,
	F8: 0x77,
	F9: 0x78,
	F10: 0x79,
	F11: 0x7a,
	F12: 0x7b,
	F13: 0x7c,
	F14: 0x7d,
	F15: 0x7e,
	F16: 0x7f,
	F17: 0x80,
	F18: 0x81,
	F19: 0x82,
	F20: 0x83,
	F21: 0x84,
	F22: 0x85,
	F23: 0x86,
	F24: 0x87,
	Insert: 0x2d,
	PrintScreen: 0x2c,
	ScrollLock: 0x91,
	Pause: 0x13,
	NumLock: 0x90,
	ContextMenu: 0x5d,
	Semicolon: 0xba,
	Equal: 0xbb,
	Comma: 0xbc,
	Minus: 0xbd,
	Period: 0xbe,
	Slash: 0xbf,
	Backquote: 0xc0,
	BracketLeft: 0xdb,
	Backslash: 0xdc,
	BracketRight: 0xdd,
	Quote: 0xde,
	MouseButton4: 0x05,
	MouseButton5: 0x06,
	Numpad0: 0x60,
	Numpad1: 0x61,
	Numpad2: 0x62,
	Numpad3: 0x63,
	Numpad4: 0x64,
	Numpad5: 0x65,
	Numpad6: 0x66,
	Numpad7: 0x67,
	Numpad8: 0x68,
	Numpad9: 0x69,
	NumpadMultiply: 0x6a,
	NumpadAdd: 0x6b,
	NumpadSubtract: 0x6d,
	NumpadDecimal: 0x6e,
	NumpadDivide: 0x6f,
	NumpadEnter: 0x0d,
	CapsLock: 0x14,
	Disabled: -1,
};
type K = keyof typeof keycodeMap;

function keyCodeMatches(key: K, keyId: number): boolean {
	if (keycodeMap[key]) return keycodeMap[key] === keyId;
	else if (key && key.length === 1) return key.charCodeAt(0) === keyId;
	else {
		console.error('Invalid key', key);
		return false;
	}
}

function addKeyHandler(key: K) {
	if (keycodeMap[key] && keycodeMap[key] !== -1) {
		keyboardWatcher.addKeyHook(keycodeMap[key]);
	} else if (key && key.length === 1) {
		keyboardWatcher.addKeyHook(key.charCodeAt(0));
	}
}
