import memoryjs from 'memoryjs';
import type { DataType, ModuleObject, ProcessObject } from 'memoryjs';
import Struct from 'structron';

const {
	findModule,
	getProcesses,
	openProcess,
	closeProcess,
	readBuffer,
	readMemory: readMemoryRaw,
	findPattern: findPatternRaw,
	virtualAllocEx,
	writeBuffer,
	writeMemory,
	getProcessPath,
} = memoryjs;
import type { AmongUsState, Player } from '../common/AmongUsState';
import { fetchOffsetLookup, fetchOffsets, IOffsets } from './offsetStore';
import Errors from '../common/Errors';
import { GenerateAvatars, numberToColorHex } from './avatarGenerator';
import { RainbowColorId } from '../common/playerColors';
import { platform } from 'os';
import fs from 'fs';
import path from 'path';
import { AmongusMod, modList } from '../common/Mods';
import { GameInfo } from '../common/GameInfo';
import { appVersion } from './appVersion';
import { captureGameFrame } from './gameCapture';
import { advanceGame, initialHistory } from './gameTransition';
import { ipcGameOutput, type GameOutput } from './gameOutput';
import {
	activeOptionsPath,
	detectVersion,
	broadcastVersion,
	selectProfile,
	tutorialMapOffset,
	type GameVersion,
} from './gameVersion';

interface ValueType<T> {
	read(buffer: BufferSource, offset: number): T;
	SIZE: number;
}

interface PlayerReport {
	objectPtr: number;
	outfitsPtr?: number;
	id: number;
	clientId?: number;
	friendCode?: number;
	puid?: number;
	name: number;
	color: number;
	hat: string;
	skin: string;
	visor?: string;
	pet?: number;
	rolePtr?: number;
	disconnected: number;
	impostor: number;
	dead: number;
	taskPtr: number;
}

export function runningGames() {
	return getProcesses().filter((p) => p.szExeFile === 'Among Us.exe');
}

export default class GameReader {
	private readonly output: GameOutput;
	private history = initialHistory();
	offsets: IOffsets | undefined;
	PlayerStruct: Struct | undefined;
	initializedWrite = false;
	writtenPingMessage = true;
	is_64bit = false;
	is_linux = false;
	amongUs: ProcessObject | null = null;
	gameAssembly: ModuleObject | null = null;
	colorsInitialized = false;
	private readonly rainbowColors = new Set<number>();
	shellcodeAddr = -1;
	disableWriting = false;
	pid = -1;
	loadedMod = modList[0];
	loadedMods: string[] = [];
	private version: GameVersion = { base: -1 };
	private activeOptions?: number[];

	get broadcastVersion(): number {
		return broadcastVersion(this, this.version);
	}

	offsetsVersion = -1;
	gamePath = '';
	oldMeetingHud = false;
	playercolors: string[][] = [];

	get lastState(): AmongUsState {
		return this.history.state;
	}

	constructor(sendIPC: Electron.WebContents['send']) {
		this.is_linux = platform() === 'linux';
		this.output = ipcGameOutput(sendIPC);
	}

	private releaseProcess(): void {
		if (this.amongUs) closeProcess(this.amongUs.handle);
		this.amongUs = null;
		this.gameAssembly = null;
		this.pid = -1;
		this.offsets = undefined;
		this.PlayerStruct = undefined;
		this.version = { base: -1 };
		this.offsetsVersion = -1;
		this.loadedMod = modList[0];
		this.loadedMods = [];
		this.gamePath = '';
		this.playercolors = [];
		this.rainbowColors.clear();
		this.colorsInitialized = false;
		this.history = initialHistory();
		this.activeOptions = undefined;
	}

	private reconnect = false;

	requestReconnect(): void {
		this.reconnect = true;
		this.checkProcessDelay = 0;
	}

	private disconnect(): void {
		this.releaseProcess();
		this.output.closed(this.lastState);
	}

	async checkProcessOpen(): Promise<void> {
		const candidates = runningGames();
		if (this.amongUs) {
			if (!this.reconnect && candidates.some((p) => p.th32ProcessID === this.pid)) return;
			this.disconnect();
		}
		this.reconnect = false;

		let error = '';
		for (const candidate of candidates) {
			try {
				this.pid = candidate.th32ProcessID;
				this.amongUs = openProcess(this.pid);
				this.gameAssembly = findModule('GameAssembly.dll', this.pid);
				if (!this.gameAssembly?.modBaseAddr) throw new Error('GameAssembly.dll unavailable');
				this.gamePath = this.gameAssembly.szExePath || getProcessPath(this.amongUs.handle);
				this.loadedMod = this.getInstalledMods(this.gamePath);
				await this.initializeoffsets();
				this.output.opened();
				return;
			} catch (e) {
				this.releaseProcess();
				error = String(e) === 'Error: unable to find process' ? Errors.OPEN_AS_ADMINISTRATOR : String(e);
			}
		}
		if (error) throw error;
	}

	getInstalledMods(filePath: string): AmongusMod {
		this.loadedMods = this.readPluginFiles(filePath);
		return modList.find(({ plugin }) => plugin && this.loadedMods.some((name) => plugin.test(name))) ?? modList[0];
	}

	private gameFile(dir: string, name: string): string | undefined {
		const exact = path.join(dir, name);
		if (fs.existsSync(exact)) return exact;
		if (!this.is_linux) return undefined;
		const match = fs.readdirSync(dir).find((file) => file.toLowerCase() === name.toLowerCase());
		return match && path.join(dir, match);
	}

	private readPluginFiles(filePath: string): string[] {
		if (filePath.toLowerCase().includes('?\\volume')) {
			return [];
		}
		const dir = path.dirname(filePath);
		try {
			if (!this.gameFile(dir, 'winhttp.dll')) return [];
			const loader = this.gameFile(dir, 'BepInEx');
			const plugins = loader && this.gameFile(loader, 'plugins');
			if (!plugins) return [];
			return fs
				.readdirSync(plugins, { recursive: true, withFileTypes: true })
				.filter((file) => file.isFile() && file.name.toLowerCase().endsWith('.dll'))
				.map((file) => file.name);
		} catch (e) {
			console.log('failed to read plugins directory:', e);
			return [];
		}
	}

	getGameInfo(): GameInfo {
		return {
			appVersion,
			broadcastVersion: this.broadcastVersion,
			offsetsVersion: this.offsetsVersion,
			is64bit: this.is_64bit,
			platform: platform(),
			mod: this.loadedMod.id,
			mods: this.loadedMods,
		};
	}

	checkProcessDelay = 0;
	async loop(): Promise<string | null> {
		try {
			if (this.checkProcessDelay-- <= 0) {
				this.checkProcessDelay = 30;
				await this.checkProcessOpen();
			}
			this.readFrame();
			return null;
		} catch (error) {
			this.checkProcessDelay = 0;
			if (this.amongUs) this.disconnect();
			return String(error);
		}
	}

	private readFrame(): void {
		if (!this.offsets || !this.amongUs || !this.gameAssembly) return;
		this.loadColors();
		const frame = captureGameFrame({
			source: this,
			offsets: this.offsets,
			base: this.gameAssembly.modBaseAddr,
			activeOptions: this.activeOptions,
		});
		if (frame.hasLocalPlayer) this.fixPingMessage();
		this.history = advanceGame(this.history, frame);
		this.output.publish(this.history);
	}

	readPlayerSlot(slot: number, clientId: number): Player | undefined {
		if (!this.amongUs || !this.offsets) return;
		const { bufferLength, offsets } = this.offsets.player;
		const { address, last } = this.offsetAddress(slot, offsets);
		if (!address) return;
		const data = readBuffer(this.amongUs.handle, address + last, bufferLength);
		if (data?.length !== bufferLength) return;
		return this.parsePlayer(address + last, data, clientId);
	}

	async initializeoffsets(): Promise<void> {
		this.is_64bit = this.isX64Version();
		this.shellcodeAddr = -1;
		this.initializedWrite = false;
		this.disableWriting = false;

		const lookup = await fetchOffsetLookup();
		this.version = detectVersion(this, lookup);
		const versionLookup = selectProfile(lookup, this.version.base, this.is_64bit);
		if (!versionLookup) throw Errors.UNSUPPORTED_VERSION;
		this.offsetsVersion = versionLookup.offsetsVersion;
		this.offsets = await fetchOffsets(this.is_64bit, versionLookup.file, versionLookup.offsetsVersion);
		this.offsets.innerNetClient.tutorialMapId ??= tutorialMapOffset(this.version.base, this.is_64bit);

		this.disableWriting = this.offsets.disableWriting;
		this.oldMeetingHud = this.offsets.oldMeetingHud;

		const { signatures } = this.offsets;
		const resolve = ({ sig, patternOffset, addressOffset }: typeof signatures.innerNetClient) =>
			this.findPattern(sig, patternOffset, addressOffset);
		this.offsets.innerNetClient.base[0] = resolve(signatures.innerNetClient);
		this.offsets.meetingHud[0] = resolve(signatures.meetingHud);
		this.offsets.allPlayersPtr[0] = resolve(signatures.gameData);
		this.offsets.shipStatus[0] = resolve(signatures.shipStatus);
		this.offsets.miniGame[0] = resolve(signatures.miniGame);
		this.offsets.palette[0] = resolve(signatures.palette);
		this.offsets.gameoptionsData[0] = resolve(
			this.offsets.newGameOptions ? signatures.gameOptionsManager : signatures.playerControl
		);
		this.activeOptions = activeOptionsPath(this.version.base, this.is_64bit, this.offsets.gameoptionsData);
		if (!this.is_64bit && !this.disableWriting && !this.is_linux) {
			this.offsets.connectFunc = this.findPattern(
				this.offsets.signatures.connectFunc.sig,
				this.offsets.signatures.connectFunc.patternOffset,
				this.offsets.signatures.connectFunc.addressOffset,
				true
			);
			this.offsets.fixedUpdateFunc = this.findPattern(
				this.offsets.signatures.fixedUpdateFunc.sig,
				this.offsets.signatures.fixedUpdateFunc.patternOffset,
				this.offsets.signatures.fixedUpdateFunc.addressOffset,
				false,
				true
			);
			this.offsets.showModStampFunc = this.findPattern(
				this.offsets.signatures.showModStamp.sig,
				this.offsets.signatures.showModStamp.patternOffset,
				this.offsets.signatures.showModStamp.addressOffset,
				false,
				true
			);
			this.offsets.modLateUpdateFunc = this.findPattern(
				this.offsets.signatures.modLateUpdate.sig,
				this.offsets.signatures.modLateUpdate.patternOffset,
				this.offsets.signatures.modLateUpdate.addressOffset,
				false,
				true
			);
		}
		this.colorsInitialized = false;

		this.PlayerStruct = new Struct();
		for (const member of this.offsets.player.struct) {
			if (member.type === 'SKIP' && member.skip) {
				this.PlayerStruct = this.PlayerStruct.addMember(Struct.TYPES.SKIP(member.skip), member.name);
			} else {
				this.PlayerStruct = this.PlayerStruct.addMember<unknown>(
					Struct.TYPES[member.type] as ValueType<unknown>,
					member.name
				);
			}
		}
		this.initializeWrites();
	}

	initializeWrites(): void {
		if (this.is_64bit || !this.offsets || !this.amongUs || !this.gameAssembly || this.disableWriting || this.is_linux) {
			//not supported atm
			return;
		}

		// Shellcode to join games when u press join..
		const shellCodeAddr = virtualAllocEx(this.amongUs.handle, null, 0x60, 0x00001000 | 0x00002000, 0x40);
		const compareAddr = shellCodeAddr + 0x30;

		const compareAddr1 = (compareAddr & 0xff000000) >> 24;
		const compareAddr2 = (compareAddr & 0x00ff0000) >> 16;
		const compareAddr3 = (compareAddr & 0x0000ff00) >> 8;
		const compareAddr4 = compareAddr & 0x000000ff;

		//(DESTINATION_RVA - CURRENT_RVA (E9) - 5)
		const connectFunc = this.gameAssembly.modBaseAddr + this.offsets.connectFunc;
		const relativeConnectJMP = connectFunc - (shellCodeAddr + 0x18) - 0x4;

		const fixedUpdateFunc = this.gameAssembly!.modBaseAddr + this.offsets.fixedUpdateFunc;
		const relativefixedJMP = fixedUpdateFunc + 0x5 - (shellCodeAddr + 0x24) - 0x4;

		const relativeShellJMP = shellCodeAddr - (fixedUpdateFunc + 0x1) - 0x4;

		const shellcode = [
			0x80, // cmp byte ptr [ShellcodeAddr + 0x30], 0x0,
			0x3d,
			compareAddr4, // 0x0
			compareAddr3, // 0x0
			compareAddr2, // 0xA3
			compareAddr1, // 0x0
			0x00,
			0x74, // je 0x13
			0x13,
			0xc6, // mov byte ptr [ShellcodeAddr + 0x30], 0x00
			0x05,
			compareAddr4, // 0x0
			compareAddr3, // 0x0
			compareAddr2, // 0xA3
			compareAddr1, // 0x0
			0x00, // write 0x0
			0xc7, // mov [ebp - 0x4], 0x1
			0x45,
			0xfc,
			0x01,
			0x00,
			0x00,
			0x00,
			0xe9, // jmp innerNet.InnerNetClient.Connect
			relativeConnectJMP & 0x000000ff,
			(relativeConnectJMP & 0x0000ff00) >> 8,
			(relativeConnectJMP & 0x00ff0000) >> 16,
			(relativeConnectJMP & 0xff000000) >> 24,
			0x55, // original 5 bytes && (je 0x13 endpoint)
			0x8b,
			0xec,
			0x56,
			0x8b,
			0x75,
			0x08,
			0xe9, // jmp innerNet.InnerNetClient.FixedUpdate + 0x5
			relativefixedJMP & 0x000000ff,
			(relativefixedJMP & 0x0000ff00) >> 8,
			(relativefixedJMP & 0x00ff0000) >> 16,
			(relativefixedJMP & 0xff000000) >> 24,
		];

		const shellcodeJMP = [
			// jmp ShellcodeRelativeAddress
			0xe9,
			relativeShellJMP & 0x000000ff,
			(relativeShellJMP & 0x0000ff00) >> 8,
			(relativeShellJMP & 0x00ff0000) >> 16,
			(relativeShellJMP & 0xff000000) >> 24,
		];

		const modManagerLateUpdate = this.gameAssembly!.modBaseAddr + this.offsets.modLateUpdateFunc;
		const shellCodeAddr_1 = shellCodeAddr + 0x300;
		const relativeShellJMP_1 = shellCodeAddr_1 - (modManagerLateUpdate + 0x1) - 0x4;
		const relativefixedJMP_1 = modManagerLateUpdate + 0x5 - (shellCodeAddr_1 + 0x1c) - 0x4;
		const showModStampFunc = this.gameAssembly!.modBaseAddr + this.offsets.showModStampFunc;
		const relativeShowModStamp = showModStampFunc + 0x6 - (shellCodeAddr_1 + 0x12) - 0x4;

		const _compareAddr = shellCodeAddr + 0x44;

		const _compareAddr1 = (_compareAddr & 0xff000000) >> 24;
		const _compareAddr2 = (_compareAddr & 0x00ff0000) >> 16;
		const _compareAddr3 = (_compareAddr & 0x0000ff00) >> 8;
		const _compareAddr4 = _compareAddr & 0x000000ff;

		const shellcode_modIcon = [
			0x80, // cmp byte ptr [ShellcodeAddr + 0x30], 0x0,
			0x3d,
			_compareAddr4, // 0x0
			_compareAddr3, // 0x0
			_compareAddr2, // 0xA3
			_compareAddr1, // 0x0
			0x00,
			0x74, // je 0x13
			0x0c,
			0xc6, // mov byte ptr [ShellcodeAddr + 0x30], 0x00
			0x05,
			_compareAddr4, // 0x0
			_compareAddr3, // 0x0
			_compareAddr2, // 0xA3
			_compareAddr1, // 0x0
			0x00, // write 0x0
			0xe9,
			relativeShowModStamp & 0x000000ff,
			(relativeShowModStamp & 0x0000ff00) >> 8,
			(relativeShowModStamp & 0x00ff0000) >> 16,
			(relativeShowModStamp & 0xff000000) >> 24,
			0x53,
			0x8b,
			0xdc,
			0x83,
			0xec,
			0x08,
			0xe9, // jmp innerNet.InnerNetClient.FixedUpdate + 0x5
			relativefixedJMP_1 & 0x000000ff,
			(relativefixedJMP_1 & 0x0000ff00) >> 8,
			(relativefixedJMP_1 & 0x00ff0000) >> 16,
			(relativefixedJMP_1 & 0xff000000) >> 24,
		];

		const shellcodeJMP_1 = [
			// jmp ShellcodeRelativeAddress
			0xe9,
			relativeShellJMP_1 & 0x000000ff,
			(relativeShellJMP_1 & 0x0000ff00) >> 8,
			(relativeShellJMP_1 & 0x00ff0000) >> 16,
			(relativeShellJMP_1 & 0xff000000) >> 24,
			0x90,
		];

		//MMOnline
		this.writeString(shellCodeAddr + 0x70, 'OnlineGame');
		this.writeString(shellCodeAddr + 0x95, 'MMOnline');

		this.writeString(
			shellCodeAddr + 0xd5,
			`<size=85%><color=#BA68C8>BetterCrewLink v${appVersion}</color></size>\n<size=60%><color=#BA68C8>https://bettercrewlink.app</color></size><size=85%>\nPing: {0}ms</size>`
		);

		writeBuffer(this.amongUs!.handle, shellCodeAddr, Buffer.from(shellcode));
		writeBuffer(this.amongUs!.handle, fixedUpdateFunc, Buffer.from(shellcodeJMP));

		writeBuffer(this.amongUs!.handle, shellCodeAddr_1, Buffer.from(shellcode_modIcon));
		writeBuffer(this.amongUs!.handle, modManagerLateUpdate, Buffer.from(shellcodeJMP_1));

		this.shellcodeAddr = shellCodeAddr;
		this.writtenPingMessage = false;
		this.initializedWrite = true;
	}

	writeString(address: number, text: string): void {
		const innerNetClient = this.readMemory<number>(
			'ptr',
			this.gameAssembly!.modBaseAddr,
			this.offsets!.innerNetClient.base
		);
		const stringBase = this.readMemory<number>('int', innerNetClient, [0x80, 0x0]); // mainMenuScene just a random string where we can base our string off

		const connectionString = [
			stringBase & 0x000000ff,
			(stringBase & 0x0000ff00) >> 8,
			(stringBase & 0x00ff0000) >> 16,
			(stringBase & 0xff000000) >> 24,
			0x00,
			0x00,
			0x00,
			0x00,
			text.length, // length
			0x00,
			0x00,
			0x00,
		];
		for (let index = 0; index < text.length; index++) {
			connectionString.push(text.charCodeAt(index));
			connectionString.push(0x0);
		}
		writeBuffer(this.amongUs!.handle, address, Buffer.from(connectionString));
	}
	skipPingMessage = 25;
	fixPingMessage() {
		if (
			!this.offsets ||
			!this.gameAssembly ||
			!this.initializedWrite ||
			this.writtenPingMessage ||
			this.skipPingMessage-- > 0
		) {
			return;
		}
		writeMemory(this.amongUs!.handle, this.shellcodeAddr + 0x44, 1, 'int32'); // enable ModIcon

		this.skipPingMessage = 25;
		this.writtenPingMessage = true;
		for (let index = 0; index < 3; index++) {
			const stringOffset = this.findPattern(
				this.offsets.signatures.pingMessageString.sig,
				this.offsets.signatures.pingMessageString.patternOffset,
				this.offsets.signatures.pingMessageString.addressOffset,
				false,
				false,
				index
			);
			const stringPtr = this.readMemory<number>('int', this.gameAssembly.modBaseAddr, stringOffset);
			const pingstring = this.readString(stringPtr);
			if (pingstring.includes('Ping') || pingstring.includes('<color=#BA68C8')) {
				writeMemory(
					this.amongUs!.handle,
					this.gameAssembly!.modBaseAddr + stringOffset,
					this.shellcodeAddr + 0xd5,
					'int32'
				);
				break;
			}
		}
	}

	joinGame(_code: string, _server: string): boolean {
		return false;
		// if (
		// 	!this.amongUs ||
		// 	!this.initializedWrite ||
		// 	server.length > 15 ||
		// 	!this.offsets ||
		// 	this.is_64bit
		// 	// || this.loadedMod.id === 'POLUS_GG'
		// ) {
		// 	return false;
		// }
		// const innerNetClient = this.readMemory<number>(
		// 	'ptr',
		// 	this.gameAssembly!.modBaseAddr,
		// 	this.offsets!.innerNetClient.base
		// );
		// this.writeString(this.shellcodeAddr + 0x40, server);
		// writeMemory(
		// 	this.amongUs.handle,
		// 	innerNetClient + this.offsets.innerNetClient.networkAddress,
		// 	this.shellcodeAddr + 0x40,
		// 	'int32'
		// );
		// writeMemory(
		// 	this.amongUs.handle,
		// 	innerNetClient + this.offsets.innerNetClient.onlineScene,
		// 	this.shellcodeAddr + 0x70,
		// 	'int32'
		// );
		// writeMemory(
		// 	this.amongUs.handle,
		// 	innerNetClient + this.offsets.innerNetClient.mainMenuScene,
		// 	this.shellcodeAddr + 0x95,
		// 	'int32'
		// );
		// writeMemory(this.amongUs.handle, innerNetClient + this.offsets.innerNetClient.networkPort, 22023, 'int32');
		// writeMemory(this.amongUs.handle, innerNetClient + this.offsets.innerNetClient.gameMode, 1, 'int32');
		// writeMemory(
		// 	this.amongUs.handle,
		// 	innerNetClient + this.offsets.innerNetClient.gameId,
		// 	this.gameCodeToInt(code),
		// 	'int32'
		// );
		// writeMemory(this.amongUs.handle, this.shellcodeAddr + 0x30, 1, 'int32'); // call connect function
		// return true;
	}

	loadColors(): void {
		const offsets = this.offsets;
		if (this.colorsInitialized || !offsets) {
			return;
		}
		const palletePtr = this.readMemory<number>('ptr', this.gameAssembly!.modBaseAddr, offsets.palette);
		const PlayerColorsPtr = this.readMemory<number>('ptr', palletePtr, offsets.palette_playercolor);
		const ShadowColorsPtr = this.readMemory<number>('ptr', palletePtr, offsets.palette_shadowColor);

		const colorLength = this.readMemory<number>('int', ShadowColorsPtr, offsets.playerCount);
		console.log('Initializecolors', colorLength, this.loadedMod.id);

		if (
			!colorLength ||
			colorLength <= 0 ||
			colorLength > 300 ||
			(this.loadedMod.id == 'THE_OTHER_ROLES' && colorLength <= 18)
		) {
			return;
		}

		this.rainbowColors.clear();
		const playercolors = [];
		for (let i = 0; i < colorLength; i++) {
			const playerColor = this.readMemory<number>('uint32', PlayerColorsPtr, [offsets.playerAddrPtr + i * 0x4]);
			const shadowColor = this.readMemory<number>('uint32', ShadowColorsPtr, [offsets.playerAddrPtr + i * 0x4]);
			if (i === 0 && playerColor !== 4279308742) {
				return;
			}
			if (playerColor === 0xff000000) this.rainbowColors.add(i);
			playercolors[i] = [numberToColorHex(playerColor), numberToColorHex(shadowColor)];
		}
		this.colorsInitialized = colorLength > 0;
		this.playercolors = playercolors;
		void GenerateAvatars(playercolors)
			.then(() => {
				if (this.playercolors === playercolors) this.output.colors(playercolors);
			})
			.catch((error) => console.error('Avatar generation failed', error));
	}

	isX64Version(): boolean {
		if (!this.amongUs || !this.gameAssembly) return false;

		const optionalHeader_offset = readMemoryRaw<number>(
			this.amongUs.handle,
			this.gameAssembly.modBaseAddr + 0x3c,
			'uint32'
		);
		const optionalHeader_magic = readMemoryRaw<number>(
			this.amongUs.handle,
			this.gameAssembly.modBaseAddr + optionalHeader_offset + 0x18,
			'short'
		);
		if (optionalHeader_magic !== 0x10b && optionalHeader_magic !== 0x20b) throw Errors.UNSUPPORTED_VERSION;
		return optionalHeader_magic === 0x20b;
	}

	readMemory<T>(dataType: DataType, address: number, offsets?: number[] | number, defaultParam?: T): T {
		if (!this.amongUs) return defaultParam as T;
		if (!Number.isSafeInteger(address) || address <= 0) return defaultParam as T;
		dataType = dataType == 'pointer' || dataType == 'ptr' ? (this.is_64bit ? 'uint64' : 'uint32') : dataType;
		if (typeof offsets === 'number') {
			offsets = [offsets];
		}
		const { address: addr, last } = this.offsetAddress(address, offsets || []);
		if (addr === 0) return defaultParam as T;
		return readMemoryRaw<T>(this.amongUs.handle, addr + last, dataType);
	}

	offsetAddress(address: number, offsets: number[]): { address: number; last: number } {
		if (!this.amongUs) throw 'Among Us not open? Weird error';
		for (let i = 0; i < offsets.length - 1; i++) {
			address = readMemoryRaw<number>(this.amongUs.handle, address + offsets[i], this.is_64bit ? 'uint64' : 'uint32');

			if (!Number.isSafeInteger(address) || address <= 0) {
				return { address: 0, last: 0 };
			}
		}
		const last = offsets.length > 0 ? offsets[offsets.length - 1] : 0;
		return { address, last };
	}

	readString(address: number, maxLength = 50): string {
		try {
			if (!address || !this.amongUs) {
				return '';
			}
			const length = Math.max(
				0,
				Math.min(readMemoryRaw<number>(this.amongUs.handle, address + (this.is_64bit ? 0x10 : 0x8), 'int'), maxLength)
			);
			// readMemoryRaw<number>(this.amongUs.handle, address + (this.is_64bit ? 0x10 : 0x8), 'int')
			const buffer = readBuffer(this.amongUs.handle, address + (this.is_64bit ? 0x14 : 0xc), length << 1);
			if (buffer) {
				return buffer.toString('utf16le').replace(/\0/g, '');
			} else {
				return '';
			}
		} catch {
			return '';
		}
	}

	readDictionary(address: number, maxLen: number, callback: (keyPtr: number, valPtr: number) => void): void {
		if (!address) return;
		const entries = this.readMemory<number>('ptr', address, this.is_64bit ? 0x18 : 0xc);
		if (!entries) return;
		const count = this.readMemory<number>('uint32', address, this.is_64bit ? 0x20 : 0x10);
		const first = entries + (this.is_64bit ? 0x20 : 0x10);
		const stride = this.is_64bit ? 0x18 : 0x10;
		// Each entry starts with a 32-bit hash and a 32-bit link before the key.
		for (let i = 0; i < Math.min(count, maxLen); i++) {
			const entry = first + i * stride;
			callback(entry + 8, entry + (this.is_64bit ? 0x10 : 0xc));
		}
	}

	findPattern(
		signature: string,
		patternOffset = 0x1,
		addressOffset = 0x0,
		relative = false,
		getLocation = false,
		skip = 0
	): number {
		if (!this.amongUs || !this.gameAssembly) return 0x0;
		const signatureTypes = 0x0 | 0x2;
		const instruction_location = findPatternRaw(
			this.amongUs.handle,
			'GameAssembly.dll',
			signature,
			signatureTypes,
			patternOffset,
			0x0,
			skip
		);
		const limit = this.gameAssembly.modBaseSize ?? 0xffffffff;
		if (!Number.isSafeInteger(instruction_location) || instruction_location <= 0 || instruction_location >= limit) {
			throw Errors.UNSUPPORTED_VERSION;
		}
		if (getLocation) {
			return instruction_location + addressOffset;
		}
		const offsetAddr = this.readMemory<number>('int', this.gameAssembly.modBaseAddr, [instruction_location]);

		const target =
			this.is_64bit || relative
				? offsetAddr + instruction_location + addressOffset
				: (offsetAddr >>> 0) - this.gameAssembly.modBaseAddr;
		if (!Number.isSafeInteger(target) || target <= 0 || target >= limit) throw Errors.UNSUPPORTED_VERSION;
		return target;
	}

	IntToGameCode(input: number): string {
		if (!input || input === 0) return '';
		else if (input <= -1000) return this.IntToGameCodeV2Impl(input);
		else if (input > 0) return this.IntToGameCodeV1Impl(input);
		else return '';
	}

	IntToGameCodeV1Impl(input: number): string {
		const buf = Buffer.alloc(4);
		buf.writeInt32LE(input, 0);
		return buf.toString();
	}

	IntToGameCodeV2Impl(input: number): string {
		const V2 = 'QWXRTYLPESDFGHUJKZOCVBINMA';
		const a = input & 0x3ff;
		const b = (input >> 10) & 0xfffff;
		return [
			V2[Math.floor(a % 26)],
			V2[Math.floor(a / 26)],
			V2[Math.floor(b % 26)],
			V2[Math.floor((b / 26) % 26)],
			V2[Math.floor((b / 676) % 26)],
			V2[Math.floor((b / 17576) % 26)],
		].join('');
	}

	gameCodeToInt(code: string): number {
		return code.length === 4 ? this.gameCodeToIntV1Impl(code) : this.gameCodeToIntV2Impl(code);
	}

	gameCodeToIntV1Impl(code: string): number {
		const buf = Buffer.alloc(4);
		buf.write(code);
		return buf.readInt32LE(0);
	}

	gameCodeToIntV2Impl(code: string): number {
		const V2Map = [25, 21, 19, 10, 8, 11, 12, 13, 22, 15, 16, 6, 24, 23, 18, 7, 0, 3, 9, 4, 14, 20, 1, 2, 5, 17];
		const a = V2Map[code.charCodeAt(0) - 65];
		const b = V2Map[code.charCodeAt(1) - 65];
		const c = V2Map[code.charCodeAt(2) - 65];
		const d = V2Map[code.charCodeAt(3) - 65];
		const e = V2Map[code.charCodeAt(4) - 65];
		const f = V2Map[code.charCodeAt(5) - 65];
		const one = (a + 26 * b) & 0x3ff;
		const two = c + 26 * (d + 26 * (e + 26 * f));
		return one | ((two << 10) & 0x3ffffc00) | 0x80000000;
	}

	hashCode(s: string): number {
		let h = 0;
		for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
		return h;
	}

	private readPlayerReport(ptr: number, buffer: Buffer): PlayerReport | undefined {
		if (!this.PlayerStruct || !this.offsets) return undefined;

		const { data } = this.PlayerStruct.report<PlayerReport>(buffer as unknown as BufferSource, 0, {});
		// Both byte fields can occupy padded 32-bit slots in the profile.
		data.id &= 0xff;
		data.disconnected &= 0xff;

		if (this.is_64bit) {
			data.objectPtr = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('objectPtr')]);
			data.outfitsPtr = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('outfitsPtr')]);
			data.taskPtr = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('taskPtr')]);
			data.rolePtr = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('rolePtr')]);

			if (Object.prototype.hasOwnProperty.call(data, 'friendCode')) {
				data.friendCode = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('friendCode')]);
				data.puid = this.readMemory('pointer', ptr, [this.PlayerStruct.getOffsetByName('puid')]);
			}
		}
		return data;
	}

	parsePlayer(ptr: number, buffer: Buffer, LocalclientId = -1): Player | undefined {
		const offsets = this.offsets;
		const data = this.readPlayerReport(ptr, buffer);
		if (!offsets || !data?.objectPtr) {
			return undefined;
		}
		const clientId = Object.prototype.hasOwnProperty.call(data, 'clientId')
			? data.clientId
			: this.readMemory<number>('uint32', data.objectPtr, offsets.player.clientId);
		const isLocal = clientId === LocalclientId && data.disconnected === 0;

		const positionOffsets = isLocal
			? [offsets.player.localX, offsets.player.localY]
			: [offsets.player.remoteX, offsets.player.remoteY];

		let x = this.readMemory<number>('float', data.objectPtr, positionOffsets[0]);
		let y = this.readMemory<number>('float', data.objectPtr, positionOffsets[1]);
		const isDummy = this.readMemory<boolean>('boolean', data.objectPtr, offsets.player.isDummy);
		const friendCode = this.readString(data.friendCode);
		const playerUid = this.readString(data.puid);
		const playerIdentifier = playerUid || (clientId === undefined ? '' : clientId.toString());

		let name = 'error';
		let shiftedColor = -1;
		if (Object.prototype.hasOwnProperty.call(data, 'name')) {
			name = this.readString(data.name, 1000).split(/<.*?>/).join('');
		} else {
			const { currentOutfit: outfitIndex, outfit, roleTeam } = offsets.player;
			const currentOutfit = this.readMemory<number>('uint32', data.objectPtr, outfitIndex);
			this.readDictionary(data.outfitsPtr, 6, (k, v) => {
				const key = this.readMemory<number>('int32', k);
				const val = this.readMemory<number>('ptr', v);
				if (!val) return;
				if (key === 0) {
					const namePtr = this.readMemory<number>('pointer', val, outfit.playerName);
					data.color = this.readMemory<number>('uint32', val, outfit.colorId);
					name = this.readString(namePtr, 1000).split(/<.*?>/).join('');
					data.hat = this.readString(this.readMemory<number>('ptr', val, outfit.hatId));
					data.skin = this.readString(this.readMemory<number>('ptr', val, outfit.skinId));
					data.visor = this.readString(this.readMemory<number>('ptr', val, outfit.visorId));
				} else if (key === currentOutfit) {
					shiftedColor = this.readMemory<number>('uint32', val, outfit.colorId);
				}
			});

			data.impostor = this.readMemory<number>('uint32', data.rolePtr, roleTeam);
		}
		name = name.split(/<.*?>/).join('');
		let bugged = false;
		if (
			!Number.isFinite(x) ||
			!Number.isFinite(y) ||
			data.disconnected != 0 ||
			data.color < 0 ||
			(this.playercolors.length > 0 && data.color >= this.playercolors.length)
		) {
			x = 9999;
			y = 9999;
			bugged = true;
		}

		const nameHash = this.hashCode(name);
		const playerConfigId = playerUid ? this.hashCode(playerUid) : nameHash;
		const colorId = this.rainbowColors.has(data.color) ? RainbowColorId : data.color;
		return {
			ptr,
			id: data.id,
			clientId: clientId,
			name,
			nameHash,
			playerConfigId,
			friendCode,
			playerUid,
			playerIdentifier,
			colorId,
			hatId: data.hat ?? '',
			petId: data.pet,
			skinId: data.skin ?? '',
			visorId: data.visor ?? '',
			disconnected: data.disconnected != 0,
			isImpostor: data.impostor == 1,
			isDead: data.dead == 1,
			taskPtr: data.taskPtr,
			objectPtr: data.objectPtr,
			shiftedColor,
			bugged,
			inVent: this.readMemory<number>('byte', data.objectPtr, offsets.player.inVent) > 0,
			isLocal,
			isDummy,
			x: Number(x.toFixed(4)),
			y: Number(y.toFixed(4)),
		};
	}
}
