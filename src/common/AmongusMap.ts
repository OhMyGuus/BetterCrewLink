export enum MapType {
	THE_SKELD,
	MIRA_HQ,
	POLUS,
	THE_SKELD_APRIL,
	AIRSHIP,
	FUNGLE,
	UNKNOWN,
	SUBMERGED = 105,
}

export interface Vector2 {
	x: number;
	y: number;
}

export enum CameraLocation {
	East, //ENGINE ROOM
	Central, // VAULT
	Northeast, // RECORDS
	South, // SECURITY
	SouthWest, // CARGO BAY
	NorthWest, // MEETING ROOM
	Skeld,
	NONE,
	SubmergedLowerWest,
	SubmergedElectrical,
	SubmergedLowerLobby,
	SubmergedUpperWest,
	SubmergedCentral,
	SubmergedComms,
	SubmergedUpperLobby,
}

/** Maps the mod's lower and upper camera tabs to distinct wire values. */
export const submergedTabs = [
	CameraLocation.SubmergedLowerWest,
	CameraLocation.SubmergedElectrical,
	CameraLocation.SubmergedLowerLobby,
	CameraLocation.SubmergedUpperWest,
	CameraLocation.SubmergedCentral,
	CameraLocation.SubmergedComms,
	CameraLocation.SubmergedUpperLobby,
] as const;

const SUBMERGED_FLOOR_CUTOFF = -6.19;

/** Uses the same floor transition as Submerged's FloorHandler. */
export function onUpperDeck(position: Vector2): boolean {
	return position.y > SUBMERGED_FLOOR_CUTOFF;
}

export type CamerasMap = Record<number, Vector2>;

interface AmongUsMap {
	cameras: CamerasMap;
}

const defaultMap: AmongUsMap = {
	cameras: {},
};
export const AmongUsMaps: Record<MapType, AmongUsMap> = {
	[MapType.THE_SKELD]: {
		cameras: {
			[0]: { x: 13.2417, y: -4.348 },
			[1]: { x: 0.6216, y: -6.5642 },
			[2]: { x: -7.1503, y: 1.6709 },
			[3]: { x: -17.8098, y: -4.8983 },
		},
	},

	[MapType.POLUS]: {
		cameras: {
			[CameraLocation.East]: { x: 29, y: -15.7 },
			[CameraLocation.Central]: { x: 15.4, y: -15.4 },
			[CameraLocation.Northeast]: { x: 24.4, y: -8.5 },
			[CameraLocation.South]: { x: 17, y: -20.6 },
			[CameraLocation.SouthWest]: { x: 4.7, y: -22.73 },
			[CameraLocation.NorthWest]: { x: 11.6, y: -8.2 },
		},
	},
	[MapType.THE_SKELD_APRIL]: defaultMap,
	[MapType.MIRA_HQ]: defaultMap,
	[MapType.AIRSHIP]: {
		cameras: {
			[CameraLocation.East]: { x: -8.2872, y: 0.0527 }, //ENGINE ROOM
			[CameraLocation.Central]: { x: -4.0477, y: 9.1447 }, // VAULT
			[CameraLocation.Northeast]: { x: 23.5616, y: 9.8882 }, // RECORDS
			[CameraLocation.South]: { x: 4.881, y: -11.1688 }, // SECURITY
			[CameraLocation.SouthWest]: { x: 30.3702, y: -0.874 }, // CARGO BAY
			[CameraLocation.NorthWest]: { x: 3.3018, y: 16.2631 }, // MEETING ROOM
		},
	},
	[MapType.FUNGLE]: {
		cameras: {},
	},
	[MapType.SUBMERGED]: {
		// Camera centres in world coordinates include each SurvCamera's viewport offset.
		cameras: {
			[CameraLocation.SubmergedLowerWest]: { x: -4.6176, y: -29.2552 },
			[CameraLocation.SubmergedElectrical]: { x: 10.6488, y: -24.4032 },
			[CameraLocation.SubmergedLowerLobby]: { x: 6.0392, y: -38.9136 },
			[CameraLocation.SubmergedUpperWest]: { x: -9.2264, y: 19.0428 },
			[CameraLocation.SubmergedCentral]: { x: 3.288, y: 23.8036 },
			[CameraLocation.SubmergedComms]: { x: 11.4192, y: 23.5072 },
			[CameraLocation.SubmergedUpperLobby]: { x: 6.9288, y: 9.4912 },
		},
	},
	[MapType.UNKNOWN]: defaultMap,
};

// East: 29, -15.7
// Central: 15.4, -15.4
// Northeast: 24.4, -8.5
// South: 17, -20.6
// Southwest: 4.7, -22.73
// Northwest: 11.6, -8.2
