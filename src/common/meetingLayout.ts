export const meetingLayouts = ['auto', 'standard', 'classic', 'aleLudu'] as const;
export type MeetingLayout = (typeof meetingLayouts)[number];

export function isMeetingLayout(value: string): value is MeetingLayout {
	return meetingLayouts.some((layout) => layout === value);
}
