import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
	IpcHandlerMessages,
	IpcMessages,
	IpcOverlayMessages,
	IpcRendererMessages,
	IpcSettingsMessages,
	IpcSyncMessages,
} from '../common/ipc-messages';

type Listener = (...args: unknown[]) => void;

const listenerWrappers = new Map<string, Map<Listener, Listener>>();

const outgoing = new Set<string>([
	...Object.values(IpcMessages),
	...Object.values(IpcHandlerMessages),
	'enableOverlay',
	'minimize',
	'relaunch',
	'reload',
	'setAlwaysOnTop',
	'settings:clear',
	'settings:set',
	'update-app',
]);
const incoming = new Set<string>([
	...Object.values(IpcOverlayMessages),
	...Object.values(IpcRendererMessages),
	...Object.values(IpcSettingsMessages),
	IpcHandlerMessages.JOIN_LOBBY_ERROR,
	'settings:changed',
]);
const requests = new Set<string>([
	...Object.values(IpcHandlerMessages),
	IpcMessages.REQUEST_GAME_INFO,
	IpcMessages.REQUEST_MOD,
	IpcMessages.REQUEST_PLATFORMS_AVAILABLE,
	'getlocale',
	'settings:get',
]);

const bridge = {
	ipcRenderer: {
		send(channel: string, ...args: unknown[]): void {
			if (!outgoing.has(channel)) throw new Error('Unsupported message');
			ipcRenderer.send(channel, ...args);
		},
		invoke(channel: string, ...args: unknown[]): Promise<unknown> {
			if (!requests.has(channel)) throw new Error('Unsupported request');
			return ipcRenderer.invoke(channel, ...args);
		},
		sendSync(channel: string, ...args: unknown[]): unknown {
			if (channel !== IpcSyncMessages.GET_INITIAL_STATE) throw new Error('Unsupported synchronous request');
			return ipcRenderer.sendSync(channel, ...args);
		},
		on(channel: string, listener: Listener): void {
			if (!incoming.has(channel)) throw new Error('Unsupported event');
			let wrappers = listenerWrappers.get(channel);
			if (!wrappers) {
				wrappers = new Map<Listener, Listener>();
				listenerWrappers.set(channel, wrappers);
			}
			if (wrappers.has(listener)) return;

			const wrapped = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => listener(undefined, ...args);
			wrappers.set(listener, wrapped);
			ipcRenderer.on(channel, wrapped);
		},
		off(channel: string, listener?: Listener): void {
			if (!incoming.has(channel)) throw new Error('Unsupported event');
			if (!listener) {
				listenerWrappers.delete(channel);
				ipcRenderer.removeAllListeners(channel);
				return;
			}

			const wrappers = listenerWrappers.get(channel);
			const wrapped = wrappers?.get(listener);
			if (!wrappers || !wrapped) return;

			wrappers.delete(listener);
			if (wrappers.size === 0) listenerWrappers.delete(channel);
			ipcRenderer.removeListener(channel, wrapped);
		},
	},
	shell: {
		openExternal(url: string): Promise<void> {
			return ipcRenderer.invoke('open-external', url);
		},
	},
	getPathForFile(file: File): string {
		return webUtils.getPathForFile(file);
	},
	platform: process.platform,
};

contextBridge.exposeInMainWorld('electron', bridge);
