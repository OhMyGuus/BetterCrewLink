import Store from 'electron-store';
import Errors from '../common/Errors';
import { hasLookup, hasOffsets, profileFile, profileRevision } from './offsetValidation';

export interface IOffsetsLookup {
	patterns: {
		x64: { broadcastVersion: ISignature };
		x86: { broadcastVersion: ISignature };
	};
	versions: {
		[innerNetClientId: string]: {
			version: string;
			file: string;
			offsetsVersion: number;
		};
	};
}

interface ISignature {
	sig: string;
	addressOffset: number;
	patternOffset: number;
}

export interface IOffsets {
	meetingHud: number[];
	objectCachePtr: number[];
	meetingHudState: number[];
	allPlayersPtr: number[];
	allPlayers: number[];
	playerCount: number[];
	playerAddrPtr: number;
	shipStatus: number[];
	lightRadius: number[];
	shipStatus_systems: number[];
	shipStatus_map?: number[];
	shipstatus_allDoors: number[];
	door_doorId: number;
	door_isOpen: number;
	mushroomDoor_isOpen?: number;
	deconDoorUpperOpen: number[];
	deconDoorLowerOpen: number[];
	hqHudSystemType_CompletedConsoles: number[];
	HudOverrideSystemType_isActive: number[];
	miniGame: number[];
	planetSurveillanceMinigame_currentCamera: number[];
	planetSurveillanceMinigame_camarasCount: number[];
	surveillanceMinigame_FilteredRoomsCount: number[];
	submergedSurveillance?: {
		tabCount: number[];
		selectedCam: number[];
		lowerRecordingActive: number[];
		upperRecordingActive: number[];
	};
	palette: number[];
	palette_shadowColor: number[];
	palette_playercolor: number[];
	gameoptionsData: number[];
	gameOptions_MapId: number[];
	gameOptions_MaxPLayers: number[];
	connectFunc: number;
	fixedUpdateFunc: number;
	showModStampFunc: number;
	modLateUpdateFunc: number;
	pingMessageString: number;
	innerNetClient: {
		base: number[];
		tutorialMapId?: number;
		networkAddress: number;
		networkPort: number;
		onlineScene: number;
		mainMenuScene: number;
		gameMode: number;
		gameId: number;
		hostId: number;
		clientId: number;
		gameState: number;
	};
	player: {
		isLocal: number[];
		localX: number[];
		localY: number[];
		remoteX: number[];
		remoteY: number[];
		roleTeam: number[];
		bufferLength: number;
		offsets: number[];
		inVent: number[];
		clientId: number[];
		isDummy: number[];
		nameText?: number[];
		currentOutfit: number[];
		outfit: {
			colorId: number[];
			playerName: number[];
			hatId: number[];
			skinId: number[];
			visorId: number[];
		};
		struct: {
			type:
				| 'INT'
				| 'INT_BE'
				| 'UINT'
				| 'UINT_BE'
				| 'SHORT'
				| 'SHORT_BE'
				| 'USHORT'
				| 'USHORT_BE'
				| 'FLOAT'
				| 'CHAR'
				| 'BYTE'
				| 'SKIP';
			skip?: number;
			name: string;
		}[];
	};
	signatures: {
		innerNetClient: ISignature;
		meetingHud: ISignature;
		gameData: ISignature;
		shipStatus: ISignature;
		miniGame: ISignature;
		palette: ISignature;
		playerControl: ISignature;
		connectFunc: ISignature;
		fixedUpdateFunc: ISignature;
		pingMessageString: ISignature;
		showModStamp: ISignature;
		modLateUpdate: ISignature;
		gameOptionsManager: ISignature;
	};
	oldMeetingHud: boolean;
	disableWriting: boolean;
	newGameOptions: boolean;
}

interface CachedProfile {
	filename: string;
	is_64bit: boolean;
	offsetsVersion: number;
	IOffsets: IOffsets;
}

const BASE_URL = 'https://raw.githubusercontent.com/OhMyGuus/BetterCrewlink-Offsets/main';
const BASE_URL_error = 'https://cdn.jsdelivr.net/gh/OhMyGuus/BetterCrewlink-Offsets@main';

const store = new Store<{ profiles: CachedProfile[] }>({ name: 'offsets' });
const lookupStore = new Store<IOffsetsLookup>({ name: 'lookup' });

const FETCH_TIMEOUT = 10000;
const FETCH_ROUNDS = 3;
const RETRY_DELAY = 1500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function cacheEntry(value: unknown): value is CachedProfile {
	if (!value || typeof value !== 'object') return false;
	const entry = value as Partial<CachedProfile>;
	return (
		typeof entry.is_64bit === 'boolean' &&
		profileFile(entry.filename) &&
		profileRevision(entry.offsetsVersion) &&
		hasOffsets(entry.IOffsets, entry.is_64bit)
	);
}

function cachedProfiles(): CachedProfile[] {
	const data = store.store;
	if (Array.isArray(data.profiles)) return data.profiles.filter(cacheEntry);
	if (!cacheEntry(data)) return [];
	const profiles = [data];
	store.store = { profiles };
	return profiles;
}

async function fetchJsonFromMirrors<T>(
	path: string,
	failure: string,
	valid: (value: unknown) => value is T
): Promise<T> {
	let lastError: unknown;
	for (let round = 0; round < FETCH_ROUNDS; round++) {
		for (const base of [BASE_URL, BASE_URL_error]) {
			try {
				const response = await fetch(`${base}/${path}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT) });
				if (!response.ok) {
					throw new Error(`${base}/${path} responded with HTTP ${response.status}`);
				}
				const data: unknown = await response.json();
				if (!valid(data)) throw new Error(`Incomplete response for ${path}`);
				return data;
			} catch (error) {
				lastError = error;
				console.warn('Offset fetch failed:', error instanceof Error ? error.message : String(error));
			}
		}
		if (round < FETCH_ROUNDS - 1) {
			await sleep(RETRY_DELAY * (round + 1));
		}
	}
	console.warn(`Giving up on ${path}:`, lastError);
	throw failure;
}

export async function fetchOffsetLookup(): Promise<IOffsetsLookup> {
	try {
		const lookups = await fetchJsonFromMirrors('lookup.json', Errors.LOOKUP_FETCH_ERROR, hasLookup);
		lookupStore.store = lookups;
		return lookups;
	} catch {
		const cached = lookupStore.store;
		if (!hasLookup(cached)) throw Errors.LOOKUP_FETCH_ERROR;
		return cached;
	}
}

export async function fetchOffsets(is_64bit: boolean, filename: string, offsetsVersion: number): Promise<IOffsets> {
	if (!profileFile(filename) || !profileRevision(offsetsVersion)) throw Errors.OFFSETS_FETCH_ERROR;
	const matches = (entry: CachedProfile) => entry.is_64bit === is_64bit && entry.filename === filename;
	const cached = cachedProfiles().find(matches);
	if (cached && cached.offsetsVersion >= offsetsVersion) return structuredClone(cached.IOffsets);

	const offsets = await fetchJsonFromMirrors<IOffsets>(
		`offsets/${is_64bit ? 'x64' : 'x86'}/${filename}`,
		Errors.OFFSETS_FETCH_ERROR,
		(value): value is IOffsets => hasOffsets(value, is_64bit)
	);
	// A second request may have populated the cache while the download was pending.
	const profiles = cachedProfiles();
	const existing = profiles.find(matches);
	if (existing && existing.offsetsVersion >= offsetsVersion) return structuredClone(existing.IOffsets);
	store.store = {
		profiles: [
			...profiles.filter((entry) => !matches(entry)),
			{ filename, is_64bit, offsetsVersion, IOffsets: offsets },
		],
	};
	return structuredClone(offsets);
}
