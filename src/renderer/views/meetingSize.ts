import type { MeetingLayout } from '../../common/meetingLayout';
const legacyRatio = 854 / 579;
const tabletRatio = 1.72;
const viewportRatio = 16 / 9;
const tabletWidthScale = 1 / 1.192;

export function meetingSize(windowWidth: number, windowHeight: number, legacy: boolean) {
	if (legacy) {
		const width = Math.min(windowWidth, windowHeight * 0.96 * legacyRatio);
		return { width, height: width / legacyRatio };
	}
	const viewportWidth = Math.min(windowWidth, windowHeight * viewportRatio);
	const width = viewportWidth * (windowWidth < windowHeight * 1.45 ? 1 / 1.146 : tabletWidthScale);
	return { width, height: width / tabletRatio };
}

const profiles = {
	classic: {
		tablet: { width: '88.45%', height: '10.5%', left: '4.7%', top: '18.4703%' },
		slot: { width: '46.41%', height: '100%', marginBottom: '2%', marginRight: '2.34%', marginLeft: '0%' },
	},
	standard: {
		tablet: { width: '100%', height: '10.5%', left: '0.4%', top: '15%' },
		slot: { width: '30%', height: '109%', marginBottom: '1.9%', marginRight: '0.23%', marginLeft: '2.4%' },
	},
	aleLudu: {
		tablet: { width: '76%', height: '56%', left: '12.5%', top: '19%' },
		slot: { width: '21.5%', height: '18%', marginBottom: '3.2%', marginRight: '3.5%', marginLeft: '0%' },
	},
};

export function meetingGeometry(width: number, height: number, legacy: boolean, layout: MeetingLayout) {
	const selected = layout === 'auto' ? (legacy ? 'classic' : 'standard') : layout;
	return { ...meetingSize(width, height, selected === 'classic'), ...profiles[selected] };
}
