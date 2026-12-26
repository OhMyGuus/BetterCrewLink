import React, { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import { DialogContent, DialogTitle, DialogActions, Dialog, Button, TextField } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { isHttpUri, isHttpsUri } from 'valid-url';
import { ipcRenderer } from '../lib/electron-bridge';
import { IpcHandlerMessages } from '../../common/ipc-messages';

type URLInputProps = {
	t: (key: string) => string;
	initialURL: string;
	onValidURL: (url: string) => void;
	sx?: SxProps<Theme>;
};

function validateServerUrl(uri: string): boolean {
	try {
		if (!isHttpUri(uri) && !isHttpsUri(uri)) return false;
		const url = new URL(uri);
		if (url.hostname === 'discord.gg') return false;
		if (url.pathname !== '/') return false;
		return true;
	} catch {
		return false;
	}
}

const RawServerURLInput: React.FC<URLInputProps> = function ({ t, initialURL, onValidURL, sx }: URLInputProps) {
	const [isValidURL, setURLValid] = useState(true);
	const [currentURL, setCurrentURL] = useState(initialURL);
	const [open, setOpen] = useState(false);
	const [searching, setSearching] = useState(false);
	const [notice, setNotice] = useState('');
	async function discover() {
		setSearching(true);
		try {
			const target = await ipcRenderer.invoke(IpcHandlerMessages.DISCOVER_SERVER, currentURL);
			if (typeof target === 'string' && validateServerUrl(target)) {
				setCurrentURL(target);
				setURLValid(true);
				setNotice('srv_found');
			} else setNotice('srv_missing');
		} catch {
			setNotice('srv_missing');
		} finally {
			setSearching(false);
		}
	}

	useEffect(() => {
		setCurrentURL(initialURL);
		setURLValid(true);
	}, [initialURL]);

	function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
		setNotice('');
		const url = event.target.value.trim();
		setCurrentURL(url);
		if (validateServerUrl(url)) {
			setURLValid(true);
		} else {
			setURLValid(false);
		}
	}

	return (
		<>
			<Button
				variant="contained"
				color="secondary"
				size="small"
				sx={{ whiteSpace: 'nowrap' }}
				disabled={searching}
				onClick={() => {
					setCurrentURL(initialURL);
					setNotice('');
					setURLValid(true);
					setOpen(true);
				}}
			>
				{t('settings.advanced.change_server')}
			</Button>
			<Dialog fullWidth maxWidth="sm" open={open} onClose={() => setOpen(false)}>
				<DialogTitle>{t('settings.advanced.change_server')}</DialogTitle>
				<DialogContent sx={sx}>
					<TextField
						fullWidth
						error={!isValidURL}
						spellCheck={false}
						disabled={searching}
						label={t('settings.advanced.voice_server')}
						value={currentURL}
						onChange={handleChange}
						variant="outlined"
						color="primary"
						helperText={isValidURL ? '' : t('settings.advanced.voice_server')}
					/>
					<Button disabled={!isValidURL || searching} onClick={discover}>
						{t('settings.advanced.srv_find')}
					</Button>
					{notice && <Alert severity="info">{t('settings.advanced.' + notice)}</Alert>}
					<Alert severity="error">{t('settings.advanced.voice_server_warning')}</Alert>
					<Button
						color="primary"
						variant="contained"
						onClick={() => {
							setOpen(false);
							setURLValid(true);
							onValidURL('https://bettercrewl.ink');
						}}
					>
						{t('settings.advanced.reset_default')}
					</Button>
				</DialogContent>
				<DialogActions>
					<Button
						color="primary"
						onClick={() => {
							setURLValid(true);
							setOpen(false);
							setCurrentURL(initialURL);
						}}
					>
						{t('buttons.cancel')}
					</Button>
					<Button
						disabled={!isValidURL || searching}
						color="primary"
						onClick={() => {
							setOpen(false);
							let url = currentURL;
							if (url.endsWith('/')) url = url.substring(0, url.length - 1);
							onValidURL(url);
						}}
					>
						{t('buttons.confirm')}
					</Button>
				</DialogActions>
			</Dialog>
		</>
	);
};

const ServerURLInput = React.memo(RawServerURLInput);

export default ServerURLInput;
