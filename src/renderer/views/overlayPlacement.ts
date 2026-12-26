import type { CSSProperties } from 'react';
import type { ISettings } from '../../common/ISettings';

type Point = ISettings['overlayPoint'];
function axis(value: number, room: number): number {
	return room > 0 ? Math.max(0, Math.min(1, value / room)) : 0;
}

export function relativePoint(
	left: number,
	top: number,
	width: number,
	height: number,
	boxWidth: number,
	boxHeight: number
): Point {
	return { x: axis(left, width - boxWidth), y: axis(top, height - boxHeight) };
}

export function placementStyle(point: Point): CSSProperties {
	const x = point.x * 100,
		y = point.y * 100;
	return { position: 'absolute', left: x + '%', top: y + '%', transform: 'translate(-' + x + '%, -' + y + '%)' };
}
