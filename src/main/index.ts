import electronUpdater from 'electron-updater';
import { app, BrowserWindow, ipcMain, session, net, protocol } from 'electron';
import windowStateKeeper from 'electron-window-state';
import { platform } from 'os';
import { join as joinPath, resolve as resolvePath, sep } from 'path';
import { pathToFileURL } from 'url';
import './hook';
import overlayWindowModule from 'electron-overlay-window';
const { overlayWindow } = overlayWindowModule;
import { initializeIpcHandlers, initializeIpcListeners } from './ipc-handlers';
import { initSettingsIpc } from './settingsStore';
import { registerOverlayPlacement } from './overlayPlacement';
import { trackLinuxOverlay } from './linuxOverlay';
import { getHatRequest, lockRenderer, restrictPermissions } from './rendererSecurity';
import { registerNetworkSettings } from './networkSettings';
import { offerLinkedServer, registerLinkSettings } from './protocolHandler';
import { IpcRendererMessages, IpcHandlerMessages } from '../common/ipc-messages';
import type { ProgressInfo, UpdateInfo } from 'builder-util-runtime';
import Store from 'electron-store';
import { ISettings } from '../common/ISettings';
import { gameReader } from './hook';
import { GenerateHat } from './avatarGenerator';
import { appVersion } from './appVersion';
import minimist from 'minimist';
const args = minimist(process.argv);
const isDevelopment = !app.isPackaged;
const devTools = (isDevelopment || args.dev === 1) && true;
const { autoUpdater } = electronUpdater;

app.userAgentFallback = `BetterCrewLink/${appVersion} (win32)`;

declare global {
	namespace NodeJS {
		interface Global {
			mainWindow: BrowserWindow | null;
			overlay: BrowserWindow | null;
			lobbyBrowser: BrowserWindow | null;
			settingsWindow: BrowserWindow | null;
		}
	}
}

protocol.registerSchemesAsPrivileged([
	{
		scheme: 'static',
		privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
	},
	{
		scheme: 'generate',
		privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
	},
	{
		scheme: 'app',
		privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
	},
]);

// global reference to mainWindow (necessary to prevent window from being garbage collected)
global.mainWindow = null;
global.overlay = null;
global.settingsWindow = null;
const store = new Store<ISettings>();
app.commandLine.appendSwitch('disable-pinch');

if (platform() === 'linux' || !store.get('hardware_acceleration', true)) {
	app.disableHardwareAcceleration();
}

if (platform() === 'linux') {
	app.commandLine.appendSwitch('disable-gpu-sandbox');
}

const rendererUrl = process.env['ELECTRON_RENDERER_URL'];

function loadView(window: BrowserWindow, view: 'app' | 'lobbies' | 'overlay' | 'settings'): void {
	const dev = isDevelopment && rendererUrl;
	const entry = dev ? new URL(rendererUrl) : pathToFileURL(joinPath(import.meta.dirname, '../renderer/index.html'));
	lockRenderer(window.webContents, entry);
	entry.searchParams.set('version', dev ? 'DEV' : appVersion);
	entry.searchParams.set('view', view);
	window.loadURL(entry.href);
}

function rendererPreferences() {
	return {
		contextIsolation: true,
		nodeIntegration: false,
		sandbox: true,
		preload: joinPath(import.meta.dirname, '../preload/index.cjs'),
	};
}

function fetchWithin(baseDir: string, requestPath: string) {
	const filePath = resolvePath(baseDir, decodeURIComponent(requestPath).replace(/^[\\/]+/, ''));
	if (!filePath.startsWith(baseDir + sep)) return new Response('Forbidden', { status: 403 });
	return net.fetch(pathToFileURL(filePath).toString());
}

function createMainWindow() {
	const mainWindowState = windowStateKeeper({
		defaultWidth: 250,
		defaultHeight: 350,
	});

	const window = new BrowserWindow({
		title: 'BetterCrewLink',
		width: mainWindowState.width,
		height: mainWindowState.height,
		minWidth: 250,
		minHeight: 350,
		x: mainWindowState.x,
		y: mainWindowState.y,
		resizable: true,
		frame: false,
		fullscreenable: false,
		maximizable: true,
		webPreferences: rendererPreferences(),
	});
	mainWindowState.manage(window);

	if (devTools) {
		//Force devtools into detached mode otherwise they are unusable
		window.on('ready-to-show', () => {
			window.webContents.openDevTools({
				mode: 'detach',
			});
		});
	}

	loadView(window, 'app');

	window.on('closed', () => {
		try {
			const mainWindow = global.mainWindow;
			const overlay = global.overlay;
			const settingsWindow = global.settingsWindow;
			global.mainWindow = null;
			global.overlay = null;
			global.settingsWindow = null;
			overlay?.close();
			settingsWindow?.close();
			mainWindow?.destroy();
			overlay?.destroy();
		} catch {
			/* empty */
		}
	});

	window.webContents.on('devtools-opened', () => {
		window.focus();
		setImmediate(() => {
			window.focus();
		});
	});
	console.log('Opened app version: ', appVersion);
	return window;
}

function createLobbyBrowser() {
	const window = new BrowserWindow({
		title: 'BetterCrewLink Browser',
		width: 900,
		height: 500,
		minWidth: 250,
		minHeight: 350,
		resizable: true,
		frame: false,
		fullscreenable: false,
		closable: true,
		maximizable: false,
		webPreferences: rendererPreferences(),
	});

	window.on('closed', () => {
		global.lobbyBrowser = null;
	});
	loadView(window, 'lobbies');
	console.log('Opened app version: ', appVersion);
	return window;
}

function createSettingsWindow() {
	const settingsWindowState = windowStateKeeper({
		file: 'settings-window-state.json',
		defaultWidth: 750,
		defaultHeight: 630,
	});

	const window = new BrowserWindow({
		title: 'BetterCrewLink Settings',
		width: settingsWindowState.width,
		height: settingsWindowState.height,
		x: settingsWindowState.x,
		y: settingsWindowState.y,
		minWidth: 620,
		minHeight: 440,
		backgroundColor: '#25232a',
		resizable: true,
		frame: false,
		fullscreenable: false,
		closable: true,
		maximizable: true,
		show: false,
		webPreferences: rendererPreferences(),
	});
	settingsWindowState.manage(window);

	if (devTools) {
		window.webContents.openDevTools({ mode: 'detach' });
	}

	window.once('ready-to-show', () => window.show());
	window.on('closed', () => {
		global.settingsWindow = null;
	});

	loadView(window, 'settings');
	return window;
}

let showForPlacement: ((editing: boolean) => void) | undefined;

function createOverlay() {
	const overlay = new BrowserWindow({
		title: 'BetterCrewLink Overlay',
		width: 400,
		height: 300,
		webPreferences: rendererPreferences(),
		fullscreenable: true,
		skipTaskbar: true,
		frame: false,
		show: false,
		transparent: true,
		resizable: true,
		focusable: false,
	});

	if (devTools) {
		overlay.webContents.openDevTools({
			mode: 'detach',
		});
	}

	loadView(overlay, 'overlay');
	overlay.setIgnoreMouseEvents(true);
	overlayWindow.attachTo(overlay, 'Among Us');
	if (platform() === 'linux') showForPlacement = trackLinuxOverlay(overlayWindow, overlay);
	overlay.once('closed', () => {
		if (global.overlay === overlay) global.overlay = null;
		showForPlacement = undefined;
		overlayWindow.stop();
	});
	overlay.setBackgroundColor('#00000000');
	return overlay;
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
	app.quit();
} else {
	autoUpdater.autoDownload = false;
	autoUpdater.checkForUpdates().catch(() => {
		/* swallow unhandled rejection; 'error' event reports it */
	});
	autoUpdater.on('update-available', (info: UpdateInfo) => {
		try {
			global.mainWindow?.webContents.send(IpcRendererMessages.AUTO_UPDATER_STATE, {
				state: 'available',
				info: info,
			});
		} catch {
			/* Empty block */
		}
	});
	autoUpdater.on('error', (err: Error) => {
		try {
			global.mainWindow?.webContents.send(IpcRendererMessages.AUTO_UPDATER_STATE, {
				state: 'error',
				error: err.message,
			});
		} catch {
			/*empty*/
		}
	});
	autoUpdater.on('download-progress', (progress: ProgressInfo) => {
		try {
			global.mainWindow?.webContents.send(IpcRendererMessages.AUTO_UPDATER_STATE, {
				state: 'downloading',
				progress,
			});
		} catch {
			/*empty*/
		}
	});
	autoUpdater.on('update-downloaded', () => {
		autoUpdater.quitAndInstall();
	});

	// quit application when all windows are closed
	app.on('window-all-closed', () => {
		// on macOS it is common for applications to stay open until the user explicitly quits
		try {
			const mainWindow = global.mainWindow;
			const overlay = global.overlay;
			global.settingsWindow = null;
			global.mainWindow = null;
			global.overlay = null;
			overlay?.close();
			mainWindow?.destroy();
			overlay?.destroy();
		} catch {
			/* empty */
		}
		app.quit();
	});

	app.on('activate', () => {
		console.log('ACTIVATE???');
		// on macOS it is common to re-create a window even after all windows have been closed
		if (global.mainWindow === null) {
			global.mainWindow = createMainWindow();
		}
	});

	// create main BrowserWindow when electron is ready
	app.whenReady().then(() => {
		restrictPermissions(session.defaultSession);
		protocol.handle('static', (request) => {
			const { host, pathname } = new URL(request.url);
			return fetchWithin(resolvePath(app.getPath('userData'), 'static'), host + pathname);
		});

		protocol.handle('generate', async (request) => {
			const hat = getHatRequest(new URL(request.url), gameReader.playercolors?.length ?? 0);
			if (!hat) return new Response('Invalid hat', { status: 400 });
			const filePath = await GenerateHat(hat.image, gameReader.playercolors, hat.color);
			if (!filePath) return new Response('Unavailable', { status: 502 });
			return net.fetch(pathToFileURL(filePath).toString());
		});

		protocol.handle('app', (request) =>
			fetchWithin(resolvePath(import.meta.dirname, '../renderer'), new URL(request.url).pathname)
		);

		initializeIpcListeners();
		initializeIpcHandlers();
		initSettingsIpc();
		registerLinkSettings();
		registerOverlayPlacement((editing) => showForPlacement?.(editing));
		registerNetworkSettings();
		global.mainWindow = createMainWindow();
		void offerLinkedServer(process.argv);

		// Dev-only: kept out of the packaged app, so this import is absent in production builds.
		if (isDevelopment) {
			void (async () => {
				try {
					const devtoolsInstaller = (await import('electron-devtools-installer')).default;
					// Node's ESM/CJS interop resolves the default import to the whole CJS module object here.
					const { default: installExtension, REACT_DEVELOPER_TOOLS } =
						devtoolsInstaller as unknown as typeof import('electron-devtools-installer');
					console.log(`Added Extension:  ${await installExtension(REACT_DEVELOPER_TOOLS)}`);
				} catch (error) {
					console.log('An error occurred: ', error);
				}
			})();
		}
	});

	app.on('second-instance', (_event, argv) => {
		if (global.mainWindow) {
			if (global.mainWindow.isMinimized()) global.mainWindow.restore();
			global.mainWindow.focus();
			void offerLinkedServer(argv);
		}
	});

	ipcMain.on('update-app', () => {
		autoUpdater.downloadUpdate();
	});

	ipcMain.on(IpcHandlerMessages.OPEN_SETTINGS, () => {
		if (!global.settingsWindow) {
			global.settingsWindow = createSettingsWindow();
		} else {
			if (global.settingsWindow.isMinimized()) global.settingsWindow.restore();
			global.settingsWindow.show();
			global.settingsWindow.focus();
		}
	});

	ipcMain.on(IpcHandlerMessages.OPEN_LOBBYBROWSER, () => {
		if (!global.lobbyBrowser) {
			global.lobbyBrowser = createLobbyBrowser();
		} else {
			global.lobbyBrowser.show();
			global.lobbyBrowser.moveTop();
		}
	});

	let overlayTimer: NodeJS.Timeout | undefined;
	ipcMain.on('enableOverlay', (_event, enable) => {
		clearTimeout(overlayTimer);
		if (!enable) {
			if (global.overlay) {
				overlayWindow.hide();
				global.overlay.close();
			}
			return;
		}
		overlayTimer = setTimeout(() => {
			if (!global.mainWindow || global.overlay) return;
			try {
				global.overlay = createOverlay();
				overlayWindow.show();
			} catch (error) {
				console.error('Cannot start overlay', error);
				global.overlay?.hide();
				global.overlay?.close();
			}
		}, 1000);
	});

	ipcMain.on('setAlwaysOnTop', async (_event, enable) => {
		console.log('SETALWAYSONTOP?');
		if (global.mainWindow) {
			console.log('SETALWAYSONTOP?1');
			global.mainWindow.setAlwaysOnTop(enable, 'screen-saver');
		}
	});
}
