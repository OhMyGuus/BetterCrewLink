import Store from 'electron-store';
import { ipcMain, BrowserWindow } from 'electron';
import { meetingLayouts } from '../common/meetingLayout';
import { GamePlatform } from '../common/GamePlatform';
import { IpcHandlerMessages, IpcRendererMessages } from '../common/ipc-messages';
import { changeServer, readServerBook, type ServerBook, type ServerChange, serverOrigin } from '../common/serverBook';
import { ILobbySettings, ISettings, playerConfigs, SocketConfig, StoredPlayerConfig } from '../common/ISettings';
import { pushToTalkOptions } from '../common/pushToTalkOptions';
import { defaultVoiceRules, voiceRuleOptions } from '../common/voiceRules';

export { pushToTalkOptions };

const PLAYER_CONFIG_PREFIX = 'playerConfigs.';
const PLAYER_CONFIG_LIMIT = 200;
const voiceRuleProperties = Object.fromEntries(
	Object.entries(voiceRuleOptions).map(([key, options]) => [
		key,
		{ type: 'string', enum: options, default: defaultVoiceRules[key] },
	])
);

export const settingsStore = new Store<ISettings>({
	migrations: {
		'2.0.6': (store) => {
			if (
				store.get('serverURL') === 'http://bettercrewl.ink' ||
				store.get('serverURL') === 'https://bettercrewlink.app' ||
				store.get('serverURL') === 'http://bettercrewlink.app' ||
				store.get('serverURL') === 'https://bettercrewlink.app/' ||
				store.get('serverURL') === 'http://bettercrewlink.app/' ||
				store.get('serverURL') === 'https://bettercrewl.ink:6523' ||
				store.get('serverURL') === 'http://bettercrewl.ink:6523' ||
				store.get('serverURL') === 'https://crewlink.guus.info' ||
				store.get('serverURL') === 'http://crewlink.guus.info' ||
				store.get('serverURL') === 'https://crewlink.guus.ninja' ||
				store.get('serverURL') === 'http://crewlink.guus.ninja' ||
				store.get('serverURL') === 'https://github.com/OhMyGuus/BetterCrewLink' ||
				store.get('serverURL') === 'https://mirror.bettercrewl.ink' ||
				store.get('serverURL') === 'https://mirror.bettercrewl.ink/' ||
				store.get('serverURL') === 'https://www.curseforge.com/among-us/all-mods/bettercrewlink-proximity-chat' ||
				store.get('serverURL') === 'https://matadorprobr.itch.io/bettercrewlink' ||
				store.get('serverURL') === 'https://gamebanana.com/tools/7079' ||
				store.get('serverURL') === 'https://web.bettercrewl.ink' ||
				store.get('serverURL') === 'https://obs.bettercrewlink.app' ||
				store.get('serverURL') === 'https://discord.gg/qDqTzvj4SH'
			) {
				store.set('serverURL', 'https://bettercrewl.ink');
			}
		},
		'2.0.7': (store) => {
			if (
				store.get('serverURL') === 'http://bettercrewl.ink' ||
				store.get('serverURL') === 'https://bettercrewlink.app' ||
				store.get('serverURL') === 'http://bettercrewlink.app' ||
				store.get('serverURL') === 'https://bettercrewlink.app/' ||
				store.get('serverURL') === 'http://bettercrewlink.app/' ||
				store.get('serverURL') === 'https://bettercrewl.ink:6523' ||
				store.get('serverURL') === 'http://bettercrewl.ink:6523' ||
				store.get('serverURL') === 'https://crewlink.guus.info' ||
				store.get('serverURL') === 'http://crewlink.guus.info' ||
				store.get('serverURL') === 'https://crewlink.guus.ninja' ||
				store.get('serverURL') === 'http://crewlink.guus.ninja' ||
				store.get('serverURL') === 'https://github.com/OhMyGuus/BetterCrewLink' ||
				store.get('serverURL') === 'https://mirror.bettercrewl.ink' ||
				store.get('serverURL') === 'https://mirror.bettercrewl.ink/' ||
				store.get('serverURL') === 'https://www.curseforge.com/among-us/all-mods/bettercrewlink-proximity-chat' ||
				store.get('serverURL') === 'https://matadorprobr.itch.io/bettercrewlink' ||
				store.get('serverURL') === 'https://gamebanana.com/tools/7079' ||
				store.get('serverURL') === 'https://web.bettercrewl.ink' ||
				store.get('serverURL') === 'https://obs.bettercrewlink.app' ||
				store.get('serverURL') === 'https://discord.gg/qDqTzvj4SH'
			) {
				store.set('serverURL', 'https://bettercrewl.ink');
			}
		},
		'2.1.4': (store) => {
			store.set('playerConfigMap', {});
		},
		'2.2.0': (store) => {
			store.set('mobileHost', true);
		},
		'2.2.5': (store) => {
			const pushToTalkValue = store.get('pushToTalk');
			if (typeof pushToTalkValue === 'boolean') {
				store.set('pushToTalkMode', pushToTalkValue ? pushToTalkOptions.PUSH_TO_TALK : pushToTalkOptions.VOICE);
			}
			// @ts-ignore
			store.delete('pushToTalk');
		},
		'2.3.6': (store) => {
			const serverURL = store.get('serverURL') as string | undefined;
			if (serverURL && serverURL.includes('//crewl.ink')) store.set('serverURL', 'https://bettercrewl.ink');
		},
		'2.4.0': (store) => {
			const currentSensitivity = store.get('micSensitivity') as number;
			if (currentSensitivity >= 0.3) {
				store.set('micSensitivity', 0.15);
				store.set('micSensitivityEnabled', false);
			}
		},
		'3.0.6': (store) => {
			// @ts-ignore
			if (store.has('ghostVolume')) {
				store.set('crewVolumeAsGhost', store.get('ghostVolume', 100));
				// @ts-ignore
				store.delete('ghostVolume');
			}
		},
		'3.1.5': (store) => {
			store.set('playerConfigMap', {});
		},
		'3.2.3': (store) => {
			if (Object.keys(store.get('playerConfigs', {})).length > 0) return;
			// @ts-ignore
			const legacy = (store.get('playerConfigMap', {}) ?? {}) as Record<string, SocketConfig>;
			const carried = Object.entries(legacy)
				.slice(0, PLAYER_CONFIG_LIMIT)
				.map(([id, config], index) => [id, { volume: config.volume, isMuted: config.isMuted, index }]);
			store.set('playerConfigs', Object.fromEntries(carried) as playerConfigs);
			// @ts-ignore
			store.delete('playerConfigMap');
		},
	},
	schema: {
		alwaysOnTop: {
			type: 'boolean',
			default: false,
		},
		language: {
			type: 'string',
			default: 'unkown',
		},
		microphone: {
			type: 'string',
			default: 'Default',
		},
		speaker: {
			type: 'string',
			default: 'Default',
		},
		pushToTalkMode: {
			type: 'number',
			default: pushToTalkOptions.VOICE,
		},
		serverURL: {
			type: 'string',
			default: 'https://bettercrewl.ink',
			format: 'uri',
		},
		voiceServers: { type: 'array', default: [] },
		focusShortcut: { type: 'string', default: 'Disabled' },
		ghostChatShortcut: { type: 'string', default: 'Disabled' },
		livingChatShortcut: { type: 'string', default: 'Disabled' },
		pushToTalkShortcut: {
			type: 'string',
			default: 'V',
		},
		deafenShortcut: {
			type: 'string',
			default: 'RControl',
		},
		impostorRadioShortcut: {
			type: 'string',
			default: 'F',
		},
		muteShortcut: {
			type: 'string',
			default: 'RAlt',
		},
		hideCode: {
			type: 'boolean',
			default: false,
		},
		compactOverlay: {
			type: 'boolean',
			default: false,
		},
		overlayPosition: {
			type: 'string',
			default: 'right',
		},
		overlayPoint: {
			type: 'object',
			properties: { x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 } },
			required: ['x', 'y'],
			default: { x: 1, y: 0.5 },
		},
		meetingLayout: { type: 'string', enum: [...meetingLayouts], default: 'auto' },
		meetingOverlay: {
			type: 'boolean',
			default: true,
		},
		enableOverlay: {
			type: 'boolean',
			default: true,
		},
		crewVolumeAsGhost: {
			type: 'number',
			default: 100,
		},
		ghostVolumeAsImpostor: {
			type: 'number',
			default: 10,
		},
		masterVolume: {
			type: 'number',
			default: 100,
		},
		microphoneGain: {
			type: 'number',
			default: 100,
		},
		microphoneGainEnabled: {
			type: 'boolean',
			default: false,
		},
		micSensitivity: {
			type: 'number',
			default: 0.15,
		},
		micSensitivityEnabled: {
			type: 'boolean',
			default: false,
		},
		natFix: {
			type: 'boolean',
			default: false,
		},
		mobileHost: {
			type: 'boolean',
			default: true,
		},
		hardware_acceleration: {
			type: 'boolean',
			default: true,
		},
		enableSpatialAudio: {
			type: 'boolean',
			default: true,
		},
		obsSecret: {
			type: 'string',
			default: undefined,
		},

		obsOverlay: {
			type: 'boolean',
			default: false,
		},
		echoCancellation: {
			type: 'boolean',
			default: true,
		},
		muteCueSounds: {
			type: 'boolean',
			default: true,
		},
		noiseSuppression: {
			type: 'boolean',
			default: true,
		},
		autoGainControl: {
			type: 'boolean',
			default: false,
		},
		oldSampleDebug: {
			type: 'boolean',
			default: false,
		},
		playerConfigs: {
			type: 'object',
			default: {},
			additionalProperties: {
				type: 'object',
				properties: {
					volume: {
						type: 'number',
						default: 1,
					},
					isMuted: {
						type: 'boolean',
						default: false,
					},
					index: {
						type: 'number',
						default: 0,
					},
				},
			},
		},
		myLobbySettings: {
			type: 'object',
			properties: {
				...voiceRuleProperties,
				cameraFilter: { type: 'boolean', default: defaultVoiceRules.cameraFilter },
				maxDistance: {
					type: 'number',
					default: 5.32,
				},
				haunting: {
					type: 'boolean',
					default: false,
				},
				commsSabotage: {
					type: 'boolean',
					default: false,
				},
				hearImpostorsInVents: {
					type: 'boolean',
					default: false,
				},
				impostersHearImpostersInvent: {
					type: 'boolean',
					default: false,
				},
				impostorRadioEnabled: {
					type: 'boolean',
					default: false,
				},
				impostorRadioPrivate: {
					type: 'boolean',
					default: false,
				},
				deadOnly: {
					type: 'boolean',
					default: false,
				},
				meetingGhostOnly: {
					type: 'boolean',
					default: false,
				},
				ghostsCanTalkIngame: {
					type: 'boolean',
					default: false,
				},
				gracePeriod: {
					type: 'number',
					default: 0,
				},
				visionMultiplier: { type: 'number', default: 0 },
				voiceDisguise: { type: 'number', minimum: 0, maximum: 100, default: 0 },
				visionHearing: {
					type: 'boolean',
					default: false,
				},
				hearThroughCameras: {
					type: 'boolean',
					default: false,
				},
				muffleClosedDoors: { type: 'boolean', default: false },
				globalGhostVoice: { type: 'boolean', default: false },
				externalVoiceChat: { type: 'boolean', default: false },
				wallsBlockAudio: {
					type: 'boolean',
					default: false,
				},
				publicLobby_on: {
					type: 'boolean',
					default: false,
				},
				publicLobby_title: {
					type: 'string',
					default: '',
				},
				publicLobby_language: {
					type: 'string',
					default: 'en',
				},
				publicLobby_mods: {
					type: 'string',
					default: 'NONE',
				},
			},
			default: {
				...defaultVoiceRules,
				maxDistance: 5.32,
				haunting: false,
				commsSabotage: false,
				hearImpostorsInVents: false,
				hearThroughCameras: false,
				wallsBlockAudio: false,
				muffleClosedDoors: false,
				globalGhostVoice: false,
				externalVoiceChat: false,
				deadOnly: false,
				meetingGhostOnly: false,
				ghostsCanTalkIngame: false,
				gracePeriod: 0,
				voiceDisguise: 0,
				visionHearing: false,
				visionMultiplier: 0,
				publicLobby_on: false,
				publicLobby_title: '',
				publicLobby_language: 'en',
				publicLobby_mods: 'NONE',
			},
		},
		launchPlatform: {
			type: 'string',
			default: GamePlatform.STEAM,
		},
		customPlatforms: {
			type: 'object',
			default: {},
			additionalProperties: {
				type: 'object',
				properties: {
					default: {
						type: 'boolean',
						default: false,
					},
					key: {
						type: 'string',
						default: '',
					},
					launchType: {
						type: 'string',
						default: 'EXE',
					},
					runPath: {
						type: 'string',
						default: '',
					},
					execute: {
						type: 'array',
						default: [''],
						items: {
							type: 'string',
							default: '',
						},
					},
					translateKey: {
						type: 'string',
						default: '',
					},
				},
			},
		},
	},
});

const LEGACY_LOBBY_SETTINGS_KEY = 'localLobbySettings' as keyof ISettings;

function adoptLegacyLobbySettings(): void {
	const legacy = settingsStore.get(LEGACY_LOBBY_SETTINGS_KEY) as ILobbySettings | undefined;
	if (!legacy) return;
	settingsStore.set('myLobbySettings', legacy);
	settingsStore.delete(LEGACY_LOBBY_SETTINGS_KEY);
}

adoptLegacyLobbySettings();

const unsavedSettings = new Map<string, unknown>();

function storedPlayerConfigs(): [string, StoredPlayerConfig][] {
	return Object.entries(settingsStore.get('playerConfigs', {}) as playerConfigs);
}

function nextPlayerConfigIndex(): number {
	let highest = -1;
	for (const [, config] of storedPlayerConfigs()) if ((config?.index ?? -1) > highest) highest = config.index;
	return highest + 1;
}

function evictOldestPlayerConfigs(): void {
	const entries = storedPlayerConfigs();
	if (entries.length <= PLAYER_CONFIG_LIMIT) return;
	const kept = entries.sort(([, a], [, b]) => (b?.index ?? 0) - (a?.index ?? 0)).slice(0, PLAYER_CONFIG_LIMIT);
	settingsStore.set('playerConfigs', Object.fromEntries(kept) as playerConfigs);
}

function assignPath(target: Record<string, unknown>, path: string, value: unknown): void {
	const segments = path.split('.');
	let cursor = target;
	for (let index = 0; index < segments.length - 1; index++) {
		const segment = segments[index];
		const next = cursor[segment];
		cursor[segment] = typeof next === 'object' && next !== null ? { ...(next as Record<string, unknown>) } : {};
		cursor = cursor[segment] as Record<string, unknown>;
	}
	cursor[segments[segments.length - 1]] = value;
}

function currentSettings(): ISettings {
	if (unsavedSettings.size === 0) return settingsStore.store;
	const merged = { ...settingsStore.store } as unknown as Record<string, unknown>;
	for (const [key, value] of unsavedSettings) {
		assignPath(merged, key, value);
	}
	return merged as unknown as ISettings;
}

function broadcastSettings(): void {
	const settings = currentSettings();
	for (const win of BrowserWindow.getAllWindows()) {
		try {
			win.webContents.send('settings:changed', settings);
		} catch {
			/* empty */
		}
	}
}

function serverBook() {
	return readServerBook(settingsStore.get('serverURL'), settingsStore.get('voiceServers'));
}

function saveServerBook({ serverURL, voiceServers }: ServerBook) {
	settingsStore.set({ serverURL, voiceServers });
	broadcastSettings();
}

export const serverIceBinding = {
	active: () => serverBook().voiceServers[0].iceProfile,
	retain(names: Set<string>) {
		const book = serverBook();
		const stale = book.voiceServers.filter((entry) => entry.iceProfile && !names.has(entry.iceProfile));
		if (!stale.length) return;
		for (const entry of stale) entry.iceProfile = '';
		settingsStore.set('voiceServers', book.voiceServers);
		broadcastSettings();
	},
};

export function setVoiceServer(server: string): void {
	const origin = serverOrigin(server);
	if (!origin) return;
	saveServerBook(readServerBook(origin, serverBook().voiceServers));
}

export function initSettingsIpc(): void {
	const legacyKey = 'serverURLs' as keyof ISettings;
	const legacy = settingsStore.get(legacyKey);
	if (Array.isArray(legacy) && !settingsStore.get('voiceServers')?.length) {
		settingsStore.set('voiceServers', readServerBook(settingsStore.get('serverURL'), legacy).voiceServers);
		settingsStore.delete(legacyKey);
	}
	ipcMain.handle(IpcHandlerMessages.SERVER_CHANGE, (event, current: string, change: ServerChange) => {
		if (event.sender !== global.settingsWindow?.webContents) return false;
		const previous = serverBook();
		if (current !== previous.serverURL) return false;
		const next = changeServer(previous, change);
		if (!next) return false;
		saveServerBook(next);
		if (
			previous.serverURL === next.serverURL &&
			previous.voiceServers[0].iceProfile !== next.voiceServers[0].iceProfile
		) {
			global.mainWindow?.webContents.send(IpcRendererMessages.ICE_CHANGED);
		}
		return true;
	});
	ipcMain.handle('settings:get', () => currentSettings());
	ipcMain.on('settings:set', (_event, key: string, value: unknown, persist = true) => {
		if (/^(?:voiceServers|serverURL)(?:\.|$)/.test(key)) return;
		if (persist) {
			unsavedSettings.delete(key);
			if (key.startsWith(PLAYER_CONFIG_PREFIX)) {
				settingsStore.set(key as never, { ...(value as SocketConfig), index: nextPlayerConfigIndex() } as never);
				evictOldestPlayerConfigs();
			} else {
				settingsStore.set(key as never, value as never);
			}
		} else {
			unsavedSettings.set(key, value);
		}
		broadcastSettings();
	});
	ipcMain.on('settings:clear', () => {
		unsavedSettings.clear();
		settingsStore.clear();
		broadcastSettings();
	});
}

export default settingsStore;
