import React, { useEffect, useMemo, useState, CSSProperties } from 'react';
import { ipcRenderer } from '../lib/electron-bridge';
import { AmongUsState, GameState, VoiceState } from '../../common/AmongUsState';
import { IpcOverlayMessages, IpcMessages, IpcHandlerMessages } from '../../common/ipc-messages';
import { MovableOverlay } from './MovableOverlay';
import { setSetting } from '../settings/SettingsStore';
import { createRoot } from 'react-dom/client';
import '../css/overlay.css';
import Avatar from '../components/Avatar';
import { ISettings } from '../../common/ISettings';
import { DEFAULT_PLAYERCOLORS } from '../../common/playerColors';
import { MeetingHud } from './MeetingHud';

export interface playerContainerCss extends CSSProperties {
	'--size': string;
}

const Overlay: React.FC = function () {
	const [editing, setEditing] = useState(false);
	useEffect(() => {
		const change = (_: unknown, active: boolean) => setEditing(active);
		ipcRenderer.on(IpcOverlayMessages.EDITING, change);
		return () => ipcRenderer.off(IpcOverlayMessages.EDITING, change);
	}, []);
	const [gameState, setGameState] = useState<AmongUsState>(undefined as unknown as AmongUsState);
	const [voiceState, setVoiceState] = useState<VoiceState>(undefined as unknown as VoiceState);
	const [settings, setSettings] = useState<ISettings>(undefined as unknown as ISettings);
	const [playerColors, setColors] = useState<string[][]>(DEFAULT_PLAYERCOLORS);
	useEffect(() => {
		const onState = (_: unknown, newState: AmongUsState) => {
			setGameState(newState);
		};
		const onVoiceState = (_: unknown, newState: VoiceState) => {
			setVoiceState(newState);
		};
		const onSettings = (_: unknown, newState: ISettings) => {
			setSettings(newState);
		};
		const onColorChange = (_: unknown, colors: string[][]) => {
			setColors(colors);
		};
		ipcRenderer.on(IpcOverlayMessages.NOTIFY_GAME_STATE_CHANGED, onState);
		ipcRenderer.on(IpcOverlayMessages.NOTIFY_VOICE_STATE_CHANGED, onVoiceState);
		ipcRenderer.on(IpcOverlayMessages.NOTIFY_SETTINGS_CHANGED, onSettings);
		ipcRenderer.on(IpcOverlayMessages.NOTIFY_PLAYERCOLORS_CHANGED, onColorChange);
		ipcRenderer.send(IpcMessages.SEND_TO_MAINWINDOW, IpcOverlayMessages.REQUEST_INITVALUES);
		return () => {
			ipcRenderer.off(IpcOverlayMessages.NOTIFY_GAME_STATE_CHANGED, onState);
			ipcRenderer.off(IpcOverlayMessages.NOTIFY_VOICE_STATE_CHANGED, onVoiceState);
			ipcRenderer.off(IpcOverlayMessages.NOTIFY_SETTINGS_CHANGED, onSettings);
			ipcRenderer.off(IpcOverlayMessages.NOTIFY_PLAYERCOLORS_CHANGED, onColorChange);
		};
	}, []);

	if (editing && settings)
		return (
			<div
				style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.12)' }}
				onPointerDown={(e) => {
					if (e.target === e.currentTarget) void ipcRenderer.invoke(IpcHandlerMessages.EDIT_OVERLAY, false);
				}}
			>
				<MovableOverlay
					point={settings.overlayPoint}
					enabled
					save={(point) => {
						setSetting('overlayPoint', point);
						void ipcRenderer.invoke(IpcHandlerMessages.EDIT_OVERLAY, false);
					}}
				>
					<div style={{ textAlign: 'center', padding: 8, background: '#182538', borderRadius: 6 }}>
						✥ BetterCrewLink
					</div>
					{gameState && voiceState && gameState.gameState !== GameState.MENU && (
						<AvatarOverlay
							voiceState={voiceState}
							gameState={gameState}
							position="custom"
							compactOverlay={settings.compactOverlay}
						/>
					)}
				</MovableOverlay>
			</div>
		);
	if (!settings || !voiceState || !gameState || !settings.enableOverlay || gameState.gameState == GameState.MENU)
		return null;
	const avatars = (
		<AvatarOverlay
			voiceState={voiceState}
			gameState={gameState}
			position={settings.overlayPosition}
			compactOverlay={settings.compactOverlay}
		/>
	);
	return (
		<>
			{settings.meetingOverlay && gameState.gameState === GameState.DISCUSSION && (
				<MeetingHud
					layout={settings.meetingLayout}
					gameState={gameState}
					voiceState={voiceState}
					playerColors={playerColors}
				/>
			)}
			{settings.overlayPosition === 'custom' ? (
				<div style={{ position: 'fixed', inset: 0 }}>
					<MovableOverlay point={settings.overlayPoint} enabled={false} save={() => undefined}>
						{avatars}
					</MovableOverlay>
				</div>
			) : (
				settings.overlayPosition !== 'hidden' && avatars
			)}
		</>
	);
};

interface AvatarOverlayProps {
	voiceState: VoiceState;
	gameState: AmongUsState;
	position: ISettings['overlayPosition'];
	compactOverlay: boolean;
}

const AvatarOverlay: React.FC<AvatarOverlayProps> = ({
	voiceState,
	gameState,
	position,
	compactOverlay,
}: AvatarOverlayProps) => {
	const players = useMemo(() => {
		if (!gameState.players) return null;
		return gameState.players
			.filter((o) => !voiceState.localIsAlive || !(voiceState.otherDead[o.clientId] && !o.isLocal))
			.slice()
			.sort((a, b) => {
				if (
					(a.disconnected || voiceState.otherDead[a.clientId]) &&
					(b.disconnected || voiceState.otherDead[b.clientId])
				) {
					return a.id - b.id;
				} else if (a.disconnected || voiceState.otherDead[a.clientId]) {
					return 1000;
				} else if (b.disconnected || voiceState.otherDead[b.clientId]) {
					return -1000;
				}
				return a.id - b.id;
			});
	}, [gameState.players, voiceState.localIsAlive, voiceState.otherDead]);

	if (!gameState.players) return null;

	const positionParse = position === 'custom' ? 'left' : position.replace('1', '');

	const avatars: React.JSX.Element[] = [];
	const isOnSide = positionParse == 'right' || positionParse == 'left';
	const showName = isOnSide && (!compactOverlay || position === 'right1' || position === 'left1');
	const classnames: string[] = ['overlay-wrapper'];
	if (position === 'custom') classnames.push('free-placement');
	if (gameState.gameState == GameState.UNKNOWN || gameState.gameState == GameState.MENU) {
		classnames.push('gamestate_menu');
	} else {
		classnames.push('gamestate_game');
		classnames.push('overlay_postion_' + positionParse);
		if (compactOverlay || position === 'right1' || position === 'left1') {
			classnames.push('compactoverlay');
		}
		if (position === 'left1' || position === 'right1') {
			classnames.push('overlay_postion_' + position);
		}
	}

	players?.forEach((player) => {
		const vadHidden = player.shiftedColor !== -1 && gameState.gameState !== GameState.DISCUSSION;
		const voiceActivity =
			(!vadHidden || player.isLocal) &&
			(voiceState.otherTalking[player.clientId] || (player.isLocal && voiceState.localTalking));
		const showStatus = player.isLocal && (voiceState.muted || voiceState.deafened);
		if (!voiceActivity && compactOverlay && !showStatus) {
			return;
		}
		const peer = voiceState.playerSocketIds[player.clientId];
		const connected = voiceState.socketClients[peer]?.clientId === player.clientId;
		if (!connected && !player.isLocal) {
			return;
		}
		const talking = voiceActivity && !player.inVent;
		// const audio = voiceState.audioConnected[peer];
		avatars.push(
			<div key={player.id} className="player_wrapper">
				<div>
					<Avatar
						key={player.id}
						// connectionState={!connected ? 'disconnected' : audio ? 'connected' : 'novoice'}
						player={player}
						showborder={isOnSide && !compactOverlay}
						muted={voiceState.muted && player.isLocal}
						deafened={voiceState.deafened && player.isLocal}
						connectionState={'connected'}
						talking={talking}
						borderColor={player.isLocal && vadHidden ? 'gray' : '#2ecc71'}
						isUsingRadio={voiceState.impostorRadioClientId == player.clientId}
						isAlive={!voiceState.otherDead[player.clientId] || (player.isLocal && !player.isDead)}
						size={100}
						lookLeft={!(positionParse === 'left' || positionParse === 'bottom_left')}
						overflow={isOnSide && !showName}
						showHat={true}
						mod={voiceState.mod}
					/>
				</div>
				{showName && (
					<span
						className="playername"
						style={{
							opacity: (position === 'right1' || position === 'left1') && !talking ? 0 : 1,
						}}
					>
						<small>{player.name}</small>
					</span>
				)}
			</div>
		);
	});
	if (avatars.length === 0) return null;
	const playerContainerStyle = { '--size': 7.5 * (10 / avatars.length) + 'vh' } as playerContainerCss;
	return (
		<div>
			<div className={classnames.join(' ')} style={playerContainerStyle}>
				<div className="otherplayers">
					<div className="players_container playerContainerBack">{avatars}</div>
				</div>
			</div>
		</div>
	);
};

createRoot(document.getElementById('app')!).render(<Overlay />);

export default Overlay;
