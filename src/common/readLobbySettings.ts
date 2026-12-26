import { voiceRuleOptions, type VoiceRules } from './voiceRules';
import { selectLobbySettings } from './protocol/mobileFrame';

type VoiceSettings = VoiceRules & { maxDistance: number; gracePeriod: number; visionMultiplier: number };

/** Applies only known, correctly typed settings and recognized voice options. */
export function readLobbySettings<T extends VoiceSettings>(input: unknown, defaults: T): T {
	const settings = selectLobbySettings(input);
	for (const key of Object.keys(voiceRuleOptions) as (keyof typeof voiceRuleOptions)[]) {
		const value = settings[key];
		const allowed: readonly string[] = voiceRuleOptions[key];
		if (value !== undefined && !allowed.includes(value)) delete settings[key];
	}
	if (settings.maxDistance !== undefined && settings.maxDistance <= 0) delete settings.maxDistance;
	if (settings.visionMultiplier !== undefined && settings.visionMultiplier < 0) delete settings.visionMultiplier;
	if (settings.voiceDisguise !== undefined && (settings.voiceDisguise < 0 || settings.voiceDisguise > 100))
		delete settings.voiceDisguise;
	return Object.assign({}, defaults, settings);
}
