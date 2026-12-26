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
