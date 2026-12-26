import React, { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { useTranslation } from 'react-i18next';

const release = '3.2.3';
const seenKey = 'releaseNotesSeen';

export default function ReleaseNotes({ automatic = false }: { automatic?: boolean }) {
	const { t } = useTranslation();
	const [open, setOpen] = useState(
		() =>
			automatic &&
			new URLSearchParams(window.location.search).get('version') === release &&
			localStorage.getItem(seenKey) !== release
	);
	function close() {
		setOpen(false);
		localStorage.setItem(seenKey, release);
	}

	return (
		<>
			{!automatic && <Button onClick={() => setOpen(true)}>{t('settings.release_notes.title')}</Button>}
			<Dialog open={open} onClose={close} maxWidth="xs" fullWidth scroll="paper">
				<DialogTitle>
					{t('settings.release_notes.title')} · {release}
				</DialogTitle>
				<DialogContent dividers>
					<ul style={{ paddingInlineStart: 18 }}>
						{['audio', 'lobby', 'shortcuts', 'game'].map((topic) => (
							<li key={topic}>{t(`settings.release_notes.${topic}`)}</li>
						))}
					</ul>
				</DialogContent>
				<DialogActions>
					<Button onClick={close}>{t('buttons.close')}</Button>
				</DialogActions>
			</Dialog>
		</>
	);
}
