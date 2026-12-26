import { afterEach, expect, it, vi } from 'vitest';
import { offerLinkedServer, registerLinkSettings } from '../src/main/protocolHandler';

const { app, prompt, save, handle } = vi.hoisted(() => ({
	app: {
		isPackaged: true,
		isDefaultProtocolClient: vi.fn(() => true),
		setAsDefaultProtocolClient: vi.fn(),
		removeAsDefaultProtocolClient: vi.fn(),
	},
	prompt: vi.fn(),
	save: vi.fn(),
	handle: vi.fn(),
}));
vi.mock('electron', () => ({ app, dialog: { showMessageBox: prompt }, ipcMain: { handle } }));
vi.mock('../src/main/settingsStore', () => ({ settingsStore: { get: () => 'en' }, setVoiceServer: save }));
afterEach(() => vi.unstubAllGlobals());

it.runIf(process.platform === 'win32')(
	'only registers on an explicit settings action and requires confirmation for each server change',
	async () => {
		vi.stubGlobal('mainWindow', { isDestroyed: () => false });
		const sender = {};
		vi.stubGlobal('settingsWindow', { webContents: sender });
		registerLinkSettings();
		const handler = handle.mock.calls[0][1];
		handler({ sender });
		handler({ sender: {} }, true);
		expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalled();
		handler({ sender }, true);
		expect(app.setAsDefaultProtocolClient).toHaveBeenCalledOnce();
		const args = ['bettercrewlink://open?server=https://chat.example.org'];
		prompt.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 1 });
		await offerLinkedServer(args);
		expect(save).not.toHaveBeenCalled();
		expect(prompt.mock.calls[0][1]).toMatchObject({ defaultId: 0, cancelId: 0 });
		await offerLinkedServer(args);
		expect(save).toHaveBeenCalledWith('https://chat.example.org');
		app.isDefaultProtocolClient.mockReturnValue(false);
		await offerLinkedServer(args);
		expect(prompt).toHaveBeenCalledTimes(2);
	}
);
