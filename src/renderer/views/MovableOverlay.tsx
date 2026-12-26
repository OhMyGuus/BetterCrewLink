import React, { useRef, useState } from 'react';
import { ISettings } from '../../common/ISettings';
import { placementStyle, relativePoint } from './overlayPlacement';

type Point = ISettings['overlayPoint'];

interface Props {
	point: Point;
	enabled: boolean;
	save: (point: Point) => void;
	children: React.ReactNode;
}

export function MovableOverlay({ point, enabled, save, children }: Props) {
	const grab = useRef<{ x: number; y: number; id: number } | null>(null);
	const [drag, setDrag] = useState<Point | null>(null);
	function position(e: React.PointerEvent<HTMLDivElement>) {
		const node = e.currentTarget;
		const frame = node.offsetParent?.getBoundingClientRect();
		const start = grab.current;
		if (!frame || !start || e.pointerId !== start.id) return;
		return relativePoint(
			e.clientX - frame.left - start.x,
			e.clientY - frame.top - start.y,
			frame.width,
			frame.height,
			node.offsetWidth,
			node.offsetHeight
		);
	}
	function cancel() {
		grab.current = null;
		setDrag(null);
	}
	return (
		<div
			style={{
				...placementStyle((enabled && drag) || point),
				maxWidth: '100%',
				maxHeight: '100%',
				touchAction: 'none',
				userSelect: 'none',
				cursor: enabled ? 'move' : undefined,
				outline: enabled ? '2px dashed #45dbbe' : undefined,
				outlineOffset: -2,
			}}
			onPointerDown={(e) => {
				if (!enabled || e.button !== 0 || grab.current) return;
				const rect = e.currentTarget.getBoundingClientRect();
				grab.current = { x: e.clientX - rect.left, y: e.clientY - rect.top, id: e.pointerId };
				e.currentTarget.setPointerCapture(e.pointerId);
			}}
			onPointerMove={(e) => {
				const next = position(e);
				if (enabled && next) setDrag(next);
			}}
			onPointerUp={(e) => {
				const next = position(e);
				if (enabled && next) {
					cancel();
					save(next);
				}
			}}
			onLostPointerCapture={cancel}
			onPointerCancel={cancel}
		>
			{children}
		</div>
	);
}
