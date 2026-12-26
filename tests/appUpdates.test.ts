import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { registerUpdates } from '../src/main/appUpdates';
import { IpcMessages, IpcRendererMessages } from '../src/common/ipc-messages';

function setup() {
	const updater = Object.assign(new EventEmitter(), {
		autoDownload: true,
		autoInstallOnAppQuit: false,
		checkForUpdates: vi.fn(async () => null),
		downloadUpdate: vi.fn(async () => []),
		quitAndInstall: vi.fn(),
	});
	const ipc = new EventEmitter();
	const main = { send: vi.fn(), isDestroyed: () => false };
	const gameRunning = vi.fn(() => false);
	registerUpdates(updater, ipc, () => main, gameRunning);
	const send = (channel: IpcMessages, sender: unknown = main) => ipc.emit(channel, { sender });
	const info = { version: '4.0.0' };
	return { updater, main, gameRunning, send, info };
}
it('waits for download consent and only restarts on a second explicit action outside the game', () => {
	const { updater, gameRunning, send, info } = setup();
	expect(updater.autoDownload).toBe(false);
	expect(updater.autoInstallOnAppQuit).toBe(true);
	send(IpcMessages.DOWNLOAD_UPDATE);
	updater.emit('update-available', info);
	send(IpcMessages.DOWNLOAD_UPDATE, {});
	expect(updater.downloadUpdate).not.toHaveBeenCalled();
	send(IpcMessages.DOWNLOAD_UPDATE);
	send(IpcMessages.DOWNLOAD_UPDATE);
	expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
	send(IpcMessages.RESTART_AND_UPDATE);
	updater.emit('update-downloaded', info);
	updater.emit('download-progress', { percent: 100 });
	send(IpcMessages.RESTART_AND_UPDATE, {});
	gameRunning.mockReturnValue(true);
	send(IpcMessages.RESTART_AND_UPDATE);
	expect(updater.quitAndInstall).not.toHaveBeenCalled();
	gameRunning.mockReturnValue(false);
	send(IpcMessages.RESTART_AND_UPDATE);
	send(IpcMessages.RESTART_AND_UPDATE);
	expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
});
it('replays an early notification to a reloaded main window and surfaces rejected downloads', async () => {
	const { updater, main, send, info } = setup();
	updater.emit('update-available', info);
	main.send.mockClear();
	send(IpcMessages.UPDATE_STATUS, {});
	expect(main.send).not.toHaveBeenCalled();
	send(IpcMessages.UPDATE_STATUS);
	expect(main.send).toHaveBeenCalledWith(IpcRendererMessages.AUTO_UPDATER_STATE, { state: 'available', ...info });
	updater.downloadUpdate.mockRejectedValueOnce(new Error('offline'));
	send(IpcMessages.DOWNLOAD_UPDATE);
	await Promise.resolve();
	expect(main.send).toHaveBeenLastCalledWith(IpcRendererMessages.AUTO_UPDATER_STATE, {
		state: 'error',
		error: 'offline',
	});
});
