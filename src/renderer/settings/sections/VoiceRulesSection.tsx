import React from 'react';
import type { TFunction } from 'i18next';
import type { ILobbySettings } from '../../../common/ISettings';
import { defaultVoiceRules, voiceRuleOptions } from '../../../common/voiceRules';
import { SelectRow, SettingsSection, SwitchRow } from '../SettingsControls';

interface VoiceRulesSectionProps {
	t: TFunction;
	values: ILobbySettings;
	disabled: boolean;
	disabledReason?: string;
	update: (partial: Partial<ILobbySettings>) => void;
}

const keys = Object.keys(voiceRuleOptions) as (keyof typeof voiceRuleOptions)[];

export function VoiceRulesSection({ t, values, disabled, disabledReason, update }: VoiceRulesSectionProps) {
	const label = (name: string) => t('settings.lobbysettings.voice_rules.' + name);
	return (
		<SettingsSection title={label('title')}>
			{keys.map((key) => (
				<SelectRow
					key={key}
					label={label(key)}
					description={key === 'ghostTalkStatus' || key === 'impostorChannel' ? label(key + '_help') : undefined}
					disabled={disabled}
					disabledReason={disabledReason}
					value={values[key] ?? defaultVoiceRules[key]}
					options={voiceRuleOptions[key].map((value) => ({ value, label: label(value) }))}
					onChange={(value) => update({ [key]: value })}
				/>
			))}
			<SwitchRow
				label={label('cameraFilter')}
				disabled={disabled || !values.hearThroughCameras}
				disabledReason={values.hearThroughCameras ? disabledReason : label('cameraFilter_help')}
				checked={values.cameraFilter ?? defaultVoiceRules.cameraFilter}
				onChange={(cameraFilter) => update({ cameraFilter })}
			/>
		</SettingsSection>
	);
}
