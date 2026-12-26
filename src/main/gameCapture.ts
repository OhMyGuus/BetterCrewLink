import type { DataType } from 'memoryjs';
import { GameState, type Player } from '../common/AmongUsState';
import { AmongUsMaps, CameraLocation, MapType, onUpperDeck, submergedTabs } from '../common/AmongusMap';
import type { ModsType } from '../common/Mods';
import type { IOffsets } from './offsetStore';
import { resolveMap } from './gameState';
import { gamePhase, LOCAL_GAME_ID, type CapturedFrame } from './gameTransition';
import { readShipSystems } from './shipSystems';

const FREE_PLAY = 2;
const MAX_PLAYERS = 40;
const DEFAULT_CAPACITY = 10;
const CAMERA_COUNT = 6;
const SKELD_CAMERA = { x: -12.9364, y: -2.7928, radius: 0.6, rooms: 4 };
const SUBMERGED_CONSOLE = { x: -3.0261, y: -34.8552, radius: 1 };

interface GameSource {
	is_64bit: boolean;
	loadedMods: string[];
	loadedMod: { id: ModsType };
	oldMeetingHud: boolean;
	readMemory<T>(type: DataType, address: number, offsets?: number[] | number, fallback?: T): T;
	readDictionary(address: number, maxLen: number, callback: (key: number, value: number) => void): void;
	readPlayerSlot(slot: number, clientId: number): Player | undefined;
	IntToGameCode(code: number): string;
}

interface CaptureContext {
	source: GameSource;
	offsets: IOffsets;
	base: number;
	activeOptions?: number[];
}

function session({ source, offsets, base }: CaptureContext) {
	const hud = source.readMemory<number>('pointer', base, offsets.meetingHud);
	const hudCache = hud && source.readMemory<number>('pointer', hud, offsets.objectCachePtr);
	const meeting = hudCache ? source.readMemory<number>('int', hud, offsets.meetingHudState, 4) : 4;
	const client = offsets.innerNetClient;
	const address = source.readMemory<number>('ptr', base, client.base);
	const status = source.readMemory<number>('int', address, client.gameState, 0);
	const freePlay =
		client.tutorialMapId !== undefined && source.readMemory<number>('int', address, client.gameMode) === FREE_PLAY;
	const gameState = gamePhase(status, meeting, freePlay);
	const lobbyCodeInt = gameState === GameState.MENU ? -1 : source.readMemory<number>('int32', address, client.gameId);
	const hostId = source.readMemory<number>('uint32', address, client.hostId);
	const clientId = source.readMemory<number>('uint32', address, client.clientId);
	return { address, freePlay, gameState, lobbyCodeInt, hostId, clientId };
}

function participants({ source, offsets }: CaptureContext, list: number, count: number, clientId: number) {
	const players: Player[] = [];
	const start = list + offsets.playerAddrPtr;
	const stride = source.is_64bit ? 8 : 4;
	let local: Player | undefined;
	for (let index = 0; index < Math.min(count, MAX_PLAYERS); index++) {
		const player = source.readPlayerSlot(start + index * stride, clientId);
		if (!player) continue;
		if (player.isLocal) local = player;
		players.push(player);
	}
	return { players, local };
}

function submergedCamera(source: GameSource, fields: IOffsets['submergedSurveillance'], game: number, local: Player) {
	if (!fields || local.bugged || local.disconnected) return CameraLocation.NONE;
	const { x, y, radius } = SUBMERGED_CONSOLE;
	if (!(Math.hypot(local.x - x, local.y - y) <= radius)) return CameraLocation.NONE;
	const count = source.readMemory<number>('int', game, fields.tabCount, -1);
	if (count !== submergedTabs.length) return CameraLocation.NONE;
	const tab = source.readMemory<number>('int', game, fields.selectedCam, -1);
	if (!Number.isInteger(tab) || tab < 0 || tab >= count) return CameraLocation.NONE;
	const selected = submergedTabs[tab];
	const upper = onUpperDeck(AmongUsMaps[MapType.SUBMERGED].cameras[selected]);
	const lowerActive = source.readMemory<number>('byte', game, fields.lowerRecordingActive, -1);
	const upperActive = source.readMemory<number>('byte', game, fields.upperRecordingActive, -1);
	return lowerActive === Number(!upper) && upperActive === Number(upper) ? selected : CameraLocation.NONE;
}

function camera({ source, offsets, base }: CaptureContext, map: MapType, local: Player | undefined): CameraLocation {
	if (!local) return CameraLocation.NONE;
	const game = source.readMemory<number>('ptr', base, offsets.miniGame);
	if (!source.readMemory<number>('ptr', game, offsets.objectCachePtr)) return CameraLocation.NONE;
	if (map === MapType.SUBMERGED) return submergedCamera(source, offsets.submergedSurveillance, game, local);
	if (map === MapType.POLUS || map === MapType.AIRSHIP) {
		const id = source.readMemory<number>('uint32', game, offsets.planetSurveillanceMinigame_currentCamera);
		const count = source.readMemory<number>('uint32', game, offsets.planetSurveillanceMinigame_camarasCount);
		if (Number.isInteger(id) && id >= 0 && id < CAMERA_COUNT && count === CAMERA_COUNT) return id;
	} else if (map === MapType.THE_SKELD) {
		const rooms = source.readMemory<number>('uint32', game, offsets.surveillanceMinigame_FilteredRoomsCount);
		const distance = Math.hypot(local.x - SKELD_CAMERA.x, local.y - SKELD_CAMERA.y);
		if (rooms === SKELD_CAMERA.rooms && distance < SKELD_CAMERA.radius) return CameraLocation.Skeld;
	}
	return CameraLocation.NONE;
}

function light({ source, offsets }: CaptureContext, local: Player | undefined): number {
	if (!local || !offsets.lightRadius?.length || !offsets.lightRadius.every(Number.isSafeInteger)) return -1;
	const radius = source.readMemory<number>('float', local.objectPtr, offsets.lightRadius, -1);
	return Number.isFinite(radius) && radius > 0 ? radius : -1;
}

function world(context: CaptureContext, game: ReturnType<typeof session>, local: Player | undefined) {
	const { source, offsets, base, activeOptions } = context;
	const options =
		(activeOptions && source.readMemory<number>('ptr', base, activeOptions)) ||
		source.readMemory<number>('ptr', base, offsets.gameoptionsData);
	const capacity = source.readMemory<number>('byte', options, offsets.gameOptions_MaxPLayers);
	const mapId = game.freePlay
		? source.readMemory<number>('byte', game.address, offsets.innerNetClient.tutorialMapId)
		: source.readMemory<number>('byte', options, offsets.gameOptions_MapId);
	let map = resolveMap(mapId, source.loadedMods);
	const tasks = game.gameState === GameState.TASKS;
	const ship = tasks || map === MapType.UNKNOWN ? source.readMemory<number>('ptr', base, offsets.shipStatus) : 0;
	if (map === MapType.UNKNOWN && ship && offsets.shipStatus_map) {
		const shipMap = source.readMemory<number>('byte', ship, offsets.shipStatus_map);
		map = game.freePlay && shipMap === 3 ? MapType.FUNGLE : resolveMap(shipMap, source.loadedMods);
	}
	return {
		map,
		maxPlayers: capacity > 0 ? capacity : DEFAULT_CAPACITY,
		lightRadius: light(context, local),
		currentCamera: tasks ? camera(context, map, local) : CameraLocation.NONE,
		...(tasks && ship ? readShipSystems(source, offsets, map, ship) : { comsSabotaged: false, closedDoors: [] }),
	};
}

export function captureGameFrame(context: CaptureContext): CapturedFrame {
	const { source, offsets, base } = context;
	const game = session(context);
	const { gameState, lobbyCodeInt, hostId, clientId } = game;
	const lobbyCode = gameState === GameState.MENU ? '' : source.IntToGameCode(lobbyCodeInt);
	const list = source.readMemory<number>('ptr', base, offsets.allPlayersPtr);
	const playerListId = source.readMemory<number>('ptr', list, offsets.allPlayers);
	const count = source.readMemory<number>('int', list, offsets.playerCount);
	const active = (lobbyCode || lobbyCodeInt === LOCAL_GAME_ID) && playerListId && count > 0;
	const { players, local } = active
		? participants(context, playerListId, count, clientId)
		: { players: [], local: undefined };
	const environment = active
		? world(context, game, local)
		: {
				map: MapType.UNKNOWN,
				maxPlayers: DEFAULT_CAPACITY,
				lightRadius: -1,
				currentCamera: CameraLocation.NONE,
				comsSabotaged: false,
				closedDoors: [],
			};
	return {
		playerListId,
		hasLocalPlayer: !!local,
		snapshot: {
			gameState,
			lobbyCodeInt,
			lobbyCode,
			hostId,
			clientId,
			players,
			...environment,
			mod: source.loadedMod.id,
			oldMeetingHud: source.oldMeetingHud,
		},
	};
}
