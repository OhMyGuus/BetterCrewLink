// prettier-ignore
export type ModsType =
	| 'NONE'
	| 'TOWN_OF_US_MIRA'
	| 'TOWN_OF_US'
	| 'THE_OTHER_ROLES'
	| 'SUBMERGED'
	| 'EHR'
	| 'LAS_MONJAS'
	| 'OTHER';

export interface AmongusMod {
	id: ModsType;
	label: string;
	plugin?: RegExp;
}

export const submergedPlugin = /^Submerged\.dll$/i;
export const modList: AmongusMod[] = [
	{
		id: 'NONE',
		label: 'None',
	},
	{
		id: 'TOWN_OF_US_MIRA',
		label: 'Town of Us: Mira',
		plugin: /TownOfUs[._ -]?Mira/i,
	},
	{
		id: 'TOWN_OF_US',
		label: 'Town of Us: Reactivated',
		plugin: /TownOfUs/i,
	},
	{
		id: 'THE_OTHER_ROLES',
		label: 'The Other Roles',
		plugin: /TheOtherRoles/i,
	},
	{
		id: 'EHR',
		label: 'Endless Host Roles',
		plugin: /^(?:EHR|EndlessHostRoles)\.dll$/i,
	},
	{
		id: 'LAS_MONJAS',
		label: 'Las Monjas',
		plugin: /LasMonjas/i,
	},
	{
		id: 'SUBMERGED',
		label: 'Submerged',
		plugin: submergedPlugin,
	},
	{
		id: 'OTHER',
		label: 'Other',
	},
];

export function compatibleMods(local: ModsType, lobby: string): boolean {
	return local === lobby || ((local === 'NONE' || local === 'EHR') && (lobby === 'NONE' || lobby === 'EHR'));
}
