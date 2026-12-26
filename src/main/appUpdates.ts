import type { ProgressInfo } from 'builder-util-runtime';
import type { AppUpdater } from 'electron-updater';
import type { WebContents } from 'electron';
import { IpcMessages, IpcRendererMessages, type AutoUpdaterState } from '../common/ipc-messages';

type UpdateWindow = Pick<WebContents, 'isDestroyed' | 'send'>;
interface UpdateIPC {
	on(channel: IpcMessages, listener: (event: { sender: UpdateWindow }) => void): void;
}

type Updater = Pick<
	AppUpdater,
	'autoDownload' | 'autoInstallOnAppQuit' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'
> & {
	on(event: 'error', listener: (error: Error) => void): void;
	on(event: 'update-available' | 'update-downloaded', listener: (info: { version: string }) => void): void;
	on(event: 'download-progress', listener: (info: ProgressInfo) => void): void;
};

export function registerUpdates(
	updater: Updater,
	ipc: UpdateIPC,
	main: () => UpdateWindow | undefined,
	gameRunning: () => boolean
) {
	let state: AutoUpdaterState = { state: 'unavailable' };
	const publish = (next: AutoUpdaterState) => {
		state = next;
		const target = main();
		if (target && !target.isDestroyed()) target.send(IpcRendererMessages.AUTO_UPDATER_STATE, state);
	};
	const failed = (reason: unknown) => {
		const error = reason instanceof Error ? reason.message : String(reason);
		if (state.state !== 'error' || state.error !== error) publish({ state: 'error', error });
	};
	updater.autoDownload = false;
	updater.autoInstallOnAppQuit = true;
	updater.on('error', failed);
	updater.on('update-available', ({ version }) => {
		if (state.state === 'unavailable' || state.state === 'error') publish({ state: 'available', version });
	});
	updater.on('download-progress', (progress) => {
		if (state.state === 'downloading') publish({ state: 'downloading', progress });
	});
	updater.on('update-downloaded', ({ version }) => publish({ state: 'downloaded', version }));
	ipc.on(IpcMessages.UPDATE_STATUS, ({ sender }) => {
		if (sender === main()) publish(state);
	});
	ipc.on(IpcMessages.DOWNLOAD_UPDATE, ({ sender }) => {
		if (sender !== main() || state.state !== 'available') return;
		publish({ state: 'downloading' });
		void updater.downloadUpdate().catch(failed);
	});
	ipc.on(IpcMessages.RESTART_AND_UPDATE, ({ sender }) => {
		if (sender !== main() || state.state !== 'downloaded') return;
		try {
			if (gameRunning()) return;
			publish({ state: 'unavailable' });
			updater.quitAndInstall();
		} catch (error) {
			failed(error);
		}
	});
	void updater.checkForUpdates().catch(failed);
}
