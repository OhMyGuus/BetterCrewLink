import path from 'node:path';
import { DefaultGamePlatforms, GamePlatformInstance, PlatformRunType } from '../common/GamePlatform';

function isGameUri(value: string) {
	const url = URL.parse(value);
	if (!url || url.username || url.password || /[\s"\\]/.test(value)) return false;
	if (url.protocol === 'https:') return true;
	if (url.protocol === 'steam:') return /^steam:\/\/(run|rungameid)\/\d+\/?$/.test(value);
	return (
		url.protocol === 'com.epicgames.launcher:' && url.host === 'apps' && url.searchParams.get('action') === 'launch'
	);
}

export function validCustomPlatform(key: string, platform: GamePlatformInstance) {
	if (!platform || platform.default || platform.key !== key || !key || Object.hasOwn(DefaultGamePlatforms, key))
		return false;
	if (key === '__proto__' || typeof platform.runPath !== 'string') return false;
	if (platform.launchType === PlatformRunType.URI) return isGameUri(platform.runPath);
	const args = platform.execute;
	if (platform.launchType !== PlatformRunType.EXE || !Array.isArray(args) || !args[0]) return false;
	if (!args.every((value) => typeof value === 'string' && !/[\r\n\0]/.test(value))) return false;
	if (!path.isAbsolute(platform.runPath) || path.basename(args[0]) !== args[0]) return false;
	if (process.platform !== 'win32') return true;
	return /^[a-z]:[\\/]/i.test(platform.runPath) && path.extname(args[0]).toLowerCase() === '.exe';
}

export function commandDescription(platform: GamePlatformInstance) {
	return JSON.stringify([path.join(platform.runPath, platform.execute[0]), ...platform.execute.slice(1)]);
}
