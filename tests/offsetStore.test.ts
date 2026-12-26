import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchOffsetLookup, fetchOffsets } from '../src/main/offsetStore';
import { hasLookup, hasOffsets } from '../src/main/offsetValidation';

const stores = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('electron-store', () => ({
	default: class {
		constructor(private options: { name: string }) {}
		get store() {
			return stores.get(this.options.name) ?? {};
		}
		set store(value) {
			stores.set(this.options.name, structuredClone(value));
		}
		get(key: string) {
			return this.store[key];
		}
	},
}));

const network = vi.fn();
const signature = { sig: '01', patternOffset: 1, addressOffset: 0 };
const pattern = { broadcastVersion: signature };
const profile = { version: 'v1', file: 'profile.json', offsetsVersion: 1 };
const lookup = { patterns: { x86: pattern, x64: pattern }, versions: { default: profile } };
const offsets = {
	oldMeetingHud: false,
	newGameOptions: false,
	disableWriting: true,
	objectCachePtr: [1],
	meetingHudState: [1],
	allPlayers: [1],
	playerCount: [1],
	playerAddrPtr: 16,
	lightRadius: [1],
	shipStatus_systems: [1],
	shipstatus_allDoors: [1],
	door_doorId: 1,
	door_isOpen: 1,
	deconDoorUpperOpen: [1],
	deconDoorLowerOpen: [1],
	hqHudSystemType_CompletedConsoles: [1],
	HudOverrideSystemType_isActive: [1],
	planetSurveillanceMinigame_currentCamera: [1],
	planetSurveillanceMinigame_camarasCount: [1],
	surveillanceMinigame_FilteredRoomsCount: [1],
	palette_shadowColor: [1],
	palette_playercolor: [1],
	gameOptions_MapId: [1],
	gameOptions_MaxPLayers: [1],
	connectFunc: 0,
	fixedUpdateFunc: 0,
	showModStampFunc: 0,
	modLateUpdateFunc: 0,
	pingMessageString: 0,
	signatures: {
		innerNetClient: signature,
		meetingHud: signature,
		gameData: signature,
		shipStatus: signature,
		miniGame: signature,
		palette: signature,
		playerControl: signature,
	},
	meetingHud: [1],
	allPlayersPtr: [1],
	shipStatus: [1],
	miniGame: [1],
	palette: [1],
	gameoptionsData: [1],
	innerNetClient: {
		base: [1],
		networkAddress: 1,
		networkPort: 1,
		onlineScene: 1,
		mainMenuScene: 1,
		gameMode: 1,
		gameId: 1,
		hostId: 1,
		clientId: 1,
		gameState: 1,
	},
	player: {
		isLocal: [1],
		localX: [1],
		localY: [1],
		remoteX: [1],
		remoteY: [1],
		roleTeam: [1],
		offsets: [1],
		inVent: [1],
		clientId: [1],
		isDummy: [1],
		currentOutfit: [1],
		outfit: { colorId: [1], playerName: [1], hatId: [1], skinId: [1], visorId: [1] },
		bufferLength: 32,
		struct: ['id', 'disconnected', 'dead', 'taskPtr', 'outfitsPtr', 'rolePtr', 'objectPtr'].map((name) => ({
			name,
			type: 'UINT',
		})),
	},
};

beforeEach(() => {
	stores.clear();
	vi.stubGlobal('fetch', network.mockReset());
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('accepts complete resolved Submerged camera paths and rejects partial profiles', () => {
	const paths = { tabCount: [1], selectedCam: [2], lowerRecordingActive: [3, 0], upperRecordingActive: [4, 0] };
	expect(hasOffsets({ ...offsets, submergedSurveillance: paths }, true)).toBe(true);
	for (const tabCount of [undefined, [], [-1], [1.5], [2 ** 32], Array(33).fill(0)]) {
		expect(hasOffsets({ ...offsets, submergedSurveillance: { ...paths, tabCount } }, true)).toBe(false);
	}
});

it('retains the last good lookup when one mirror serves an incomplete response', async () => {
	network.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json(lookup));
	expect(await fetchOffsetLookup()).toEqual(lookup);
	expect(stores.get('lookup')).toEqual(lookup);
});

it('can start offline with a complete cached lookup', async () => {
	vi.useFakeTimers();
	stores.set('lookup', lookup);
	network.mockRejectedValue(new Error('offline'));
	const pending = fetchOffsetLookup();
	await vi.runAllTimersAsync();
	expect(await pending).toEqual(lookup);
});

it('refetches incomplete cached data and separates architectures and revisions', async () => {
	stores.set('offsets', { filename: profile.file, is_64bit: true, offsetsVersion: 1 });
	network.mockImplementation(() => Promise.resolve(Response.json(offsets)));
	expect(await fetchOffsets(true, profile.file, 1)).toEqual(offsets);
	await fetchOffsets(true, profile.file, 1);
	await fetchOffsets(false, profile.file, 1);
	await fetchOffsets(false, profile.file, 2);
	expect(network).toHaveBeenCalledTimes(3);
	expect(network.mock.calls[0][0]).toContain('/x64/');
	expect(network.mock.calls[1][0]).toContain('/x86/');
});

it('does not replace the cache with an empty offset response', async () => {
	network.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json(offsets));
	expect(await fetchOffsets(true, profile.file, 1)).toEqual(offsets);
	expect(stores.get('offsets').profiles).toEqual([expect.objectContaining({ IOffsets: offsets })]);
});

it('migrates a single profile and supports offline A-B-A across files and architectures', async () => {
	stores.set('offsets', { filename: profile.file, is_64bit: true, offsetsVersion: 1, IOffsets: offsets });
	const first = await fetchOffsets(true, profile.file, 1);
	first.innerNetClient.base[0] = 900;
	expect(network).not.toHaveBeenCalled();
	expect(stores.get('offsets').profiles).toHaveLength(1);
	network
		.mockResolvedValueOnce(Response.json({ ...offsets, playerAddrPtr: 20 }))
		.mockResolvedValueOnce(Response.json({ ...offsets, playerAddrPtr: 24 }));
	const second = await fetchOffsets(true, 'other/offsets.json', 1);
	second.player.struct[0].name = 'changed';
	await fetchOffsets(false, profile.file, 1);
	network.mockRejectedValue(new Error('offline'));
	expect(await fetchOffsets(true, profile.file, 1)).toEqual(offsets);
	expect(await fetchOffsets(true, 'other/offsets.json', 1)).toEqual({ ...offsets, playerAddrPtr: 20 });
	expect((await fetchOffsets(false, profile.file, 1)).playerAddrPtr).toBe(24);
	expect(network).toHaveBeenCalledTimes(2);
});

it('keeps the previous revision when a replacement is invalid', async () => {
	vi.useFakeTimers();
	network.mockResolvedValueOnce(Response.json(offsets));
	await fetchOffsets(true, profile.file, 1);
	network.mockImplementation(() =>
		Promise.resolve(Response.json({ ...offsets, player: { ...offsets.player, bufferLength: 1 } }))
	);
	const failure = expect(fetchOffsets(true, profile.file, 2)).rejects.toBeDefined();
	await vi.runAllTimersAsync();
	await failure;
	expect(await fetchOffsets(true, profile.file, 1)).toEqual(offsets);
});

it('preserves both cache keys when parallel requests finish out of order', async () => {
	let finish: (value: Response) => void;
	const slow = new Promise<Response>((resolve) => {
		finish = resolve;
	});
	network.mockReturnValueOnce(slow).mockResolvedValueOnce(Response.json(offsets));
	const older = fetchOffsets(true, profile.file, 1);
	await fetchOffsets(false, profile.file, 1);
	network.mockResolvedValueOnce(Response.json({ ...offsets, playerAddrPtr: 32 }));
	await fetchOffsets(true, profile.file, 2);
	finish(Response.json(offsets));
	expect((await older).playerAddrPtr).toBe(32);
	expect((await fetchOffsets(false, profile.file, 1)).playerAddrPtr).toBe(16);
	expect(network).toHaveBeenCalledTimes(3);
});

it('ignores a corrupt sibling profile when loading a valid cached file', async () => {
	const entry = { filename: profile.file, is_64bit: true, offsetsVersion: 1, IOffsets: offsets };
	stores.set('offsets', { profiles: [null, { ...entry, IOffsets: {} }, entry] });
	expect(await fetchOffsets(true, profile.file, 1)).toEqual(offsets);
	expect(network).not.toHaveBeenCalled();
});

it('rejects invalid lookup entries and out-of-scope paths before downloading', async () => {
	for (const file of ['../other.json', '/profile.json', 'profile.json?x', 'a%2fb.json', 'x\\profile.json']) {
		expect(hasLookup({ ...lookup, versions: { default: { ...profile, file } } })).toBe(false);
		await expect(fetchOffsets(true, file, 1)).rejects.toBeDefined();
	}
	expect(network).not.toHaveBeenCalled();
	expect(hasLookup({ ...lookup, versions: { default: profile, other: profile } })).toBe(false);
	expect(hasLookup({ ...lookup, versions: { default: { ...profile, offsetsVersion: 1.5 } } })).toBe(false);
});

it('validates nested fields and the entire player record before caching', () => {
	expect(hasOffsets(offsets, true)).toBe(true);
	for (const invalid of [
		{ ...offsets, shipStatus: [1, NaN] },
		{ ...offsets, lightRadius: [] },
		{ ...offsets, innerNetClient: { ...offsets.innerNetClient, gameId: 2.5 } },
		{ ...offsets, player: { ...offsets.player, outfit: {} } },
		{ ...offsets, player: { ...offsets.player, bufferLength: Infinity } },
		{ ...offsets, player: { ...offsets.player, struct: offsets.player.struct.slice(1) } },
		...['SKIP', 'UNKNOWN', 'UINT'].map((type) => ({
			...offsets,
			player: { ...offsets.player, struct: [...offsets.player.struct, { name: 'id', type }] },
		})),
		{ ...offsets, signatures: { ...offsets.signatures, gameData: { ...signature, sig: '? ?' } } },
		{ ...offsets, newGameOptions: true },
		{ ...offsets, disableWriting: 'false' },
	])
		expect(hasOffsets(invalid, true)).toBe(false);
	expect(hasOffsets({ ...offsets, disableWriting: false }, false)).toBe(false);
});
