import { EventEmitter } from 'node:events';
import type { Session, WebContents, IpcMainEvent } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import { hatCollection } from '../src/common/externalLinks';
import { getHatRequest, lockRenderer, restrictPermissions, trustedSender } from '../src/main/rendererSecurity';

const entry = new URL('file:///bcl/renderer/index.html');
function renderer() {
	const contents = Object.assign(new EventEmitter(), {
		isDestroyed: () => false,
		mainFrame: {},
		getURL: () => entry.href + '?view=app',
		setWindowOpenHandler: vi.fn(),
	});
	lockRenderer(contents as unknown as WebContents, entry);
	return contents;
}

afterEach(() => vi.unstubAllGlobals());

it('blocks frame navigation, redirects, embedded views and new windows', () => {
	const contents = renderer();
	const preventDefault = vi.fn();
	for (const event of ['will-frame-navigate', 'will-redirect', 'will-attach-webview'])
		contents.emit(event, { preventDefault });
	expect(preventDefault).toHaveBeenCalledTimes(3);
	expect(contents.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: 'deny' });
});

it('accepts IPC only from the registered document and its main frame', () => {
	const sender = renderer();
	const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainEvent;
	expect(trustedSender(event)).toBe(true);
	expect(trustedSender({ ...event, senderFrame: null })).toBe(false);
	sender.getURL = () => 'file:///other/index.html';
	expect(trustedSender(event)).toBe(false);
});

it('limits media checks and requests to audio in local voice and settings views', () => {
	const main = renderer();
	const settings = renderer();
	vi.stubGlobal('mainWindow', { webContents: main });
	vi.stubGlobal('settingsWindow', { webContents: settings });
	const setPermissionCheckHandler = vi.fn(),
		setPermissionRequestHandler = vi.fn();
	restrictPermissions({ setPermissionCheckHandler, setPermissionRequestHandler } as unknown as Session);
	const check = setPermissionCheckHandler.mock.calls[0][0];
	const request = setPermissionRequestHandler.mock.calls[0][0];
	const details = { isMainFrame: true, requestingUrl: entry.href };
	const callback = vi.fn();
	for (const contents of [main, settings]) {
		expect(check(contents, 'media', '', { ...details, mediaType: 'audio' })).toBe(true);
		expect(check(contents, 'media', '', { ...details, mediaType: 'video' })).toBe(false);
		request(contents, 'media', callback, { ...details, mediaTypes: ['audio'] });
		expect(callback).toHaveBeenLastCalledWith(true);
		request(contents, 'media', callback, { ...details, mediaTypes: ['audio', 'video'] });
		expect(callback).toHaveBeenLastCalledWith(false);
		expect(check(contents, 'clipboard-read', '', details)).toBe(false);
	}
	expect(check(settings, 'clipboard-sanitized-write', '', details)).toBe(true);
	expect(check(main, 'clipboard-sanitized-write', '', details)).toBe(false);
	for (const contents of [null, renderer()])
		expect(check(contents, 'media', '', { ...details, mediaType: 'audio' })).toBe(false);
	expect(check(main, 'media', '', { ...details, mediaType: 'audio', isMainFrame: false })).toBe(false);
	expect(check(main, 'media', '', { ...details, mediaType: 'audio', requestingUrl: 'https://example.org/' })).toBe(
		false
	);
});

it('accepts only configured hat images with valid player colors', () => {
	const hat = (path: string, color: number) =>
		getHatRequest(new URL(`generate:///hat?url=${encodeURIComponent(path)}&color=${color}`), 18);
	expect(hat(hatCollection + 'NONE/blue.png', 17)?.color).toBe(17);
	expect(hat(hatCollection + 'MOD/hat.png', 0)?.color).toBe(0);
	expect(hat(hatCollection + 'MOD/hat.png', 18)).toBeUndefined();
	expect(hat('https://example.org/hat.png', 1)).toBeUndefined();
});
