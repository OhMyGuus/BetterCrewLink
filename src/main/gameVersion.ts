import Errors from '../common/Errors';
import type { IOffsetsLookup } from './offsetStore';
import type GameReader from './GameReader';

type VersionReader = Pick<GameReader, 'findPattern' | 'readMemory' | 'is_64bit' | 'gameAssembly'>;

const revisionPattern = '48 8B 05 ? ? ? ? 48 8B 88 B8 00 00 00 80 79 7C 00 75 0C 33 C0 05 ? ? ? ? 48 83 C4 28 C3';
const versionOperand = 23;
const classOperand = 3;
const staticFields = 0xb8;
const revisionEnabled = 0x7c;
const revisionValue = 0x80;
const decemberProtocol = 50665250;

export function tutorialMapOffset(base: number, x64: boolean): number | undefined {
	return x64 && base === decemberProtocol ? 336 : undefined;
}

/** Resolves the active mode when the profile points to normal-mode settings. */
export function activeOptionsPath(base: number, x64: boolean, path: number[]): number[] | undefined {
	const normalOptions = 48;
	const activeOptions = 40;
	if (!x64 || base !== decemberProtocol || path.length !== 4) return;
	const [manager, fields, instance, options] = path;
	if (fields !== staticFields || instance !== 0 || options !== normalOptions) return;
	return [manager, fields, instance, activeOptions];
}

export interface GameVersion {
	base: number;
	classSlot?: number;
}

function locate(reader: VersionReader, sig: string, offset: number, adjustment = 0): number | undefined {
	try {
		return reader.findPattern(sig, offset, adjustment, false, true);
	} catch (error) {
		if (error !== Errors.UNSUPPORTED_VERSION) throw error;
		return undefined;
	}
}

export function detectVersion(reader: VersionReader, lookup: IOffsetsLookup): GameVersion {
	const { modBaseAddr: moduleBase, modBaseSize: size = 0xffffffff } = reader.gameAssembly;
	const { sig, patternOffset, addressOffset } = lookup.patterns[reader.is_64bit ? 'x64' : 'x86'].broadcastVersion;
	const oldest = Math.min(decemberProtocol, ...Object.keys(lookup.versions).map(Number).filter(Number.isFinite));
	const location = locate(reader, sig, patternOffset, addressOffset);
	const candidate = location > 0 && location + 4 <= size ? reader.readMemory<number>('int', moduleBase, location) : -1;
	const legacy = { base: candidate >= oldest && Number.isInteger(candidate) ? candidate : -1 };
	if (!reader.is_64bit || lookup.versions[legacy.base]) return legacy;

	const start = locate(reader, revisionPattern, 0);
	if (!start || start + versionOperand + 4 > size) return legacy;
	const base = reader.readMemory<number>('int', moduleBase, start + versionOperand);
	if (!Number.isInteger(base) || base < oldest) return legacy;
	const relative = reader.readMemory<number>('int', moduleBase, start + classOperand);
	const slot = start + classOperand + 4 + relative;
	if (!Number.isSafeInteger(slot) || slot <= 0 || slot + 8 > size) return legacy;
	return { base, classSlot: moduleBase + slot };
}

export function broadcastVersion(reader: VersionReader, { base, classSlot }: GameVersion): number {
	if (!classSlot) return base;
	const type = reader.readMemory<number>('ptr', classSlot);
	// A tagged type token can remain in the slot until the first call.
	if (!type || type % 8 !== 0) return base;
	const fields = reader.readMemory<number>('ptr', type, staticFields);
	if (!fields || reader.readMemory<number>('byte', fields, revisionEnabled) !== 1) return base;
	const revision = reader.readMemory<number>('int', fields, revisionValue);
	return Number.isInteger(revision) ? base + revision : base;
}

export function selectProfile(lookup: IOffsetsLookup, base: number, x64: boolean) {
	const exact = lookup.versions[base];
	if (exact) return exact;
	if (x64 && base === decemberProtocol) return { file: 'V18.0.0/offsets.json', offsetsVersion: 23 };
	return lookup.versions.default;
}
