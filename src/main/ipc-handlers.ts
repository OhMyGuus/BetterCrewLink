import { app, dialog, ipcMain, shell } from 'electron';
import { platform } from 'os';
import registryJs from 'registry-js';
const { enumerateValues, enumerateKeys, HKEY } = registryJs;
import {
	DefaultGamePlatforms,
	GamePlatform,
	GamePlatformInstance,
	GamePlatformMap,
	PlatformRunType,
} from '../common/GamePlatform';
import { hasLinuxSteamGame } from './linuxSteam';
import { links } from '../common/externalLinks';
import { commandDescription, validCustomPlatform } from './gameLaunch';
import { trustedSender } from './rendererSecurity';
import { settingsStore } from './settingsStore';
import { spawn } from 'cross-spawn';
import path from 'path';
import fs from 'fs';

import { IpcMessages, IpcOverlayMessages, IpcSettingsMessages } from '../common/ipc-messages';

let launchers: GamePlatformMap = {};
const approvedCommands = new Set<string>();

async function confirmCustomLaunch(platform: GamePlatformInstance) {
	const command = commandDescription(platform);
	if (approvedCommands.has(command)) return true;
	const result = await dialog.showMessageBox(global.mainWindow, {
		type: 'question',
		message: 'Allow this custom game command for this session?',
		detail: command,
		buttons: ['Cancel', 'Allow'],
		cancelId: 0,
		defaultId: 0,
	});
	if (result.response !== 1) return false;
	approvedCommands.add(command);
	return true;
}

export const initializeIpcListeners = (): void => {
	ipcMain.on(IpcMessages.SHOW_ERROR_DIALOG, (e, opts: { title: string; content: string }) => {
		if (typeof opts === 'object' && opts && typeof opts.title === 'string' && typeof opts.content === 'string') {
			dialog.showErrorBox(opts.title, opts.content);
		}
	});

	ipcMain.on(IpcMessages.OPEN_AMONG_US_GAME, async (event, key: string) => {
		if (!trustedSender(event) || event.sender !== global.mainWindow?.webContents) return;
		if (typeof key !== 'string' || !Object.hasOwn(launchers, key)) return;
		const platform = launchers[key];
		const error = () => dialog.showErrorBox('Error', 'Could not start the game.');

		if (platform.launchType === PlatformRunType.URI) {
			shell.openExternal(platform.runPath).catch(error);
		} else if (platform.launchType === PlatformRunType.EXE) {
			try {
				if (!platform.default && !(await confirmCustomLaunch(platform))) return;
				if (!trustedSender(event)) return;
				const process = spawn(path.join(platform.runPath, platform.execute[0]), platform.execute.slice(1), {
					detached: true,
					stdio: 'ignore',
				});
				process.on('error', error);
				process.unref();
			} catch {
				error();
			}
		}
	});

	ipcMain.on(IpcMessages.RESTART_CREWLINK, () => {
		app.relaunch();
		app.quit();
	});

	ipcMain.on(IpcMessages.SEND_TO_OVERLAY, (sender, event: IpcOverlayMessages, ...args: unknown[]) => {
		if (
			!trustedSender(sender) ||
			sender.sender !== global.mainWindow?.webContents ||
			!Object.values(IpcOverlayMessages).includes(event)
		)
			return;
		try {
			if (global.overlay) global.overlay.webContents.send(event, ...args);
		} catch {
			/*empty*/
		}
	});

	ipcMain.on(IpcMessages.SEND_TO_SETTINGS, (sender, event: IpcSettingsMessages, ...args: unknown[]) => {
		if (
			!trustedSender(sender) ||
			sender.sender !== global.mainWindow?.webContents ||
			!Object.values(IpcSettingsMessages).includes(event)
		)
			return;
		try {
			if (global.settingsWindow) global.settingsWindow.webContents.send(event, ...args);
		} catch {
			/*empty*/
		}
	});

	ipcMain.on(IpcMessages.SEND_TO_MAINWINDOW, (sender, event: IpcOverlayMessages | IpcSettingsMessages) => {
		if (!trustedSender(sender)) return;
		const overlay = sender.sender === global.overlay?.webContents && event === IpcOverlayMessages.REQUEST_INITVALUES;
		const settings =
			sender.sender === global.settingsWindow?.webContents && event === IpcSettingsMessages.REQUEST_INITVALUES;
		if (!overlay && !settings) return;
		try {
			if (global.mainWindow) global.mainWindow.webContents.send(event);
		} catch {
			/*empty*/
		}
	});

	ipcMain.on(IpcMessages.QUIT_CREWLINK, () => {
		try {
			const mainWindow = global.mainWindow;
			const overlay = global.overlay;
			const settingsWindow = global.settingsWindow;
			global.mainWindow = null;
			global.overlay = null;
			global.settingsWindow = null;
			settingsWindow?.close();
			mainWindow?.close();
			overlay?.close();
			mainWindow?.destroy();
			overlay?.destroy();
		} catch {
			/* empty */
		}
		app.quit();
	});
};

// Handlers are async cross-process instructions, they should have a return value
// or the caller should be "await"'ing them.  If neither of these are the case
// consider making it a "listener" instead for performance and readability
export const initializeIpcHandlers = (): void => {
	ipcMain.handle('open-external', (event, url: string) => {
		if (!trustedSender(event) || !Object.values(links).includes(url)) return;
		return shell.openExternal(url);
	});
	ipcMain.handle(IpcMessages.REQUEST_PLATFORMS_AVAILABLE, async (event) => {
		if (!trustedSender(event) || event.sender !== global.mainWindow?.webContents) return {};
		const desktop_platform = platform();

		// Assume all game platforms are unavailable unless proven otherwise
		const availableGamePlatforms: GamePlatformMap = {};

		// Deal with default platforms first
		if (desktop_platform === 'win32') {
			// Steam
			if (
				enumerateValues(HKEY.HKEY_CLASSES_ROOT, 'steam').find((value) =>
					value ? value.name === 'URL Protocol' : false
				)
			) {
				availableGamePlatforms[GamePlatform.STEAM] = DefaultGamePlatforms[GamePlatform.STEAM];
			}

			// Epic Games
			if (
				enumerateValues(HKEY.HKEY_CLASSES_ROOT, 'com.epicgames.launcher').find((value) =>
					value ? value.name === 'URL Protocol' : false
				)
			) {
				availableGamePlatforms[GamePlatform.EPIC] = DefaultGamePlatforms[GamePlatform.EPIC];
			}

			// Microsoft Store
			// Search for 'Innersloth.Among Us....' key and grab it
			const microsoft_regkey = enumerateKeys(
				HKEY.HKEY_CURRENT_USER,
				'SOFTWARE\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages'
			).find((reg_key) => reg_key.startsWith('Innersloth.AmongUs' as string));

			if (microsoft_regkey) {
				// Grab the game path from the above key
				const value_found = enumerateValues(
					HKEY.HKEY_CURRENT_USER,
					'SOFTWARE\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages' +
						'\\' +
						microsoft_regkey
				).find((value) => (value ? value.name === 'PackageRootFolder' : false));
				if (value_found) {
					availableGamePlatforms[GamePlatform.MICROSOFT] = DefaultGamePlatforms[GamePlatform.MICROSOFT];
					availableGamePlatforms[GamePlatform.MICROSOFT].runPath = value_found.data as string;
				}
			}
		} else if (desktop_platform === 'linux' && (await hasLinuxSteamGame())) {
			availableGamePlatforms[GamePlatform.STEAM] = DefaultGamePlatforms[GamePlatform.STEAM];
		}

		const customPlatforms: GamePlatformMap = settingsStore.get('customPlatforms');
		for (const [key, game_platform] of Object.entries(customPlatforms)) {
			if (!validCustomPlatform(key, game_platform)) continue;

			if (game_platform.launchType === PlatformRunType.URI) {
				availableGamePlatforms[key] = game_platform;
			} else if (game_platform.launchType === PlatformRunType.EXE) {
				try {
					fs.accessSync(path.join(game_platform.runPath, game_platform.execute[0]), fs.constants.X_OK);
					availableGamePlatforms[key] = game_platform;
				} catch {
					continue;
				}
			}
		}

		launchers = availableGamePlatforms;
		return availableGamePlatforms;
	});
};
