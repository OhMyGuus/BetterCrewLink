import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import LinearProgress from '@mui/material/LinearProgress';
import prettyBytes from 'pretty-bytes';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import { IpcMessages, IpcRendererMessages, type AutoUpdaterState } from '../../common/ipc-messages';
import { ipcRenderer, shell } from '../lib/electron-bridge';
import { links } from '../../common/externalLinks';
import ReleaseNotes from './ReleaseNotes';

export function UpdatePrompt({ gameOpen }: { gameOpen: boolean }) {
	const { t } = useTranslation();
	const [status, setStatus] = useState<AutoUpdaterState>({ state: 'unavailable' });
	const [dismissed, setDismissed] = useState(false);
	useEffect(() => {
		const receive = (_: unknown, next: AutoUpdaterState) => {
			setStatus(next);
			setDismissed(false);
		};
		ipcRenderer.on(IpcRendererMessages.AUTO_UPDATER_STATE, receive);
		ipcRenderer.send(IpcMessages.UPDATE_STATUS);
		return () => ipcRenderer.off(IpcRendererMessages.AUTO_UPDATER_STATE, receive);
	}, []);
	if (gameOpen) return null;
	if (status.state === 'downloading') {
		const { progress } = status;
		const label = progress
			? prettyBytes(progress.transferred) + ' / ' + prettyBytes(progress.total)
			: t('updater.download');
		return (
			<LinearProgress
				aria-label={label}
				title={label}
				sx={{ position: 'fixed', bottom: 0, left: 0, width: '100%', zIndex: 110 }}
				variant={progress ? 'determinate' : 'indeterminate'}
				value={progress?.percent}
			/>
		);
	}
	if (status.state === 'unavailable' || dismissed) return <ReleaseNotes automatic />;
	const close = () => setDismissed(true);
	const ready = status.state === 'downloaded';
	const failed = status.state === 'error';
	const action = () => {
		if (failed) void shell.openExternal(links.releases);
		else ipcRenderer.send(ready ? IpcMessages.RESTART_AND_UPDATE : IpcMessages.DOWNLOAD_UPDATE);
	};
	return (
		<Dialog fullWidth open onClose={close}>
			<DialogTitle>
				{failed ? t('updater.error') : t(ready ? 'updater.ready' : 'updater.available', { version: status.version })}
			</DialogTitle>
			{(failed || ready) && (
				<DialogContent>
					<DialogContentText>{failed ? status.error : t('updater.prompt')}</DialogContentText>
				</DialogContent>
			)}
			<DialogActions sx={{ flexWrap: 'wrap' }}>
				<Button onClick={close}>{t(failed ? 'updater.dismiss' : ready ? 'updater.defer' : 'updater.later')}</Button>
				<Button onClick={action}>
					{t(failed ? 'updater.manual' : ready ? 'updater.install' : 'updater.download')}
				</Button>
			</DialogActions>
		</Dialog>
	);
}
