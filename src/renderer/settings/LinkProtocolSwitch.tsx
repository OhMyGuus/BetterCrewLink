import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IpcHandlerMessages } from '../../common/ipc-messages';
import { ipcRenderer } from '../lib/electron-bridge';
import { SwitchRow } from './SettingsControls';

export default function LinkProtocolSwitch() {
	const { t } = useTranslation();
	const [checked, setChecked] = useState<boolean | null>(null);
	const [failed, setFailed] = useState(false);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		ipcRenderer
			.invoke(IpcHandlerMessages.LINK_PROTOCOL)
			.then((value) => {
				if (typeof value === 'boolean') setChecked(value);
			})
			.catch((error) => console.warn('Cannot read link association', error));
	}, []);
	if (checked === null) return null;
	async function change(enable: boolean) {
		setBusy(true);
		try {
			const value = await ipcRenderer.invoke(IpcHandlerMessages.LINK_PROTOCOL, enable);
			setFailed(value !== enable);
			if (typeof value === 'boolean') setChecked(value);
		} catch {
			setFailed(true);
		} finally {
			setBusy(false);
		}
	}
	return (
		<SwitchRow
			label={t('settings.advanced.protocol')}
			checked={checked}
			disabled={busy}
			description={t(failed ? 'settings.advanced.protocol_error' : 'settings.advanced.protocol_hint')}
			onChange={change}
		/>
	);
}
