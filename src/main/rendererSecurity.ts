import type { IpcMainEvent, IpcMainInvokeEvent, Session, WebContents } from 'electron';
import { hatCollection } from '../common/externalLinks';

const documents = new WeakMap<WebContents, string>();

function documentPath(url: string) {
	const parsed = URL.parse(url);
	if (!parsed) return;
	parsed.hash = '';
	parsed.search = '';
	return parsed.href;
}

export function lockRenderer(contents: WebContents, entry: URL) {
	documents.set(contents, documentPath(entry.href));
	contents.setWindowOpenHandler(() => ({ action: 'deny' }));
	contents.on('will-frame-navigate', (event) => event.preventDefault());
	contents.on('will-redirect', (event) => event.preventDefault());
	contents.on('will-attach-webview', (event) => event.preventDefault());
}

function trustedDocument(contents: WebContents | null, requestingUrl?: string) {
	if (!contents || contents.isDestroyed()) return false;
	const expected = documents.get(contents);
	return (
		!!expected &&
		documentPath(contents.getURL()) === expected &&
		(requestingUrl === undefined || documentPath(requestingUrl) === expected)
	);
}

export function trustedSender(event: IpcMainEvent | IpcMainInvokeEvent) {
	return trustedDocument(event.sender) && event.senderFrame === event.sender.mainFrame;
}

function permitted(
	contents: WebContents | null,
	permission: string,
	details: Electron.PermissionRequest | Electron.PermissionCheckHandlerHandlerDetails
) {
	if (!details.isMainFrame || !trustedDocument(contents, details.requestingUrl)) return false;
	const settings = contents === global.settingsWindow?.webContents;
	if (permission === 'clipboard-sanitized-write') return settings;
	if (!settings && contents !== global.mainWindow?.webContents) return false;
	if (permission === 'speaker-selection') return true;
	if (permission !== 'media') return false;
	if ('mediaType' in details) return details.mediaType === 'audio';
	return (
		'mediaTypes' in details &&
		Array.isArray(details.mediaTypes) &&
		details.mediaTypes.length === 1 &&
		details.mediaTypes[0] === 'audio'
	);
}

export function restrictPermissions(session: Session) {
	session.setPermissionCheckHandler((contents, permission, _origin, details) =>
		permitted(contents, permission, details)
	);
	session.setPermissionRequestHandler((contents, permission, callback, details) =>
		callback(permitted(contents, permission, details))
	);
}

export function getHatRequest(request: URL, colorCount: number) {
	if (request.host || request.pathname !== '/hat') return;
	const image = URL.parse(request.searchParams.get('url') ?? '');
	const rawColor = request.searchParams.get('color');
	if (!image?.href.startsWith(hatCollection) || image.search || image.hash || !image.pathname.endsWith('.png')) return;
	if (!rawColor || !/^\d+$/.test(rawColor) || Number(rawColor) >= colorCount) return;
	return { image, color: Number(rawColor) };
}
