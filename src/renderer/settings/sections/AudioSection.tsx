import React from 'react';
import { TFunction } from 'i18next';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import FormControlLabel from '@mui/material/FormControlLabel';
import TextField from '@mui/material/TextField';
import { ISettings } from '../../../common/ISettings';
import MicrophoneSoundBar from '../MicrophoneSoundBar';
import TestSpeakersButton from '../TestSpeakersButton';
import { pushToTalkOptions } from '../SettingsStore';
import { volumeGain, volumeLabel, volumePosition, volumeScale } from '../volumeScale';
import { ConfirmApi, SettingRow, SettingsSection, SliderRow, SwitchRow } from '../SettingsControls';

export interface MediaDevice {
	id: string;
	kind: MediaDeviceKind;
	label: string;
}

interface DeviceSelectProps {
	value: string;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
	onOpen: () => void;
}

const DeviceSelect: React.FC<DeviceSelectProps> = function ({ value, options, onChange, onOpen }) {
	return (
		<TextField
			select
			fullWidth
			size="small"
			variant="outlined"
			color="secondary"
			value={value}
			slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
			onChange={(ev) => onChange(ev.target.value)}
			onClick={onOpen}
		>
			{options.map((option) => (
				<option key={option.value} value={option.value}>
					{option.label}
				</option>
			))}
		</TextField>
	);
};

export interface AudioSectionProps {
	t: TFunction;
	settings: ISettings;
	setSettings: <K extends keyof ISettings>(setting: K, value: ISettings[K], persist?: boolean) => void;
	devices: MediaDevice[];
	refreshDevices: () => void;
	confirm: ConfirmApi['confirm'];
}

const AudioSection: React.FC<AudioSectionProps> = function ({
	t,
	settings,
	setSettings,
	devices,
	refreshDevices,
	confirm,
}) {
	const toOptions = (kind: MediaDeviceKind) =>
		devices.filter((device) => device.kind === kind).map((device) => ({ value: device.id, label: device.label }));

	return (
		<>
			<SettingsSection title={t('settings.audio.title')}>
				<SettingRow
					label={t('settings.audio.microphone')}
					control={
						<Stack sx={{ width: '100%' }} spacing={1}>
							<DeviceSelect
								value={settings.microphone}
								options={toOptions('audioinput')}
								onChange={(value) => setSettings('microphone', value)}
								onOpen={refreshDevices}
							/>
							<MicrophoneSoundBar t={t} settings={settings} />
						</Stack>
					}
				/>
				<SettingRow
					label={t('settings.audio.speaker')}
					control={
						<Stack sx={{ width: '100%', alignItems: 'stretch' }} spacing={1}>
							<DeviceSelect
								value={settings.speaker}
								options={toOptions('audiooutput')}
								onChange={(value) => setSettings('speaker', value)}
								onOpen={refreshDevices}
							/>
							<TestSpeakersButton t={t} speaker={settings.speaker} />
						</Stack>
					}
				/>
				<SwitchRow
					label={t('settings.audio.mute_cue_sounds')}
					checked={settings.muteCueSounds}
					onChange={(checked) => setSettings('muteCueSounds', checked)}
				/>
			</SettingsSection>

			<SettingsSection title={t('settings.audio.mode')}>
				<Box sx={{ px: 2, py: 1 }}>
					<RadioGroup
						value={settings.pushToTalkMode}
						onChange={(ev) => setSettings('pushToTalkMode', Number(ev.target.value))}
					>
						<FormControlLabel
							label={t('settings.audio.voice_activity')}
							value={pushToTalkOptions.VOICE}
							control={<Radio size="small" />}
						/>
						<FormControlLabel
							label={t('settings.audio.push_to_talk')}
							value={pushToTalkOptions.PUSH_TO_TALK}
							control={<Radio size="small" />}
						/>
						<FormControlLabel
							label={t('settings.audio.push_to_mute')}
							value={pushToTalkOptions.PUSH_TO_MUTE}
							control={<Radio size="small" />}
						/>
					</RadioGroup>
				</Box>
			</SettingsSection>

			<SettingsSection title={t('settings.audio.microphone')}>
				<SliderRow
					label={t('settings.audio.microphone_volume')}
					value={settings.microphoneGain}
					max={300}
					step={2}
					format={(value) => `${value}%`}
					disabled={settings.autoGainControl}
					disabledReason={t('settings.audio.auto_gain_disabled')}
					toggle={{
						checked: settings.microphoneGainEnabled,
						onChange: (checked) => setSettings('microphoneGainEnabled', checked),
					}}
					onChange={(value, persist) => setSettings('microphoneGain', value, persist)}
				/>
				<SliderRow
					label={t('settings.audio.microphone_sens')}
					value={+(1 - settings.micSensitivity).toFixed(2)}
					max={1}
					step={0.05}
					color={settings.micSensitivity < 0.3 ? 'primary' : 'secondary'}
					format={(value) => value.toFixed(2)}
					commitOnly
					disabled={settings.autoGainControl}
					disabledReason={t('settings.audio.auto_gain_disabled')}
					toggle={{
						checked: settings.micSensitivityEnabled,
						onChange: (checked) => setSettings('micSensitivityEnabled', checked),
					}}
					onChange={(value) =>
						confirm(
							t('settings.warning'),
							t('settings.audio.microphone_sens_warning'),
							() => setSettings('micSensitivity', 1 - value),
							Math.abs(value - 0.7) < 0.001 && settings.micSensitivity < 0.3
						)
					}
				/>
				<SwitchRow
					label={t('settings.beta.echocancellation')}
					description={t('settings.beta.echocancellation_description')}
					checked={settings.echoCancellation}
					onChange={(checked) => setSettings('echoCancellation', checked)}
				/>
				<SwitchRow
					label={t('settings.beta.noiseSuppression')}
					checked={settings.noiseSuppression}
					onChange={(checked) => setSettings('noiseSuppression', checked)}
				/>
				<SwitchRow
					label={t('settings.beta.autoGainControl')}
					description={t('settings.beta.autoGainControl_warning')}
					checked={settings.autoGainControl}
					onChange={(checked) =>
						confirm(
							t('settings.warning'),
							t('settings.beta.autoGainControl_warning'),
							() => setSettings('autoGainControl', checked),
							checked
						)
					}
				/>
			</SettingsSection>

			<SettingsSection>
				<SliderRow
					label={t('settings.audio.mastervolume')}
					value={volumePosition(settings.masterVolume / 100)}
					max={volumeScale.max}
					format={volumeLabel}
					onChange={(value, persist) => setSettings('masterVolume', volumeGain(value) * 100, persist)}
				/>
				<SliderRow
					label={t('settings.audio.crewvolume')}
					value={volumePosition(settings.crewVolumeAsGhost / 100)}
					max={volumePosition(1)}
					format={volumeLabel}
					onChange={(value, persist) => setSettings('crewVolumeAsGhost', volumeGain(value) * 100, persist)}
				/>
				<SliderRow
					label={t('settings.audio.ghostvolumeasimpostor')}
					value={volumePosition(settings.ghostVolumeAsImpostor / 100)}
					max={volumePosition(1)}
					format={volumeLabel}
					onChange={(value, persist) => setSettings('ghostVolumeAsImpostor', volumeGain(value) * 100, persist)}
				/>
			</SettingsSection>
		</>
	);
};

export default AudioSection;
