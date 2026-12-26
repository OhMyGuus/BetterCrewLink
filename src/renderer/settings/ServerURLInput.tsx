import React, { useEffect, useRef, useState } from 'react';
import {
	Alert,
	Button,
	Checkbox,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	FormControlLabel,
	MenuItem,
	Stack,
	TextField,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ipcRenderer } from '../lib/electron-bridge';
import { IpcHandlerMessages } from '../../common/ipc-messages';
import {
	defaultVoiceServer,
	newServer,
	readServerBook,
	serverConflict,
	serverNameLimit,
	serverOrigin,
	sortedServers,
	type ServerBook,
	type ServerChange,
	type VoiceServer,
} from '../../common/serverBook';
import { probeServer, type ProbeResult } from '../../common/serverProbe';

interface ServerDialogProps {
	book: ServerBook;
	close: () => void;
}

function ServerDialog({ book, close }: ServerDialogProps) {
	const { t } = useTranslation();
	const label = (key: string) => t('settings.servers.' + key);
	const [original, setOriginal] = useState(book.serverURL);
	const [entry, setEntry] = useState(book.voiceServers[0]);
	const [profiles, setProfiles] = useState<string[]>([]);
	const [iceError, setIceError] = useState(false);
	const [notice, setNotice] = useState('');
	const [pending, setPending] = useState(false);
	const [result, setResult] = useState<ProbeResult | 'checking'>();
	const probe = useRef<AbortController | null>(null);
	const conflict = serverConflict(book, original, entry.url);
	const origin = serverOrigin(entry.url);
	const disabled = pending || !origin || conflict;
	useEffect(() => {
		let disposed = false;
		void ipcRenderer
			.invoke(IpcHandlerMessages.ICE_PROFILE_NAMES)
			.then((names) => {
				if (!disposed && Array.isArray(names)) setProfiles(names);
			})
			.catch(() => {
				if (!disposed) setIceError(true);
			});
		return () => {
			disposed = true;
			probe.current?.abort();
		};
	}, []);

	function edit(changes: Partial<VoiceServer>) {
		if ('url' in changes) {
			probe.current?.abort();
			setResult(undefined);
			setNotice('');
		}
		setEntry({ ...entry, ...changes });
	}

	function select(url: string) {
		const item = book.voiceServers.find((server) => server.url === url);
		setOriginal(item?.url ?? '');
		edit(item ?? newServer(url));
	}

	async function check() {
		probe.current?.abort();
		const check = new AbortController();
		probe.current = check;
		setResult('checking');
		const status = await probeServer(entry.url, check.signal);
		if (!check.signal.aborted) setResult(status);
	}

	async function discover() {
		setPending(true);
		try {
			const target = serverOrigin(await ipcRenderer.invoke(IpcHandlerMessages.DISCOVER_SERVER, entry.url));
			if (target) edit({ url: target });
			setNotice(t(target ? 'settings.advanced.srv_found' : 'settings.advanced.srv_missing'));
		} catch {
			setNotice(t('settings.advanced.srv_missing'));
		} finally {
			setPending(false);
		}
	}

	async function save(change: ServerChange) {
		setPending(true);
		try {
			if (await ipcRenderer.invoke(IpcHandlerMessages.SERVER_CHANGE, book.serverURL, change)) return close();
			setNotice(label('failed'));
		} catch {
			setNotice(label('failed'));
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog fullWidth maxWidth="sm" open onClose={pending ? undefined : close}>
			<DialogTitle>{t('settings.advanced.change_server')}</DialogTitle>
			<DialogContent>
				<Stack spacing={2} sx={{ pt: 1 }}>
					<TextField
						select
						label={label('list')}
						slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
						value={original}
						onChange={(e) => select(e.target.value)}
						disabled={pending}
					>
						<MenuItem value="">{label('add')}</MenuItem>
						{sortedServers(book).map((item) => (
							<MenuItem key={item.url} value={item.url}>
								{item.favorite ? '★ ' : ''}
								{item.name ? item.name + ' · ' : ''}
								{item.url}
							</MenuItem>
						))}
					</TextField>
					<Stack direction="row" spacing={1}>
						<Button onClick={() => select('')} disabled={pending}>
							{label('add')}
						</Button>
						<Button
							disabled={!original || original === book.serverURL || pending}
							color="error"
							onClick={() => save({ action: 'remove', original })}
						>
							{label('remove')}
						</Button>
					</Stack>
					<TextField
						label={label('name')}
						value={entry.name}
						onChange={(e) => edit({ name: e.target.value })}
						slotProps={{ htmlInput: { maxLength: serverNameLimit } }}
						disabled={pending}
					/>
					<TextField
						label={t('settings.advanced.voice_server')}
						value={entry.url}
						onChange={(e) => edit({ url: e.target.value })}
						placeholder="https://voice.example.org"
						spellCheck={false}
						disabled={pending}
						error={conflict || (!!entry.url && !origin)}
						helperText={conflict ? label('conflict') : entry.url && !origin ? label('invalid') : ''}
					/>
					<Stack direction="row" spacing={1}>
						<Button disabled={!origin || pending} onClick={discover}>
							{t('settings.advanced.srv_find')}
						</Button>
						<Button disabled={!origin || pending || result === 'checking'} onClick={check}>
							{label('probe')}
						</Button>
					</Stack>
					{result && (
						<Alert severity={result === 'online' ? 'success' : result === 'checking' ? 'info' : 'warning'}>
							{label(result)}
						</Alert>
					)}
					{iceError && <Alert severity="warning">{t('settings.advanced.ice_read')}</Alert>}
					<TextField
						select
						label={label('ice')}
						slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
						value={entry.iceProfile}
						onChange={(e) => edit({ iceProfile: e.target.value })}
						disabled={pending || iceError}
					>
						<MenuItem value="">{label('inherit')}</MenuItem>
						{entry.iceProfile && !profiles.includes(entry.iceProfile) && (
							<MenuItem disabled value={entry.iceProfile}>
								{entry.iceProfile}
							</MenuItem>
						)}
						{profiles.map((name) => (
							<MenuItem key={name} value={name}>
								{name}
							</MenuItem>
						))}
					</TextField>
					<FormControlLabel
						control={
							<Checkbox
								checked={entry.favorite}
								disabled={pending}
								onChange={(e) => edit({ favorite: e.target.checked })}
							/>
						}
						label={label('favorite')}
					/>
					{notice && <Alert severity="info">{notice}</Alert>}
					<Alert severity="warning">{t('settings.advanced.voice_server_warning')}</Alert>
				</Stack>
			</DialogContent>
			<DialogActions sx={{ flexWrap: 'wrap' }}>
				<Button disabled={pending} onClick={() => select(defaultVoiceServer)}>
					{t('settings.advanced.reset_default')}
				</Button>
				<Button disabled={pending} onClick={close}>
					{t('buttons.cancel')}
				</Button>
				<Button variant="contained" disabled={disabled} onClick={() => save({ action: 'use', original, entry })}>
					{label('use')}
				</Button>
			</DialogActions>
		</Dialog>
	);
}

export default function ServerURLInput({ initialURL, saved }: { initialURL: string; saved?: VoiceServer[] }) {
	const { t } = useTranslation();
	const [book, setBook] = useState<ServerBook>();
	return (
		<>
			<Button
				variant="contained"
				color="secondary"
				size="small"
				sx={{ whiteSpace: 'nowrap' }}
				onClick={() => setBook(readServerBook(initialURL, saved))}
			>
				{t('settings.advanced.change_server')}
			</Button>
			{book && <ServerDialog book={book} close={() => setBook(undefined)} />}
		</>
	);
}
