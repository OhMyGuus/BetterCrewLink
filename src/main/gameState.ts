import { CameraLocation, MapType } from '../common/AmongusMap';
import { AmongUsState, GameState } from '../common/AmongUsState';
import { submergedPlugin } from '../common/Mods';

export function menuState(): AmongUsState {
	return {
		gameState: GameState.MENU,
		oldGameState: GameState.UNKNOWN,
		lobbyCode: 'MENU',
		lobbyCodeInt: -1,
		players: [],
		isHost: false,
		hostId: 0,
		clientId: 0,
		comsSabotaged: false,
		currentCamera: CameraLocation.NONE,
		map: MapType.UNKNOWN,
		lightRadius: 1,
		lightRadiusChanged: false,
		closedDoors: [],
		maxPlayers: 10,
		mod: 'NONE',
		oldMeetingHud: false,
	};
}

export function isKnownMap(id: number): id is MapType {
	return Number.isInteger(id) && id !== MapType.UNKNOWN && Object.hasOwn(MapType, id);
}

// Map ID 6 overlaps the wire value for an unknown map.
export function resolveMap(id: number, plugins: string[]): MapType {
	if (id === 6 && plugins.some((file) => submergedPlugin.test(file))) return MapType.SUBMERGED;
	return isKnownMap(id) ? id : MapType.UNKNOWN;
}
