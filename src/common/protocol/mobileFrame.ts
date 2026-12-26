import { record } from './peerSignal';

export const protocolVersion = 1;
const maxPlayers = 40;

type Fields = Record<'number' | 'string' | 'boolean', readonly string[]>;
type Selected<F extends Fields> = Partial<
	Record<F['number'][number], number> & Record<F['boolean'][number], boolean> & Record<F['string'][number], string>
>;

const gameFields = {
	number: [
		'gameState',
		'oldGameState',
		'lobbyCodeInt',
		'clientId',
		'hostId',
		'currentCamera',
		'map',
		'lightRadius',
		'maxPlayers',
	],
	string: ['lobbyCode', 'mod'],
	boolean: ['isHost', 'comsSabotaged', 'lightRadiusChanged', 'oldMeetingHud'],
} as const satisfies Fields;
const playerFields = {
	number: ['id', 'clientId', 'nameHash', 'playerConfigId', 'colorId', 'petId', 'shiftedColor', 'x', 'y'],
	string: ['name', 'hatId', 'skinId', 'visorId'],
	boolean: ['disconnected', 'isImpostor', 'isDead', 'isLocal', 'bugged', 'inVent', 'isDummy'],
} as const satisfies Fields;
const settingsFields = {
	number: ['maxDistance', 'gracePeriod', 'visionMultiplier', 'voiceDisguise'],
	string: [
		'crewGhostHear',
		'crewGhostTalk',
		'impostorGhostHear',
		'impostorGhostTalk',
		'ghostHearStatus',
		'ghostTalkStatus',
		'impostorChannel',
		'ventFilter',
		'publicLobby_title',
		'publicLobby_language',
	],
	boolean: [
		'haunting',
		'hearImpostorsInVents',
		'impostersHearImpostersInvent',
		'impostorRadioEnabled',
		'impostorRadioPrivate',
		'commsSabotage',
		'deadOnly',
		'hearThroughCameras',
		'wallsBlockAudio',
		'muffleClosedDoors',
		'globalGhostVoice',
		'externalVoiceChat',
		'meetingGhostOnly',
		'ghostsCanTalkIngame',
		'visionHearing',
		'cameraFilter',
		'publicLobby_on',
	],
} as const satisfies Fields;

function select<F extends Fields>(source: object, fields: F): Selected<F> {
	const result: Record<string, unknown> = {};
	for (const key of fields.number) {
		const value: unknown = Reflect.get(source, key);
		if (Number.isFinite(value)) result[key] = value;
	}
	for (const key of fields.boolean) {
		const value: unknown = Reflect.get(source, key);
		if (typeof value === 'boolean') result[key] = value;
	}
	for (const key of fields.string) {
		const value: unknown = Reflect.get(source, key);
		if (typeof value === 'string') result[key] = value;
	}
	return result as Selected<F>;
}

export function selectLobbySettings(settings: unknown): Selected<typeof settingsFields> {
	return record(settings) ? select(settings, settingsFields) : {};
}

type Player = Selected<typeof playerFields>;
type Game = Selected<typeof gameFields> & { players: Player[]; closedDoors: number[] };
export interface MobileFrame {
	protocolVersion?: typeof protocolVersion;
	gameState: Game;
	lobbySettings: Selected<typeof settingsFields>;
}

export function encodeMobileFrame(state: Game, settings: object): MobileFrame {
	return {
		protocolVersion,
		gameState: {
			...select(state, gameFields),
			players: state.players.map((player) => select(player, playerFields)),
			closedDoors: state.closedDoors,
		},
		lobbySettings: selectLobbySettings(settings),
	};
}

export function playable(
	player: Player
): player is Player &
	Required<Pick<Player, 'id' | 'clientId' | 'name' | 'x' | 'y' | 'isDead' | 'disconnected' | 'isImpostor' | 'inVent'>> {
	return (
		Number.isInteger(player.id) &&
		Number.isInteger(player.clientId) &&
		player.name !== undefined &&
		player.x !== undefined &&
		player.y !== undefined &&
		player.isDead !== undefined &&
		player.disconnected !== undefined &&
		player.isImpostor !== undefined &&
		player.inVent !== undefined
	);
}

/** Unversioned senders may omit optional fields. Unknown versions never advance the host heartbeat. */
export function decodeMobileFrame(input: unknown, code: string): MobileFrame | undefined {
	if (!record(input) || (input.protocolVersion !== undefined && input.protocolVersion !== protocolVersion)) return;
	const state = input.gameState;
	if (!record(state) || state.lobbyCode !== code || !Array.isArray(state.players) || state.players.length > maxPlayers)
		return;
	const players: Player[] = [];
	for (const raw of state.players) {
		if (!record(raw)) return;
		const player = select(raw, playerFields);
		if (input.protocolVersion !== undefined && !playable(player)) return;
		players.push(player);
	}
	const game = select(state, gameFields);
	if (game.gameState !== undefined && (!Number.isInteger(game.gameState) || game.gameState < 0 || game.gameState > 4))
		return;
	if (
		input.protocolVersion !== undefined &&
		(!Number.isInteger(game.gameState) || !Number.isInteger(game.hostId) || !record(input.lobbySettings))
	)
		return;
	const closedDoors = Array.isArray(state.closedDoors) ? state.closedDoors.filter(Number.isInteger) : [];
	return {
		protocolVersion: input.protocolVersion === undefined ? undefined : protocolVersion,
		gameState: { ...game, players, closedDoors },
		lobbySettings: selectLobbySettings(input.lobbySettings),
	};
}
