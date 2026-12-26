import React, { useState } from 'react';
import {
	Alert,
	Button,
	Dialog,
	DialogTitle,
	DialogContent,
	DialogActions,
	MenuItem,
	Stack,
	TextField,
	Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { IceProfile, validBook } from '../../common/iceProfiles';
import { IpcHandlerMessages } from '../../common/ipc-messages';
import { ipcRenderer } from '../lib/electron-bridge';
import { SettingRow } from './SettingsControls';

export default function IceProfiles() {
	const { t } = useTranslation();
	const label = (key: string) => t('settings.advanced.ice_' + key);
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [profiles, setProfiles] = useState<IceProfile[]>([]);
	const [index, select] = useState(-1);
	const current = profiles[index];
	const cleaned = profiles.map((p) => ({
		...p,
		name: p.name.trim(),
		urls: p.urls.map((s) => s.trim()).filter(Boolean),
	}));
	const book = { profiles: cleaned, selected: cleaned[index]?.name ?? '' };
	const valid = validBook(book);
	function close() {
		setOpen(false);
		setProfiles([]);
		select(-1);
		setError('');
	}
	async function show() {
		setBusy(true);
		try {
			const saved = await ipcRenderer.invoke(IpcHandlerMessages.ICE_PROFILES);
			if (!validBook(saved)) throw new Error('Invalid profiles');
			setProfiles(saved.profiles);
			select(saved.profiles.findIndex((p) => p.name === saved.selected));
		} catch {
			setError('read');
		} finally {
			setBusy(false);
			setOpen(true);
		}
	}
	function update(changes: Partial<IceProfile>) {
		setProfiles(profiles.map((profile, i) => (i === index ? { ...profile, ...changes } : profile)));
	}
	async function save() {
		setBusy(true);
		try {
			if (await ipcRenderer.invoke(IpcHandlerMessages.ICE_PROFILES, book)) close();
			else setError('write');
		} catch {
			setError('write');
		} finally {
			setBusy(false);
		}
	}
	return (
		<>
			<SettingRow
				label={label('title')}
				description={label('hint')}
				controlWidth="auto"
				control={
					<Button disabled={busy} onClick={show}>
						{label('manage')}
					</Button>
				}
			/>
			<Dialog open={open} onClose={busy ? undefined : close} fullWidth maxWidth="xs">
				<DialogTitle>{label('title')}</DialogTitle>
				<DialogContent>
					<Stack spacing={2} sx={{ pt: 1 }}>
						{error && <Alert severity="error">{label(error)}</Alert>}
						{error !== 'read' && (
							<>
								<Typography variant="body2">{label('help')}</Typography>
								<TextField
									select
									label={label('active')}
									value={index}
									onChange={(e) => select(Number(e.target.value))}
								>
									<MenuItem value={-1}>{label('server')}</MenuItem>
									{profiles.map((p, i) => (
										<MenuItem key={i} value={i}>
											{p.name || label('new')}
										</MenuItem>
									))}
								</TextField>
								{current && (
									<>
										<TextField
											label={label('name')}
											value={current.name}
											onChange={(e) => update({ name: e.target.value })}
										/>
										<TextField
											multiline
											minRows={2}
											label={label('urls')}
											placeholder="stun:example.org:3478"
											value={current.urls.join('\n')}
											onChange={(e) => update({ urls: e.target.value.split('\n') })}
										/>
										<TextField
											label={label('user')}
											autoComplete="off"
											value={current.username}
											onChange={(e) => update({ username: e.target.value })}
										/>
										<TextField
											type="password"
											autoComplete="new-password"
											label={label('password')}
											value={current.credential}
											onChange={(e) => update({ credential: e.target.value })}
										/>
									</>
								)}
								{!valid && <Alert severity="warning">{label('invalid')}</Alert>}
								<Stack direction="row">
									<Button
										disabled={!valid || busy || profiles.length >= 32}
										onClick={() => {
											select(profiles.length);
											setProfiles([...profiles, { name: '', urls: [], username: '', credential: '' }]);
										}}
									>
										{label('new')}
									</Button>
									{current && (
										<Button
											color="error"
											disabled={busy}
											onClick={() => {
												setProfiles(profiles.filter((_, i) => i !== index));
												select(-1);
											}}
										>
											{label('remove')}
										</Button>
									)}
								</Stack>
							</>
						)}
					</Stack>
				</DialogContent>
				<DialogActions>
					<Button disabled={busy} onClick={close}>
						{t('buttons.cancel')}
					</Button>
					<Button disabled={!valid || busy} onClick={save}>
						{error === 'read' ? label('reset') : t('buttons.confirm')}
					</Button>
				</DialogActions>
			</Dialog>
		</>
	);
}
