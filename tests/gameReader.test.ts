import { beforeEach, expect, it, vi } from 'vitest';
import Struct from 'structron';
import GameReader from '../src/main/GameReader';
import { GameState, type Player } from '../src/common/AmongUsState';
import { CameraLocation, MapType, submergedTabs } from '../src/common/AmongusMap';
import { RainbowColorId } from '../src/common/playerColors';
import { compatibleMods } from '../src/common/Mods';
import type { IOffsets } from '../src/main/offsetStore';
import { activeOptionsPath, detectVersion, broadcastVersion, selectProfile } from '../src/main/gameVersion';

const native = vi.hoisted(() => ({
	getProcesses: vi.fn(() => []),
	openProcess: vi.fn(),
	closeProcess: vi.fn(),
	findModule: vi.fn(),
	findPattern: vi.fn(),
	readMemory: vi.fn(),
	readBuffer: vi.fn(() => record),
}));

const files = vi.hoisted(() => ({ existsSync: vi.fn(), readdirSync: vi.fn() }));
vi.mock('fs', () => ({ default: files }));
vi.mock('memoryjs', () => ({ default: native }));
const profiles = vi.hoisted(() => ({ fetchOffsetLookup: vi.fn(), fetchOffsets: vi.fn() }));
vi.mock('../src/main/offsetStore', () => profiles);
vi.mock('../src/main/avatarGenerator', () => ({ GenerateAvatars: async () => {}, numberToColorHex: String }));
vi.mock('../src/main/appVersion', () => ({ appVersion: 'test' }));

const base = 1000;
const client = 2000;
const list = 3000;
const slots = 4000;
const ship = 5000;
const systems = 6000;
const entries = 7000;
const comms = 8000;
const consoles = 9000;
const handle = 42;
const record = Buffer.from([100, 0, 0, 0, 0, 0, 1, 0]);

const offsets = {
	meetingHud: [1],
	innerNetClient: { base: [2], gameState: 1, gameId: 2 },
	allPlayersPtr: [3],
	allPlayers: [1],
	playerCount: [2],
	playerAddrPtr: 16,
	gameoptionsData: [4],
	gameOptions_MapId: [1],
	shipStatus: [5],
	shipStatus_systems: [1],
	shipStatus_map: [2],
	shipstatus_allDoors: [3],
	miniGame: [6],
	HudOverrideSystemType_isActive: [1],
	hqHudSystemType_CompletedConsoles: [2, 1],
	player: { offsets: [0, 0], bufferLength: 8, localX: [1], localY: [2], currentOutfit: [3], isDummy: [4], inVent: [5] },
} as IOffsets;

let reader: GameReader;
let memory: Map<number, number>;
beforeEach(() => {
	vi.clearAllMocks();
	reader = new GameReader(vi.fn());
	reader.checkProcessDelay = 30;
	reader.colorsInitialized = true;
	reader.playercolors = [['red', 'black']];
	reader.offsets = offsets;
	reader.amongUs = { handle } as GameReader['amongUs'];
	reader.gameAssembly = { modBaseAddr: base } as GameReader['gameAssembly'];
	reader.PlayerStruct = new Struct()
		.addMember(Struct.TYPES.UINT, 'objectPtr')
		.addMember(Struct.TYPES.BYTE, 'name')
		.addMember(Struct.TYPES.BYTE, 'disconnected')
		.addMember(Struct.TYPES.BYTE, 'clientId')
		.addMember(Struct.TYPES.BYTE, 'color');
	memory = new Map([
		[base + 2, client],
		[client + 1, 2],
		[client + 2, -1234567],
		[base + 3, list],
		[list + 1, slots],
		[list + 2, 1],
		[slots + 16, 100],
		[base + 5, ship],
		[ship + 1, systems],
		[ship + 2, MapType.FUNGLE],
		[systems + 12, entries],
		[systems + 16, 1],
		[entries + 16, 14],
		[entries + 24, 14],
		[entries + 28, comms],
		[comms + 2, consoles],
		[consoles + 1, 1],
	]);
	native.readMemory.mockImplementation((_: number, address: number) => memory.get(address) ?? 0);
});

it.each([
	{ magic: 0x10b, x64: false, version: 1000, file: 'known', reported: 1000 },
	{ magic: 0x20b, x64: true, version: 1000, file: 'known', reported: 1000 },
	{ magic: 0x20b, x64: true, version: 1, file: 'default', reported: -1 },
])(
	'selects the $file profile for header $magic and version $version',
	async ({ magic, x64, version, file, reported }) => {
		const signature = { sig: '01', patternOffset: 1, addressOffset: 0 };
		const pattern = { broadcastVersion: signature };
		profiles.fetchOffsetLookup.mockResolvedValueOnce({
			patterns: { x86: pattern, x64: pattern },
			versions: { 1000: { file: 'known', offsetsVersion: 1 }, default: { file: 'default', offsetsVersion: 1 } },
		});
		profiles.fetchOffsets.mockResolvedValueOnce({
			...structuredClone(offsets),
			disableWriting: true,
			newGameOptions: true,
			palette: [0],
			player: { struct: [{ name: 'id', type: 'BYTE' }] },
			signatures: {
				innerNetClient: signature,
				meetingHud: signature,
				gameData: signature,
				shipStatus: signature,
				miniGame: signature,
				palette: signature,
				gameOptionsManager: signature,
			},
		});
		memory.set(base + 0x3c, 128);
		memory.set(base + 128 + 0x18, magic);
		memory.set(base + 200, version);
		memory.set(base + 300, x64 ? 100 : base + 400);
		native.findPattern.mockReturnValueOnce(200).mockReturnValue(300);
		await reader.initializeoffsets();
		expect(profiles.fetchOffsets).toHaveBeenCalledWith(x64, file, 1);
		expect(reader.broadcastVersion).toBe(reported);
		expect(reader.offsets.gameoptionsData[0]).toBe(400);
		expect(reader.initializedWrite).toBe(false);
		expect(native.findPattern).toHaveBeenCalledTimes(reported === -1 ? 9 : 8);
	}
);

const signature = { broadcastVersion: { sig: '01', patternOffset: 3, addressOffset: 0 } };
const fallback = { version: 'unknown', file: 'default', offsetsVersion: 1 };
const lookup = {
	patterns: { x86: signature, x64: signature },
	versions: { 50663350: { ...fallback, file: 'known' }, default: fallback },
};

it.each([99, 46, null])('reads the base protocol and the live revision after a legacy match of %s', (candidate) => {
	reader.is_64bit = true;
	reader.gameAssembly.modBaseSize = 4096;
	native.findPattern.mockReturnValueOnce(candidate === null ? -2 : 200).mockReturnValueOnce(500);
	memory.set(base + 200, candidate);
	memory.set(base + 523, 50665250);
	memory.set(base + 503, -107);
	memory.set(base + 400, 0x20000001);
	const version = detectVersion(reader, lookup);
	expect(broadcastVersion(reader, version)).toBe(50665250);
	expect(selectProfile(lookup, version.base, true)).toMatchObject({ file: 'V18.0.0/offsets.json', offsetsVersion: 23 });
	memory.set(base + 400, 16000);
	memory.set(16000 + 184, 17000);
	memory.set(17000 + 128, 7);
	expect(broadcastVersion(reader, version)).toBe(50665250);
	memory.set(17000 + 124, 1);
	expect(broadcastVersion(reader, version)).toBe(50665257);
	expect(version.base).toBe(50665250);
});

it('selects active game options only for known normal-mode paths', () => {
	const path = [400, 184, 0, 48];
	expect(activeOptionsPath(50665250, true, path)).toEqual([400, 184, 0, 40]);
	expect(activeOptionsPath(50665250, false, path)).toBeUndefined();
	expect(activeOptionsPath(50663350, true, path)).toBeUndefined();
	expect(activeOptionsPath(50665250, true, [400, 184, 0, 56])).toBeUndefined();
	expect(path[3]).toBe(48);
});

it('uses the active mode for map and capacity, falling back while it is uninitialized', async () => {
	reader.offsets = { ...offsets, gameOptions_MaxPLayers: [2] };
	Object.assign(reader, { activeOptions: [5, 40] });
	memory.set(base + 4, 11000);
	memory.set(11001, MapType.THE_SKELD);
	memory.set(11002, 10);
	memory.set(ship + 40, 12000);
	memory.set(12001, MapType.FUNGLE);
	memory.set(12002, 15);
	await reader.loop();
	expect(reader.lastState).toMatchObject({ map: MapType.FUNGLE, maxPlayers: 15 });
	memory.delete(ship + 40);
	await reader.loop();
	expect(reader.lastState).toMatchObject({ map: MapType.THE_SKELD, maxPlayers: 10 });
});

it('keeps a published profile ahead of the local x64 mapping', () => {
	const published = { ...fallback, file: 'published' };
	const updated = { ...lookup, versions: { ...lookup.versions, 50665250: published } };
	expect(selectProfile(updated, 50665250, true)).toBe(published);
	expect(selectProfile(lookup, 50665250, false)).toBe(fallback);
	expect(selectProfile(lookup, 50665251, true)).toBe(fallback);
});

it.each([4076, 4095, -2])('ignores a missing or truncated revision signature at %i', (start) => {
	reader.is_64bit = true;
	reader.gameAssembly.modBaseSize = 4096;
	native.findPattern.mockReturnValueOnce(-2).mockReturnValueOnce(start);
	expect(detectVersion(reader, lookup)).toEqual({ base: -1 });
	expect(native.readMemory).not.toHaveBeenCalled();
});

it('rejects a revision slot beyond the module', () => {
	reader.is_64bit = true;
	reader.gameAssembly.modBaseSize = 4096;
	native.findPattern.mockReturnValueOnce(-2).mockReturnValueOnce(500);
	memory.set(base + 523, 50665250);
	memory.set(base + 503, 4096);
	expect(detectVersion(reader, lookup)).toEqual({ base: -1 });
});

it('ignores executables other than the game even when their names are similar', async () => {
	reader.amongUs = null;
	native.getProcesses.mockReturnValueOnce([{ szExeFile: 'Among Us Helper.exe', th32ProcessID: 45 }]);
	await reader.checkProcessOpen();
	expect(native.openProcess).not.toHaveBeenCalled();
	expect(profiles.fetchOffsetLookup).not.toHaveBeenCalled();
});

it.each([4, 8])('continues past an empty player slot with %i-byte pointers', async (size) => {
	reader.is_64bit = size === 8;
	memory.set(list + 2, 3);
	memory.set(slots + 16 + 2 * size, 300);
	vi.spyOn(reader, 'parsePlayer').mockImplementation((ptr) => ({ ptr }) as Player);
	await reader.loop();
	expect(reader.lastState.players.map(({ ptr }) => ptr)).toEqual([100, 300]);
});

it('tracks the local light source through changing radii and a missing source', async () => {
	reader.is_64bit = true;
	reader.offsets = { ...offsets, lightRadius: [200, 32] };
	memory.set(client, 1);
	const player = 11000;
	memory.set(100, player);
	const light = 12000;
	memory.set(player + 200, light);
	for (const radius of [5.32, 0.25, 1, 0, NaN, 2.5]) {
		memory.set(light + 32, radius);
		await reader.loop();
		expect(reader.lastState.players[0]).toMatchObject({ isLocal: true, objectPtr: player });
		expect(reader.lastState.lightRadius).toBe(radius > 0 ? radius : -1);
	}
	memory.delete(player + 200);
	await reader.loop();
	expect(reader.lastState.lightRadius).toBe(-1);
});

it('does not use the player object as a radius without an offset path', async () => {
	memory.set(client, 1);
	memory.set(100, 8);
	await reader.loop();
	expect(reader.lastState.players[0].isLocal).toBe(true);
	expect(reader.lastState.lightRadius).toBe(-1);
	expect(native.readMemory).not.toHaveBeenCalledWith(handle, 100, 'float');
});

it('reads only the player ID and disconnected bytes even when a profile includes padding', () => {
	reader.PlayerStruct = new Struct()
		.addMember(Struct.TYPES.UINT, 'objectPtr')
		.addMember(Struct.TYPES.UINT, 'id')
		.addMember(Struct.TYPES.UINT, 'disconnected')
		.addMember(Struct.TYPES.BYTE, 'clientId')
		.addMember(Struct.TYPES.BYTE, 'color');
	const padded = Buffer.from([100, 0, 0, 0, 7, 255, 255, 255, 0, 255, 255, 255, 1, 0]);
	expect(reader.parsePlayer(100, padded, 1)).toMatchObject({
		id: 7,
		isLocal: true,
		disconnected: false,
		bugged: false,
	});
	padded[8] = 1;
	expect(reader.parsePlayer(100, padded, 1)).toMatchObject({ id: 7, isLocal: false, disconnected: true });
});

it('preserves valid positions on both coordinate axes', () => {
	expect(reader.parsePlayer(100, record, 1)).toMatchObject({ x: 0, y: 0, bugged: false });
});

it.each([NaN, Infinity, -Infinity])('marks a non-finite coordinate as invalid (%s)', (x) => {
	memory.set(101, x);
	expect(reader.parsePlayer(100, record, 1)).toMatchObject({ bugged: true });
});

it.each([6, 105])('identifies Submerged map %i with a second role mod installed', async (id) => {
	reader.loadedMods = ['Submerged.dll', 'TheOtherRoles.dll'];
	memory.set(base + 4, 11000);
	memory.set(11001, id);
	memory.set(ship + 2, 6);
	await reader.loop();
	expect(reader.lastState.map).toBe(MapType.SUBMERGED);
});

it('reads a Submerged tab only at the console with a matching active recording indicator', async () => {
	reader.loadedMods = ['Submerged.dll'];
	const game = 14000;
	const profile = { ...offsets, objectCachePtr: [1] };
	reader.offsets = profile;
	memory.set(client, 1);
	memory.set(101, -3.0261);
	memory.set(102, -34.8552);
	memory.set(ship + 2, 6);
	memory.set(base + 4, 11000);
	memory.set(11001, 6);
	memory.set(base + 6, game);
	memory.set(game + 1, 200);
	memory.set(game + 2, 7);
	memory.set(game + 4, 1);
	const check = async (expected: CameraLocation) => {
		expect(await reader.loop()).toBeNull();
		expect(reader.lastState.currentCamera).toBe(expected);
	};
	await check(CameraLocation.NONE);
	reader.offsets = {
		...profile,
		submergedSurveillance: { tabCount: [2], selectedCam: [3], lowerRecordingActive: [4], upperRecordingActive: [5] },
	};
	for (const [tab, location] of submergedTabs.entries()) {
		memory.set(game + 3, tab);
		memory.set(game + 4, Number(tab < 3));
		memory.set(game + 5, Number(tab >= 3));
		await check(location);
	}
	memory.set(game + 5, 0);
	await check(CameraLocation.NONE);
	memory.set(game + 5, 1);
	memory.set(game + 4, 1);
	await check(CameraLocation.NONE);
	memory.set(game + 4, 0);
	memory.set(game + 3, 7);
	await check(CameraLocation.NONE);
	memory.set(game + 3, 6);
	memory.set(game + 2, 6);
	await check(CameraLocation.NONE);
	memory.set(game + 2, 7);
	memory.set(101, 0);
	await check(CameraLocation.NONE);
	memory.set(101, -3.0261);
	memory.delete(base + 6);
	await check(CameraLocation.NONE);
});

it('keeps an unrecognized ship separate from modded maps', async () => {
	memory.set(base + 4, 11000);
	memory.set(11001, 6);
	memory.set(ship + 2, 6);
	await reader.loop();
	expect(reader.lastState.map).toBe(MapType.UNKNOWN);
});

it('uses the ship when the options contain an invalid map', async () => {
	memory.set(base + 4, 11000);
	memory.set(11001, 255);
	await reader.loop();
	expect(reader.lastState.map).toBe(MapType.FUNGLE);
});

it('distinguishes free play from a local lobby and uses its selected map', async () => {
	reader.offsets = { ...offsets, innerNetClient: { ...offsets.innerNetClient, gameMode: 68, tutorialMapId: 336 } };
	memory.set(client + 1, 1);
	memory.set(client + 2, 32);
	memory.set(client + 336, MapType.FUNGLE);
	memory.set(base + 4, 11000);
	memory.set(11001, MapType.THE_SKELD);
	memory.set(ship + 2, 3);
	await reader.loop();
	expect(reader.lastState).toMatchObject({ gameState: GameState.LOBBY, map: MapType.THE_SKELD });
	memory.set(client + 68, 2);
	await reader.loop();
	expect(reader.lastState).toMatchObject({ gameState: GameState.TASKS, map: MapType.FUNGLE });
	memory.set(client + 336, 255);
	await reader.loop();
	expect(reader.lastState.map).toBe(MapType.FUNGLE);
	memory.set(client + 1, 0);
	await reader.loop();
	expect(reader.lastState.gameState).toBe(GameState.MENU);
});

it('tracks both consoles and clears sabotage during meetings', async () => {
	await reader.loop();
	expect(reader.lastState.comsSabotaged).toBe(true);
	memory.set(consoles + 1, 2);
	await reader.loop();
	expect(reader.lastState.comsSabotaged).toBe(false);
	memory.set(consoles + 1, 0);
	memory.set(base + 1, 12000);
	reader.offsets = { ...offsets, objectCachePtr: [1], meetingHudState: [2] };
	memory.set(12001, 12200);
	await reader.loop();
	expect(reader.lastState).toMatchObject({ gameState: GameState.DISCUSSION, comsSabotaged: false });
});

it('discards the previous lobby and closes its handle when the game exits', async () => {
	await reader.loop();
	await reader.checkProcessOpen();
	expect(native.closeProcess).toHaveBeenCalledWith(handle);
	expect(reader.lastState.players).toEqual([]);
	expect(reader.lastState.gameState).toBe(GameState.MENU);
});

it('releases the handle if module lookup fails during startup', async () => {
	reader.amongUs = null;
	native.getProcesses.mockReturnValueOnce([{ szExeFile: 'Among Us.exe', th32ProcessID: 5 }]);
	native.openProcess.mockReturnValueOnce({ handle, th32ProcessID: 5 });
	native.findModule.mockImplementationOnce(() => {
		throw new Error('module unavailable');
	});
	await expect(reader.checkProcessOpen()).rejects.toMatch(/module unavailable/);
	expect(native.closeProcess).toHaveBeenCalledWith(handle);
});

it.each([MapType.THE_SKELD, MapType.THE_SKELD_APRIL, MapType.POLUS, MapType.AIRSHIP])(
	'reads the comms flag independently of adjacent flags on map %i',
	async (map) => {
		memory.set(ship + 2, map);
		native.readMemory.mockImplementation((_: number, address: number, type: string) =>
			address === comms + 1 ? (type === 'byte' ? 1 : 257) : (memory.get(address) ?? 0)
		);
		await reader.loop();
		expect(reader.lastState.comsSabotaged).toBe(true);
	}
);

it('reads the dictionary key, not its stored hash', async () => {
	memory.set(entries + 16, 123);
	await reader.loop();
	expect(reader.lastState.comsSabotaged).toBe(true);
});

it('ignores a null dictionary instead of reading low addresses', () => {
	reader.readDictionary(0, 1, vi.fn());
	expect(native.readMemory).not.toHaveBeenCalled();
});

it('detects nested mods independently of letter case and directory order', () => {
	reader.is_linux = false;
	files.existsSync.mockReturnValueOnce(false).mockReturnValue(true);
	files.readdirSync.mockImplementation((_dir, options) => {
		const names = ['TownOfUs.dll', 'old.dll.disabled'];
		if (options?.recursive) names.push('townofusmira.DLL');
		return options?.withFileTypes ? names.map((name) => ({ name, isFile: () => true })) : names;
	});
	expect(reader.getInstalledMods('/game/GameAssembly.dll').id).toBe('NONE');
	expect(reader.getInstalledMods('/game/GameAssembly.dll').id).toBe('TOWN_OF_US_MIRA');
	expect(reader.loadedMods.sort()).toEqual(['TownOfUs.dll', 'townofusmira.DLL']);
});

it('recognizes all rainbow slots and forgets them when the palette changes', () => {
	reader.offsets = { ...offsets, palette: [7], palette_playercolor: [4], palette_shadowColor: [8] };
	memory.set(base + 7, 12000);
	memory.set(12004, 13000);
	memory.set(12008, 14000);
	memory.set(14002, 4);
	memory.set(13016, 4279308742);
	memory.set(13020, 0xff000000);
	memory.set(13024, 0xff111111);
	memory.set(13028, 0xff000000);
	const colors = () => {
		reader.colorsInitialized = false;
		reader.loadColors();
		return [1, 2, 3].map((id) => {
			const player = Buffer.from(record);
			player[7] = id;
			return reader.parsePlayer(100, player, 1)?.colorId;
		});
	};
	expect(colors()).toEqual([RainbowColorId, 2, RainbowColorId]);
	memory.set(13020, 0xff222222);
	expect(colors()).toEqual([1, 2, RainbowColorId]);
});

it('resolves case differences along the entire plugin path on Linux', () => {
	reader.is_linux = true;
	files.existsSync.mockReturnValue(false);
	files.readdirSync
		.mockReturnValueOnce(['WinHTTP.dll', 'bepinex'])
		.mockReturnValueOnce(['bepinex'])
		.mockReturnValueOnce(['Plugins'])
		.mockReturnValueOnce([{ name: 'TownOfUs.Mira.dll', isFile: () => true }]);
	expect(reader.getInstalledMods('/game/GameAssembly.dll').id).toBe('TOWN_OF_US_MIRA');
});

it('recognizes EHR without matching unrelated libraries', () => {
	files.existsSync.mockReturnValue(true);
	files.readdirSync.mockReturnValueOnce([{ name: 'OtherEHR.dll', isFile: () => true }]);
	expect(reader.getInstalledMods('/game/GameAssembly.dll').id).toBe('NONE');
	files.readdirSync.mockReturnValueOnce([{ name: 'EHR.dll', isFile: () => true }]);
	expect(reader.getInstalledMods('/game/GameAssembly.dll').id).toBe('EHR');
	expect(compatibleMods('NONE', 'EHR')).toBe(true);
	expect(compatibleMods('EHR', 'NONE')).toBe(true);
	expect(compatibleMods('TOWN_OF_US', 'EHR')).toBe(false);
	expect(compatibleMods('NONE', 'TOWN_OF_US_MIRA')).toBe(false);
});

it('does not parse incomplete player records', async () => {
	native.readBuffer.mockReturnValueOnce(Buffer.alloc(2));
	await reader.loop();
	expect(reader.lastState.players).toEqual([]);
});

it('recovers after a native read fails during a frame', async () => {
	native.readMemory.mockImplementationOnce(() => {
		throw new Error('module unloaded');
	});
	expect(await reader.loop()).toMatch(/module unloaded/);
	expect(native.closeProcess).toHaveBeenCalledWith(handle);
	expect(await reader.loop()).toBeNull();
});

it.each([-2, 0xffffffff, Number.MAX_SAFE_INTEGER + 1])('rejects invalid module offsets (%s)', (offset) => {
	reader.gameAssembly.modBaseSize = 4096;
	native.findPattern.mockReturnValueOnce(offset);
	expect(() => reader.findPattern('01')).toThrow();
	expect(native.readMemory).not.toHaveBeenCalled();
});
