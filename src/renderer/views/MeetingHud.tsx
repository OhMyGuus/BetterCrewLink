import React, { useEffect, useMemo, useState } from 'react';
import { AmongUsState, GameState, VoiceState } from '../../common/AmongUsState';
import type { MeetingLayout } from '../../common/meetingLayout';
import Box from '@mui/material/Box';
import { meetingGeometry } from './meetingSize';

function useWindowSize() {
	const [windowSize, setWindowSize] = useState<[number, number]>([0, 0]);

	useEffect(() => {
		const onResize = () => {
			setWindowSize([window.innerWidth, window.innerHeight]);
		};
		window.addEventListener('resize', onResize);
		onResize();

		return () => window.removeEventListener('resize', onResize);
	}, []);
	return windowSize;
}

interface MeetingHudProps {
	gameState: AmongUsState;
	voiceState: VoiceState;
	playerColors: string[][];
	layout: MeetingLayout;
}

export function MeetingHud({ voiceState, gameState, playerColors, layout }: MeetingHudProps) {
	const [windowWidth, windowHeight] = useWindowSize();
	const { width, height, tablet, slot } = meetingGeometry(windowWidth, windowHeight, gameState.oldMeetingHud, layout);
	const players = useMemo(() => {
		if (!gameState.players) return null;
		return gameState.players.slice().sort((a, b) => {
			if ((a.disconnected || a.isDead) && (b.disconnected || b.isDead)) {
				return a.id - b.id;
			} else if (a.disconnected || a.isDead) {
				return 1000;
			} else if (b.disconnected || b.isDead) {
				return -1000;
			}
			return a.id - b.id;
		});
		// Freeze the slot order until the meeting ends.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [gameState.gameState]);
	if (!players || gameState.gameState !== GameState.DISCUSSION) return null;

	const overlays = players.map((player) => {
		const color = playerColors[player.colorId] ? playerColors[player.colorId][0] : '#C51111';

		return (
			<Box
				key={player.id}
				sx={{ ...slot, boxSizing: 'border-box', borderRadius: height / 100 + 'px' }}
				style={{
					opacity: voiceState.otherTalking[player.clientId] || (player.isLocal && voiceState.localTalking) ? 1 : 0,
					border: 'solid',
					borderWidth: '2px',
					borderColor: '#00000037',
					boxShadow: `0 0 ${height / 100}px ${height / 100}px ${color}`,
					transition: 'opacity 400ms',
				}}
			/>
		);
	});

	return (
		<Box sx={{ position: 'absolute', top: '50%', left: '50%', width, height, transform: 'translate(-50%, -50%)' }}>
			<Box sx={{ ...tablet, position: 'absolute', display: 'flex', flexWrap: 'wrap' }}>{overlays}</Box>
		</Box>
	);
}
