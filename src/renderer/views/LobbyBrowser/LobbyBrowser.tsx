import React, { useEffect, useState } from 'react';
import { styled } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import { ipcRenderer } from '../../lib/electron-bridge';
import { IpcHandlerMessages, IpcMessages, IpcRendererMessages } from '../../../common/ipc-messages';
import io, { Socket } from 'socket.io-client';
import type { ClientEvents, ServerEvents } from '../../../common/protocol/events';
import i18next from 'i18next';
import { Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Tooltip } from '@mui/material';
import languages from '../../language/languages';
import { PublicLobbyMap, PublicLobby } from '../../../common/PublicLobby';
import { compatibleMods, modList, ModsType } from '../../../common/Mods';
import { GameState } from '../../../common/AmongUsState';
import { initSettings, SettingsStore } from '../../settings/SettingsStore';
import type { ISettings } from '../../../common/ISettings';

const StyledTableCell = styled(TableCell)(({ theme }) => ({
	'&.MuiTableCell-head': {
		backgroundColor: '#1d1a23',
		color: theme.palette.common.white,
	},
	'&.MuiTableCell-body': {
		fontSize: 14,
	},
}));

const StyledTableRow = styled(TableRow)({
	'&:nth-of-type(odd)': {
		backgroundColor: '#25232a',
	},
	'&:nth-of-type(even)': {
		backgroundColor: '#1d1a23',
	},
});

const useStyles = () => ({
	table: {
		minWidth: 700,
	},
	container: {
		maxHeight: '400px',
	},
});

const servers: {
	[server: string]: string;
} = {
	// '50.116.1.42': 'North America',
	// '172.105.251.170': 'Europe',
	// '139.162.111.196': 'Asia',
	'192.241.154.115': 'skeld.net',
	'154.16.67.100': 'Modded (North America)',
	'78.47.142.18': 'Modded (Europe)',
};

function sortLobbies(a: PublicLobby, b: PublicLobby) {
	if (a.gameState === GameState.LOBBY && b.gameState !== GameState.LOBBY) {
		return -1;
	} else if (b.gameState === GameState.LOBBY && a.gameState !== GameState.LOBBY) {
		return 1;
	} else {
		if (b.current_players === b.max_players && a.current_players !== a.max_players) {
			return -1;
		}
		if (a.current_players === a.max_players && b.current_players !== b.max_players) {
			return 1;
		}
		if (a.current_players < b.current_players) {
			return 1;
		} else if (a.current_players > b.current_players) {
			return -1;
		}
		return 0;
	}
}

function getModName(mod: string): string {
	return modList.find((o) => o.id === mod)?.label || (mod ?? 'None');
}

export interface LobbyBrowserProps {
	t: (key: string) => string;
}

export default function LobbyBrowser({ t }: LobbyBrowserProps) {
	const classes = useStyles();
	const [publiclobbies, setPublicLobbies] = useState<PublicLobbyMap>({});
	const [socket, setSocket] = useState<Socket<ServerEvents, ClientEvents>>();
	const [code, setCode] = React.useState('');
	const [, forceRender] = useState({});

	const [mod, setMod] = useState<ModsType>('NONE');
	const [server, setServer] = useState('');
	const [unavailable, setUnavailable] = useState(false);

	useEffect(() => {
		let cancelled = false;
		let modChanged = false;
		const onModChanged = (_: unknown, current: ModsType) => {
			modChanged = true;
			setMod(current);
		};
		ipcRenderer.on(IpcRendererMessages.MOD_CHANGED, onModChanged);
		ipcRenderer.invoke(IpcMessages.REQUEST_MOD).then((mod: ModsType) => {
			if (!cancelled && !modChanged) setMod(mod);
		});

		const onSettings = (settings: ISettings) => setServer(settings.serverURL);
		initSettings().then((settings) => {
			if (cancelled) return;
			i18next.changeLanguage(settings.language);
			onSettings(settings);
			SettingsStore.onDidAnyChange(onSettings);
		});
		return () => {
			cancelled = true;
			SettingsStore.offDidAnyChange(onSettings);
			ipcRenderer.off(IpcRendererMessages.MOD_CHANGED, onModChanged);
		};
	}, []);

	useEffect(() => {
		if (!server) return;
		const s: Socket<ServerEvents, ClientEvents> = io(server, { transports: ['websocket'] });
		setSocket(s);
		setPublicLobbies({});
		setCode('');
		setUnavailable(false);
		const clearLobbies = () => {
			setPublicLobbies({});
			setUnavailable(true);
		};
		s.on('connect_error', clearLobbies);
		s.on('disconnect', clearLobbies);

		s.on('update_lobby', (lobby: PublicLobby) => {
			setPublicLobbies((old) => ({ ...old, [lobby.id]: lobby }));
		});

		s.on('new_lobbies', (lobbies: PublicLobby[]) => {
			setPublicLobbies((old) => {
				const lobbyMap: PublicLobbyMap = { ...old };
				for (const index in lobbies) {
					lobbyMap[lobbies[index].id] = lobbies[index];
				}
				return lobbyMap;
			});
		});
		s.on('remove_lobby', (lobbyId: number) => {
			setPublicLobbies((old) => {
				const lobbyMap = { ...old };
				delete lobbyMap[lobbyId];
				return lobbyMap;
			});
		});
		s.on('connect', () => {
			setUnavailable(false);
			s.emit('lobbybrowser', true);
		});

		const onJoinLobbyError = (event: unknown, code: string, server: string) => {
			console.log('ERROR: ', code);
			setCode(`${code}  ${servers[server] ? `on region ${servers[server]}` : `\n Custom Server: ${server}`}`);
		};
		ipcRenderer.on(IpcHandlerMessages.JOIN_LOBBY_ERROR, onJoinLobbyError);
		const secondPassed = setInterval(() => {
			forceRender({});
		}, 1000);
		return () => {
			if (s.connected) s.emit('lobbybrowser', false);
			s.removeAllListeners();
			s.close();
			ipcRenderer.off(IpcHandlerMessages.JOIN_LOBBY_ERROR, onJoinLobbyError);
			clearInterval(secondPassed);
		};
	}, [server]);

	return (
		<div style={{ height: '100%', width: '100%', paddingTop: '15px' }}>
			<div style={{ height: '500px', padding: '20px' }}>
				<b>{t('lobbybrowser.header')}</b>
				{unavailable && <div role="alert">{t('lobbybrowser.unavailable')}</div>}
				<Dialog
					open={code !== ''}
					// TransitionComponent={Transition}
					keepMounted
					aria-labelledby="alert-dialog-slide-title"
					aria-describedby="alert-dialog-slide-description"
				>
					<DialogTitle id="alert-dialog-slide-title">Lobby information</DialogTitle>
					<DialogContent>
						<DialogContentText id="alert-dialog-slide-description" component="div">
							{code.split('\n').map((i, key) => {
								return <div key={key}>{i}</div>;
							})}
						</DialogContentText>
					</DialogContent>
					<DialogActions>
						<Button onClick={() => setCode('')} color="primary">
							{t('buttons.close')}
						</Button>
					</DialogActions>
				</Dialog>
				<Paper>
					<TableContainer component={Paper} sx={classes.container}>
						<Table sx={classes.table} aria-label="customized table" stickyHeader>
							<TableHead>
								<TableRow>
									<StyledTableCell>{t('lobbybrowser.list.title')}</StyledTableCell>
									<StyledTableCell align="left">{t('lobbybrowser.list.host')}</StyledTableCell>
									<StyledTableCell align="left">{t('lobbybrowser.list.players')}</StyledTableCell>
									<StyledTableCell align="left">{t('lobbybrowser.list.mods')}</StyledTableCell>
									<StyledTableCell align="left">{t('lobbybrowser.list.language')}</StyledTableCell>
									<StyledTableCell align="left">Status</StyledTableCell>
									{/* {t('lobbybrowser.list.staut')} */}
									<StyledTableCell align="left"></StyledTableCell>
								</TableRow>
							</TableHead>
							<TableBody>
								{Object.values(publiclobbies)
									.sort(sortLobbies)
									.map((row: PublicLobby) => (
										<StyledTableRow key={row.id}>
											<StyledTableCell component="th" scope="row">
												{row.title}
											</StyledTableCell>
											<StyledTableCell align="left">{row.host}</StyledTableCell>
											<StyledTableCell align="left">
												{row.current_players}/{row.max_players}
											</StyledTableCell>
											<StyledTableCell align="left">{getModName(row.mods)}</StyledTableCell>
											<StyledTableCell align="left">
												{(languages as Record<string, { name: string }>)[row.language]?.name ?? 'English'}
											</StyledTableCell>
											<StyledTableCell align="left">
												{row.gameState === GameState.LOBBY ? 'Lobby' : 'In game'}{' '}
												{row.stateTime && new Date(Date.now() - row.stateTime).toISOString().substr(14, 5)}
											</StyledTableCell>
											<StyledTableCell align="right">
												<Tooltip
													title={
														row.gameState !== GameState.LOBBY
															? t('lobbybrowser.code_tooltips.in_progress')
															: row.max_players === row.current_players
																? t('lobbybrowser.code_tooltips.full_lobby')
																: !compatibleMods(mod, row.mods)
																	? `${t('lobbybrowser.code_tooltips.incompatible')} '${getModName(mod)}' ${t('lobbybrowser.code_tooltips.and')} '${getModName(row.mods)}'`
																	: ''
													}
												>
													<span>
														<Button
															disabled={
																row.gameState !== GameState.LOBBY ||
																row.max_players === row.current_players ||
																!compatibleMods(mod, row.mods)
															}
															variant="contained"
															color="secondary"
															onClick={() => {
																socket?.emit('join_lobby', row.id, (state: number, codeOrError: string) => {
																	if (!socket.connected) return;
																	if (state === 0) {
																		setCode(`${t('lobbybrowser.code')}: ${codeOrError}`);
																		// ipcRenderer.send(IpcHandlerMessages.JOIN_LOBBY, codeOrError, server);
																	} else {
																		setCode(`Error: ${codeOrError}`);
																	}
																});
															}}
														>
															Show code
														</Button>
													</span>
												</Tooltip>
												{/* <Button variant="contained" color="secondary" style={{ marginLeft: '5px' }}>
												report
											</Button> */}
											</StyledTableCell>
										</StyledTableRow>
									))}
							</TableBody>
						</Table>
					</TableContainer>
				</Paper>
			</div>
		</div>
	);
}
