import { app, dialog, ipcMain } from 'electron';
import { IpcHandlerMessages } from '../common/ipc-messages';
import { linkedServer, linkProtocol } from './serverLink';
import { settingsStore, setVoiceServer } from './settingsStore';

const supported = process.platform === 'win32' && app.isPackaged;
let confirming = false;

export function registerLinkSettings(): void {
	ipcMain.handle(IpcHandlerMessages.LINK_PROTOCOL, (event, enable?: boolean) => {
		if (!supported || event.sender !== global.settingsWindow?.webContents) return null;
		if (enable === true) app.setAsDefaultProtocolClient(linkProtocol);
		if (enable === false && app.isDefaultProtocolClient(linkProtocol)) app.removeAsDefaultProtocolClient(linkProtocol);
		return app.isDefaultProtocolClient(linkProtocol);
	});
}

export async function offerLinkedServer(args: string[]): Promise<void> {
	if (!supported || confirming) return;
	const server = linkedServer(args);
	const window = global.mainWindow;
	if (!server || !window || server === settingsStore.get('serverURL') || !app.isDefaultProtocolClient(linkProtocol))
		return;
	const german = settingsStore.get('language') === 'de';
	confirming = true;
	try {
		const { response } = await dialog.showMessageBox(window, {
			type: 'warning',
			title: 'BetterCrewLink',
			message: german ? 'Sprachserver wechseln und speichern?' : 'Switch and save voice server?',
			detail:
				server +
				'\n\n' +
				(german
					? 'Der Server erhält Verbindungs- und Spieldaten. Wechsle nur zu einem vertrauenswürdigen Server.'
					: 'The server receives connection and game data. Only switch to a server you trust.'),
			buttons: german ? ['Abbrechen', 'Wechseln'] : ['Cancel', 'Switch'],
			cancelId: 0,
			defaultId: 0,
		});
		if (response === 1 && !window.isDestroyed()) setVoiceServer(server);
	} catch (error) {
		console.error('Cannot switch voice server', error);
	} finally {
		confirming = false;
	}
}
