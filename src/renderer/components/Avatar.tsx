import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '../../common/AmongUsState';
import { getCosmetic, redAlive, cosmeticType, getHatDementions, useHatsLoaded, HatDementions } from '../lib/cosmetics';
import Box from '@mui/material/Box';
import MicOff from '@mui/icons-material/MicOff';
import VolumeOff from '@mui/icons-material/VolumeOff';
import WifiOff from '@mui/icons-material/WifiOff';
import LinkOff from '@mui/icons-material/LinkOff';
import ErrorOutlineOutlined from '@mui/icons-material/ErrorOutlineOutlined'; //@ts-ignore
import RadioSVG from '../../../static/radio.svg';
import { Tooltip } from '@mui/material';
import { SocketConfig } from '../../common/ISettings';
import Slider from '@mui/material/Slider';
import VolumeUp from '@mui/icons-material/VolumeUp';
import IconButton from '@mui/material/IconButton';
import Grid from '@mui/material/Grid';
import { ModsType } from '../../common/Mods';
import { volumeGain, volumeLabel, volumePosition, volumeScale } from '../settings/volumeScale';

const useStyles = () => ({
	canvas: {
		position: 'absolute',
		width: '100%',
	},
	icon: {
		background: '#ea3c2a',
		position: 'absolute',
		left: '50%',
		top: '50%',
		transform: 'translate(-50%, -50%)',
		border: '2px solid #690a00',
		borderRadius: '50%',
		padding: '2px',
		zIndex: 10,
	},
	iconNoBackground: {
		position: 'absolute',
		left: '50%',
		top: '50%',
		transform: 'translate(-50%, -50%)',
		borderRadius: '50%',
		padding: '2px',
		zIndex: 10,
	},
	relative: {
		position: 'relative',
	},
	slidecontainer: {
		minWidth: '80px',
	},
	innerTooltip: {
		textAlign: 'center',
	},
});

export interface CanvasProps {
	hat: string;
	skin: string;
	visor: string;
	isAlive: boolean;
	lookLeft: boolean;
	size: number;
	borderColor: string;
	color: number;
	overflow: boolean;
	usingRadio: boolean | undefined;
	onClick?: () => void;
	mod: ModsType;
}

export interface AvatarProps {
	talking: boolean;
	borderColor: string;
	isAlive: boolean;
	player: Player;
	size: number;
	deafened?: boolean;
	muted?: boolean;
	connectionState?: 'disconnected' | 'novoice' | 'connected';
	socketConfig?: SocketConfig;
	showborder?: boolean;
	showHat?: boolean;
	lookLeft?: boolean;
	overflow?: boolean;
	isUsingRadio?: boolean;
	onConfigChange?: (config: SocketConfig, persist: boolean) => void;
	mod: ModsType;
}

interface PlayerConfigTooltipProps {
	name: string;
	config: SocketConfig;
	onChange?: (config: SocketConfig, persist: boolean) => void;
}

const PlayerConfigTooltip: React.FC<PlayerConfigTooltipProps> = function ({ name, config, onChange }) {
	const classes = useStyles();
	const [volume, setVolume] = useState(config.volume);
	const dragging = useRef(false);

	useEffect(() => {
		if (!dragging.current) setVolume(config.volume);
	}, [config.volume]);

	return (
		<Box sx={classes.innerTooltip}>
			<b>{name}</b>
			<Grid container spacing={0} sx={classes.slidecontainer}>
				<Grid>
					<IconButton
						onClick={() => onChange?.({ ...config, isMuted: !config.isMuted }, true)}
						style={{ margin: '1px 1px 0px 0px' }}
						size="large"
					>
						{config.isMuted ? (
							<VolumeOff color="primary" sx={classes.iconNoBackground} />
						) : (
							<VolumeUp color="primary" sx={classes.iconNoBackground} />
						)}
					</IconButton>
				</Grid>
				<Grid size="grow">
					<Slider
						size="small"
						value={volumePosition(volume)}
						{...volumeScale}
						onChange={(_, newValue) => {
							dragging.current = true;
							const gain = volumeGain(newValue as number);
							setVolume(gain);
							onChange?.({ ...config, volume: gain }, false);
						}}
						onChangeCommitted={(_, newValue) => {
							dragging.current = false;
							onChange?.({ ...config, volume: volumeGain(newValue as number) }, true);
						}}
						valueLabelDisplay={'auto'}
						valueLabelFormat={volumeLabel}
						getAriaValueText={volumeLabel}
						aria-labelledby="continuous-slider"
					/>
				</Grid>
			</Grid>
		</Box>
	);
};

const Avatar: React.FC<AvatarProps> = function ({
	talking,
	deafened,
	muted,
	borderColor,
	isAlive,
	player,
	size,
	connectionState,
	socketConfig,
	showborder,
	showHat,
	isUsingRadio,
	lookLeft = false,
	overflow = false,
	onConfigChange,
	mod,
}: AvatarProps) {
	const classes = useStyles();
	let icon;
	deafened = deafened === true || socketConfig?.isMuted === true || socketConfig?.volume === 0;
	switch (connectionState) {
		case 'connected':
			if (deafened) {
				icon = <VolumeOff sx={classes.icon} />;
			} else if (muted) {
				icon = <MicOff sx={classes.icon} />;
			}
			break;
		case 'novoice':
			icon = <LinkOff sx={classes.icon} style={{ background: '#e67e22', borderColor: '#694900' }} />;
			break;
		case 'disconnected':
			icon = <WifiOff sx={classes.icon} />;
			break;
	}
	if (player.bugged) {
		icon = <ErrorOutlineOutlined sx={classes.icon} style={{ background: 'red', borderColor: '' }} />;
	}
	const canvas = (
		<Canvas
			color={player.colorId}
			hat={showHat === false ? '' : player.hatId}
			visor={showHat === false ? '' : player.visorId}
			skin={player.skinId}
			isAlive={isAlive}
			lookLeft={lookLeft === true}
			borderColor={talking ? borderColor : showborder === true ? '#ccbdcc86' : 'transparent'}
			size={size}
			overflow={overflow}
			usingRadio={isUsingRadio}
			mod={mod}
		/>
	);

	if (socketConfig) {
		return (
			<Tooltip
				title={<PlayerConfigTooltip name={player.name} config={socketConfig} onChange={onConfigChange} />}
				leaveDelay={300}
				arrow
				placement="top"
			>
				<Box sx={classes.relative}>
					{canvas}
					{icon}
				</Box>
			</Tooltip>
		);
	} else {
		return (
			<Box sx={classes.relative}>
				{canvas}
				{icon}
			</Box>
		);
	}
};

interface UseCanvasStylesParams {
	isAlive: boolean;
	dementions: {
		hat: HatDementions;
		visor: HatDementions;
		skin: HatDementions;
	};
	lookLeft: boolean;
	size: number;
	borderColor: string;
	paddingLeft: number;
}
const useCanvasStyles = (props: UseCanvasStylesParams) => ({
	base: {
		width: '105%',
		position: 'absolute',
		top: '22%',
		left: props.paddingLeft,
		zIndex: 2,
	},
	hat: {
		pointerEvents: 'none',
		width: props.dementions.hat.width,
		position: 'absolute',
		top: `calc(22% + ${props.dementions.hat.top})`,
		left: `calc(${props.dementions.hat.left} + ${Math.max(2, props.size / 40) / 2 + props.paddingLeft}px)`,
		zIndex: 4,
		display: props.isAlive ? 'block' : 'none',
	},
	skin: {
		pointerEvents: 'none',
		width: props.dementions.skin.width,
		position: 'absolute',
		top: `calc(22% + ${props.dementions.skin.top})`,
		left: `calc(${props.dementions.skin.left} + ${Math.max(2, props.size / 40) / 2 + props.paddingLeft}px)`,
		zIndex: 3,
		display: props.isAlive ? 'block' : 'none',
	},
	visor: {
		pointerEvents: 'none',
		width: props.dementions.visor.width,
		position: 'absolute',
		top: `calc(22% + ${props.dementions.visor.top})`,
		left: `calc(${props.dementions.visor.left} + ${Math.max(2, props.size / 40) / 2 + props.paddingLeft}px)`,
		zIndex: 3,
		display: props.isAlive ? 'block' : 'none',
	},
	avatar: {
		// overflow: 'hidden',
		borderRadius: '50%',
		position: 'relative',
		borderStyle: 'solid',
		transition: 'border-color .2s ease-out',
		borderColor: props.borderColor,
		borderWidth: Math.max(2, props.size / 40),
		transform: props.lookLeft ? 'scaleX(-1)' : 'scaleX(1)',
		width: '100%',
		paddingBottom: '100%',
		cursor: 'pointer',
	},
	radio: {
		position: 'absolute',
		left: '70%',
		top: '80%',
		width: '30px',
		transform: 'translate(-50%, -50%)',
		fill: 'white',
		padding: '2px',
		zIndex: 12,
	},
});

const Canvas = React.memo(function Canvas({
	hat,
	skin,
	visor,
	isAlive,
	lookLeft,
	size,
	borderColor,
	color,
	overflow,
	usingRadio,
	onClick,
	mod,
}: CanvasProps) {
	const hatsLoaded = useHatsLoaded();
	const hatImg = useMemo(() => {
		return {
			base: getCosmetic(color, isAlive, cosmeticType.base),
			hat_front: !hatsLoaded ? '' : getCosmetic(color, isAlive, cosmeticType.hat, hat, mod),
			hat_back: !hatsLoaded ? '' : getCosmetic(color, isAlive, cosmeticType.hat_back, hat, mod),
			skin: !hatsLoaded ? '' : getCosmetic(color, isAlive, cosmeticType.hat, skin, mod),
			visor: !hatsLoaded ? '' : getCosmetic(color, isAlive, cosmeticType.hat, visor, mod),
			dementions: {
				hat: getHatDementions(hat, mod),
				visor: getHatDementions(visor, mod),
				skin: getHatDementions(skin, mod),
			},
		};
	}, [color, hat, skin, visor, hatsLoaded, isAlive, mod]);

	const classes = useCanvasStyles({
		isAlive,
		dementions: hatImg.dementions,
		lookLeft,
		size,
		borderColor,
		paddingLeft: -7,
	});
	const onerror = (e: React.SyntheticEvent<HTMLImageElement>) => {
		e.currentTarget.style.display = 'none';
	};

	const onload = (e: React.SyntheticEvent<HTMLImageElement>) => {
		e.currentTarget.style.display = '';
	};

	const hatElement = (
		<>
			{hatImg.hat_front && (
				<Box component="img" src={hatImg.hat_front} sx={classes.hat} onError={onerror} onLoad={onload} />
			)}
			{hatImg.visor && <Box component="img" src={hatImg.visor} sx={classes.visor} onError={onerror} onLoad={onload} />}

			{hatImg.hat_back && (
				<Box
					component="img"
					src={hatImg.hat_back}
					sx={classes.hat}
					style={{ zIndex: 1 }}
					onError={onerror}
					onLoad={onload}
				/>
			)}
		</>
	);

	return (
		<>
			<Box sx={classes.avatar} onClick={onClick}>
				<Box
					sx={classes.avatar}
					style={{
						overflow: 'hidden',
						position: 'absolute',
						top: Math.max(2, size / 40) * -1,
						left: Math.max(2, size / 40) * -1,
						transform: 'unset',
					}}
				>
					<Box
						component="img"
						src={hatImg.base}
						sx={classes.base}
						onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
							e.currentTarget.onerror = null;
							e.currentTarget.src = redAlive;
						}}
					/>

					{hatImg.skin && <Box component="img" src={hatImg.skin} sx={classes.skin} onError={onerror} onLoad={onload} />}
					{overflow && hatElement}
				</Box>
				{!overflow && hatElement}
				{usingRadio && <Box component="img" src={RadioSVG} sx={classes.radio} />}
			</Box>
		</>
	);
});

export default Avatar;
