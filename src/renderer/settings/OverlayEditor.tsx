import React, { useEffect, useState } from 'react';
import { Button, Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { IpcHandlerMessages, IpcOverlayMessages } from '../../common/ipc-messages';
import type { ISettings } from '../../common/ISettings';
import { ipcRenderer } from '../lib/electron-bridge';
import { MovableOverlay } from '../views/MovableOverlay';

type Point = ISettings['overlayPoint'];

export default function OverlayEditor({ point, save }: { point: Point; save: (p: Point) => void }) {
	const { t } = useTranslation();
	const [editing, setEditing] = useState(false);
	const [unavailable, setUnavailable] = useState(false);
	useEffect(() => {
		const change = (_: unknown, active: boolean) => setEditing(active);
		ipcRenderer.on(IpcOverlayMessages.EDITING, change);
		return () => {
			ipcRenderer.off(IpcOverlayMessages.EDITING, change);
			void ipcRenderer.invoke(IpcHandlerMessages.EDIT_OVERLAY, false);
		};
	}, []);
	return (
		<Box sx={{ px: 2, pb: 2 }}>
			<Typography variant="caption">{t('settings.overlay.place_hint')}</Typography>
			<Box
				sx={{
					position: 'relative',
					height: 160,
					border: '1px solid #53667c',
					background: '#0f1625',
					borderRadius: 1,
					my: 1,
				}}
			>
				<MovableOverlay enabled point={point} save={save}>
					<Box sx={{ background: '#253950', p: 1, borderRadius: 1 }}>✥ BCL</Box>
				</MovableOverlay>
			</Box>
			<Button
				onClick={async () => {
					const active = await ipcRenderer.invoke(IpcHandlerMessages.EDIT_OVERLAY, !editing);
					setUnavailable(!editing && !active);
					setEditing(!!active);
				}}
			>
				{t(editing ? 'buttons.cancel' : 'settings.overlay.place_live')}
			</Button>
			<Button disabled={editing} onClick={() => save({ x: 1, y: 0.5 })}>
				{t('settings.overlay.place_reset')}
			</Button>
			{unavailable && <Typography variant="caption">{t('settings.overlay.place_offline')}</Typography>}
		</Box>
	);
}
