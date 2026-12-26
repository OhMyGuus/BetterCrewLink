const roles = ['all', 'crew', 'impostors', 'none'] as const;
const statuses = ['all', 'living', 'dead'] as const;

export const voiceRuleOptions = {
	crewGhostHear: roles,
	crewGhostTalk: roles,
	impostorGhostHear: roles,
	impostorGhostTalk: roles,
	ghostHearStatus: statuses,
	ghostTalkStatus: ['default', ...statuses],
	impostorChannel: ['nearby', 'global', 'globalExceptComms'],
	ventFilter: ['all', 'inside', 'outside', 'off'],
} as const;

type Rule = keyof typeof voiceRuleOptions;
export type VoiceRules = {
	[K in Rule]: (typeof voiceRuleOptions)[K][number];
} & { cameraFilter: boolean };

export const defaultVoiceRules: VoiceRules = {
	crewGhostHear: 'all',
	crewGhostTalk: 'all',
	impostorGhostHear: 'all',
	impostorGhostTalk: 'all',
	ghostHearStatus: 'all',
	ghostTalkStatus: 'default',
	impostorChannel: 'nearby',
	ventFilter: 'all',
	cameraFilter: true,
};

interface Participant {
	isImpostor: boolean;
	isDead: boolean;
	inVent: boolean;
}

function matchesRole(role: (typeof roles)[number], player: Participant): boolean {
	return role == null || role === 'all' || role === (player.isImpostor ? 'impostors' : 'crew');
}

function matchesStatus(status: (typeof statuses)[number], player: Participant): boolean {
	return status === 'all' || status === (player.isDead ? 'dead' : 'living');
}

/** Both participants' rules must allow a ghost conversation. */
export function ghostVoiceAllowed(
	rules: VoiceRules & { haunting: boolean },
	listener: Participant,
	speaker: Participant
): boolean {
	if (listener.isDead) {
		const role = listener.isImpostor ? rules.impostorGhostHear : rules.crewGhostHear;
		if (!matchesRole(role, speaker) || !matchesStatus(rules.ghostHearStatus ?? 'all', speaker)) return false;
	}
	if (!speaker.isDead) return true;
	const role = speaker.isImpostor ? rules.impostorGhostTalk : rules.crewGhostTalk;
	if (!matchesRole(role, listener)) return false;
	const status = rules.ghostTalkStatus ?? 'default';
	if (status === 'default') return listener.isDead || (listener.isImpostor && rules.haunting);
	return matchesStatus(status, listener);
}

export function globalImpostorVoice(
	rules: VoiceRules,
	listener: Participant,
	speaker: Participant,
	commsSabotaged: boolean
): boolean {
	return (
		!listener.isDead &&
		!speaker.isDead &&
		listener.isImpostor &&
		speaker.isImpostor &&
		(rules.impostorChannel === 'global' || (rules.impostorChannel === 'globalExceptComms' && !commsSabotaged))
	);
}

export function ventFilterEnabled(rules: VoiceRules, listener: Participant, speaker: Participant): boolean {
	const inside = listener.inVent && !listener.isDead;
	if (!inside && (!speaker.inVent || speaker.isDead)) return false;
	const filter = rules.ventFilter ?? 'all';
	return filter === 'all' || filter === (inside ? 'inside' : 'outside');
}
