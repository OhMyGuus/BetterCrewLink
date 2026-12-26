import type { DataType } from 'memoryjs';
import { MapType } from '../common/AmongusMap';
import type { IOffsets } from './offsetStore';

interface ShipReader {
	readMemory<T>(type: DataType, address: number, offsets?: number[] | number): T;
	readDictionary(address: number, maxLen: number, callback: (key: number, value: number) => void): void;
	is_64bit: boolean;
}

const MAX_DOORS = 64;
const MAX_SYSTEMS = 64;
const COMMS = 14;
const DECONTAMINATION = 18;

function commsActive(reader: ShipReader, offsets: IOffsets, map: MapType, value: number): boolean {
	if (map === MapType.MIRA_HQ || map === MapType.FUNGLE) {
		const completed = reader.readMemory<number>('uint32', value, offsets.hqHudSystemType_CompletedConsoles);
		return completed === 0 || completed === 1;
	}
	return (
		map !== MapType.UNKNOWN && reader.readMemory<number>('byte', value, offsets.HudOverrideSystemType_isActive) === 1
	);
}

function readDoors(reader: ShipReader, offsets: IOffsets, map: MapType, ship: number): number[] {
	const doors = reader.readMemory<number>('ptr', ship, offsets.shipstatus_allDoors);
	if (!doors) return [];
	const count = Math.min(reader.readMemory<number>('int', doors, offsets.playerCount), MAX_DOORS);
	const mushroom = offsets.mushroomDoor_isOpen;
	const open = map === MapType.FUNGLE && mushroom !== undefined && mushroom >= 0 ? mushroom : offsets.door_isOpen;
	const closed: number[] = [];
	const pointerSize = reader.is_64bit ? 8 : 4;
	for (let index = 0; index < count; index++) {
		const door = reader.readMemory<number>('ptr', doors, offsets.playerAddrPtr + index * pointerSize);
		if (door && reader.readMemory<number>('byte', door, open) === 0) closed.push(index);
	}
	return closed;
}

export function readShipSystems(reader: ShipReader, offsets: IOffsets, map: MapType, ship: number) {
	const closedDoors = map === MapType.MIRA_HQ ? [] : readDoors(reader, offsets, map, ship);
	let comsSabotaged = false;
	const systems = reader.readMemory<number>('ptr', ship, offsets.shipStatus_systems);
	reader.readDictionary(systems, MAX_SYSTEMS, (keyPtr, valuePtr) => {
		const key = reader.readMemory<number>('byte', keyPtr);
		if (key !== COMMS && !(key === DECONTAMINATION && map === MapType.MIRA_HQ)) return;
		const value = reader.readMemory<number>('ptr', valuePtr);
		if (!value) return;
		if (key === COMMS) {
			comsSabotaged = commsActive(reader, offsets, map, value);
		} else {
			if (reader.readMemory<number>('byte', value, offsets.deconDoorLowerOpen) === 0) closedDoors.push(0);
			if (reader.readMemory<number>('byte', value, offsets.deconDoorUpperOpen) === 0) closedDoors.push(1);
		}
	});
	return { comsSabotaged, closedDoors };
}
