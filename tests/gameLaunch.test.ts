import { expect, it } from 'vitest';
import path from 'node:path';
import { DefaultGamePlatforms, GamePlatform, PlatformRunType } from '../src/common/GamePlatform';
import { validCustomPlatform, commandDescription } from '../src/main/gameLaunch';
import { createObsSecret } from '../src/renderer/lib/obsSecret';

const custom = {
	default: false,
	key: 'Mod',
	translateKey: 'Mod',
	launchType: PlatformRunType.EXE,
	runPath: path.resolve('game directory'),
	execute: ['Among Us.exe', '--offline'],
};

it('preserves local mod paths and includes every launch argument in the approval', () => {
	expect(validCustomPlatform('Mod', custom)).toBe(true);
	expect(JSON.parse(commandDescription(custom))).toEqual([path.join(custom.runPath, 'Among Us.exe'), '--offline']);
	expect(validCustomPlatform('Mod', { ...custom, default: true })).toBe(false);
	expect(validCustomPlatform('Mod', { ...custom, runPath: 'relative' })).toBe(false);
	expect(validCustomPlatform('Mod', { ...custom, execute: ['nested/game.exe'] })).toBe(false);
});

it.each([GamePlatform.STEAM, GamePlatform.EPIC])(
	'allows %s shortcuts without replacing the built-in launcher',
	(key) => {
		const shortcut = { ...custom, launchType: PlatformRunType.URI, runPath: DefaultGamePlatforms[key].runPath };
		expect(validCustomPlatform('Mod', shortcut)).toBe(true);
		expect(validCustomPlatform(key, { ...shortcut, key })).toBe(false);
		expect(validCustomPlatform('Mod', { ...shortcut, runPath: 'file:///local' })).toBe(false);
	}
);

it('uses the server alphabet and length for OBS secrets', () => {
	for (let i = 0; i < 50; i++) expect(createObsSecret()).toMatch(/^[A-Z0-9]{9}$/);
});
