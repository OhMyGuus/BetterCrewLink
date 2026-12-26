import type { IOffsets, IOffsetsLookup } from './offsetStore';

type Check = (value: unknown) => boolean;
type Member = IOffsets['player']['struct'][number];
const MAX_PATH_DEPTH = 32;
const MAX_RECORD_BYTES = 64 * 1024;
const MAX_SIGNATURE_LENGTH = 4096;
const MAX_OFFSET = 0xffffffff;

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function shape<T>(fields: { [K in keyof T]-?: Check }) {
	const checks: [string, Check][] = Object.entries(fields);
	return (value: unknown): value is T => record(value) && checks.every(([name, check]) => check(value[name]));
}

function optional(check: Check): Check {
	return (value) => value === undefined || check(value);
}

function integer(value: unknown, min: number, max: number): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

const flag: Check = (value) => typeof value === 'boolean';
// Profiles use -1 for unresolved or unavailable fields.
const offset: Check = (value) => integer(value, -1, MAX_OFFSET);
const path = (value: unknown): value is number[] =>
	Array.isArray(value) && value.length > 0 && value.length <= MAX_PATH_DEPTH && value.every(offset);
const resolvedPath: Check = (value) => path(value) && value.every((part) => part >= 0);

function signature(value: unknown): boolean {
	if (!record(value) || typeof value.sig !== 'string' || value.sig.length > MAX_SIGNATURE_LENGTH) return false;
	const bytes = value.sig.trim().split(/\s+/);
	return (
		bytes.some((byte) => /^[\da-f]{2}$/i.test(byte)) &&
		bytes.every((byte) => /^(?:[\da-f]{2}|\?{1,2})$/i.test(byte)) &&
		integer(value.patternOffset, 0, bytes.length) &&
		integer(value.addressOffset, -MAX_OFFSET, MAX_OFFSET)
	);
}

export function profileFile(value: unknown): value is string {
	return (
		typeof value === 'string' &&
		value.endsWith('.json') &&
		value.split('/').every((part) => /^[\w-][\w.-]*$/.test(part))
	);
}

export function profileRevision(value: unknown): value is number {
	return integer(value, 0, MAX_OFFSET);
}

const lookupEntry = shape<IOffsetsLookup['versions'][string]>({
	version: (value) => typeof value === 'string' && value.trim().length > 0,
	file: profileFile,
	offsetsVersion: profileRevision,
});

export function hasLookup(value: unknown): value is IOffsetsLookup {
	if (!record(value) || !record(value.patterns) || !record(value.versions)) return false;
	const { x64, x86 } = value.patterns;
	return (
		record(x64) &&
		signature(x64.broadcastVersion) &&
		record(x86) &&
		signature(x86.broadcastVersion) &&
		Object.hasOwn(value.versions, 'default') &&
		Object.entries(value.versions).every(
			([key, entry]) =>
				(key === 'default' || (/^\d+$/.test(key) && integer(Number(key), 0, MAX_OFFSET))) && lookupEntry(entry)
		)
	);
}

const memberSizes = {
	INT: 4,
	INT_BE: 4,
	UINT: 4,
	UINT_BE: 4,
	SHORT: 2,
	SHORT_BE: 2,
	USHORT: 2,
	USHORT_BE: 2,
	FLOAT: 4,
	CHAR: 1,
	BYTE: 1,
} satisfies Record<Exclude<Member['type'], 'SKIP'>, number>;

function validStruct(members: unknown, size: number, x64: boolean): boolean {
	if (!Array.isArray(members) || members.length > size) return false;
	const names = new Set<string>();
	let length = 0;
	for (const member of members) {
		if (!record(member) || typeof member.name !== 'string' || !/^[a-z][\w]*$/i.test(member.name)) return false;
		if (member.type === 'SKIP') {
			if (!integer(member.skip, 1, size)) return false;
			length += member.skip;
		} else {
			if (typeof member.type !== 'string' || !Object.hasOwn(memberSizes, member.type) || names.has(member.name))
				return false;
			names.add(member.name);
			length += memberSizes[member.type];
		}
		if (length > size) return false;
	}
	const layout = !x64 && names.has('name') ? ['name', 'color', 'impostor'] : ['outfitsPtr', 'rolePtr'];
	return (
		names.has('friendCode') === names.has('puid') &&
		['id', 'disconnected', 'dead', 'taskPtr', 'objectPtr', ...layout].every((field) => names.has(field))
	);
}

const client = shape<IOffsets['innerNetClient']>({
	base: path,
	tutorialMapId: optional(offset),
	networkAddress: offset,
	networkPort: offset,
	onlineScene: offset,
	mainMenuScene: offset,
	gameMode: offset,
	gameId: offset,
	hostId: offset,
	clientId: offset,
	gameState: offset,
});

const player = shape<IOffsets['player']>({
	isLocal: path,
	localX: path,
	localY: path,
	remoteX: path,
	remoteY: path,
	roleTeam: path,
	bufferLength: (size) => integer(size, 1, MAX_RECORD_BYTES),
	offsets: path,
	inVent: path,
	clientId: path,
	isDummy: path,
	nameText: optional(path),
	currentOutfit: path,
	outfit: shape<IOffsets['player']['outfit']>({
		colorId: path,
		playerName: path,
		hatId: path,
		skinId: path,
		visorId: path,
	}),
	struct: Array.isArray,
});

const profile = shape<IOffsets>({
	meetingHud: path,
	objectCachePtr: path,
	meetingHudState: path,
	allPlayersPtr: path,
	allPlayers: path,
	playerCount: path,
	playerAddrPtr: offset,
	shipStatus: path,
	lightRadius: path,
	shipStatus_systems: path,
	shipStatus_map: optional(path),
	shipstatus_allDoors: path,
	door_doorId: offset,
	door_isOpen: offset,
	mushroomDoor_isOpen: optional(offset),
	deconDoorUpperOpen: path,
	deconDoorLowerOpen: path,
	hqHudSystemType_CompletedConsoles: path,
	HudOverrideSystemType_isActive: path,
	miniGame: path,
	planetSurveillanceMinigame_currentCamera: path,
	planetSurveillanceMinigame_camarasCount: path,
	surveillanceMinigame_FilteredRoomsCount: path,
	submergedSurveillance: optional(
		shape<NonNullable<IOffsets['submergedSurveillance']>>({
			tabCount: resolvedPath,
			selectedCam: resolvedPath,
			lowerRecordingActive: resolvedPath,
			upperRecordingActive: resolvedPath,
		})
	),
	palette: path,
	palette_shadowColor: path,
	palette_playercolor: path,
	gameoptionsData: path,
	gameOptions_MapId: path,
	gameOptions_MaxPLayers: path,
	connectFunc: offset,
	fixedUpdateFunc: offset,
	showModStampFunc: offset,
	modLateUpdateFunc: offset,
	pingMessageString: offset,
	innerNetClient: client,
	player,
	signatures: record,
	oldMeetingHud: flag,
	disableWriting: flag,
	newGameOptions: flag,
});

export function hasOffsets(value: unknown, x64: boolean): value is IOffsets {
	if (!profile(value) || !validStruct(value.player.struct, value.player.bufferLength, x64)) return false;
	const inactive: Check = (item) =>
		item === undefined || (record(item) && !Object.keys(item).length) || signature(item);
	const writes = x64 || value.disableWriting ? inactive : signature;
	return shape<IOffsets['signatures']>({
		innerNetClient: signature,
		meetingHud: signature,
		gameData: signature,
		shipStatus: signature,
		miniGame: signature,
		palette: signature,
		playerControl: value.newGameOptions ? inactive : signature,
		gameOptionsManager: value.newGameOptions ? signature : inactive,
		connectFunc: writes,
		fixedUpdateFunc: writes,
		pingMessageString: writes,
		showModStamp: writes,
		modLateUpdate: writes,
	})(value.signatures);
}
