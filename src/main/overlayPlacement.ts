import { BrowserWindow, ipcMain } from 'electron';
import { IpcHandlerMessages, IpcOverlayMessages } from '../common/ipc-messages';

const editingMillis = 20000;

export function registerOverlayPlacement(showForPlacement?: (editing: boolean) => void) {
	let finish: (() => void) | undefined;
	ipcMain.handle(IpcHandlerMessages.EDIT_OVERLAY, (event, start: boolean) => {
		const overlay = global.overlay;
		const settings = global.settingsWindow;
		if (event.sender !== settings?.webContents && !(event.sender === overlay?.webContents && !start)) return false;
		finish?.();
		if (!start || !settings || !overlay || overlay.isDestroyed()) return false;
		showForPlacement?.(true);
		if (!overlay.isVisible()) {
			showForPlacement?.(false);
			return false;
		}
		finish = beginPlacement(overlay, settings, () => {
			finish = undefined;
			showForPlacement?.(false);
		});
		return true;
	});
}

function beginPlacement(overlay: BrowserWindow, settings: BrowserWindow, clear: () => void) {
	const timer = setTimeout(end, editingMillis);
	function end() {
		clearTimeout(timer);
		settings.off('closed', end);
		overlay.off('hide', end);
		overlay.off('closed', end);
		if (!overlay.isDestroyed()) {
			overlay.setIgnoreMouseEvents(true);
			overlay.webContents.send(IpcOverlayMessages.EDITING, false);
		}
		if (!settings.isDestroyed()) settings.webContents.send(IpcOverlayMessages.EDITING, false);
		clear();
	}
	settings.once('closed', end);
	overlay.once('hide', end);
	overlay.once('closed', end);
	overlay.webContents.send(IpcOverlayMessages.EDITING, true);
	overlay.setIgnoreMouseEvents(false);
	return end;
}
