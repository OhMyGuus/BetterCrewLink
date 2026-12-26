import { ipcMain, safeStorage } from 'electron';
import Store from 'electron-store';
import { IceBook, iceServers, validBook } from '../common/iceProfiles';
import { IpcHandlerMessages, IpcRendererMessages } from '../common/ipc-messages';
import { discoverServer } from './srvDiscovery';

type StoredProfiles = string | IceBook;

async function readBook(data?: StoredProfiles): Promise<IceBook> {
	if (!data) return { selected: '', profiles: [] };
	const book =
		typeof data === 'string'
			? JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(data, 'base64'))).result)
			: data;
	if (!validBook(book)) throw new Error('Invalid ICE profiles');
	return book;
}

async function protect(book: IceBook): Promise<StoredProfiles> {
	if (!book.profiles.some((p) => p.credential)) return book;
	if (
		!(await safeStorage.isAsyncEncryptionAvailable()) ||
		(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
	)
		throw new Error('Secure storage unavailable');
	return (await safeStorage.encryptStringAsync(JSON.stringify(book))).toString('base64');
}

export function registerNetworkSettings(binding?: { active(): string; retain(names: Set<string>): void }) {
	const store = new Store<{ book: StoredProfiles }>({ name: 'ice-profiles' });
	const notify = () => global.mainWindow?.webContents.send(IpcRendererMessages.ICE_CHANGED);
	let revision = 0;
	ipcMain.on('settings:clear', () => {
		revision++;
		if (!store.has('book')) return;
		store.clear();
		notify();
	});
	ipcMain.handle(IpcHandlerMessages.DISCOVER_SERVER, async (event, url: string) => {
		if (event.sender !== global.settingsWindow?.webContents) return null;
		try {
			return await discoverServer(url);
		} catch {
			return null;
		}
	});
	ipcMain.handle(IpcHandlerMessages.ICE_PROFILE_NAMES, async (event) => {
		if (event.sender !== global.settingsWindow?.webContents) return null;
		const book = await readBook(store.get('book'));
		return book.profiles.map((profile) => profile.name);
	});
	ipcMain.handle(IpcHandlerMessages.ICE_PROFILES, async (event, book?: IceBook) => {
		if (event.sender !== global.settingsWindow?.webContents) return null;
		if (book === undefined) return readBook(store.get('book'));
		if (!validBook(book)) return false;
		const token = ++revision;
		const sealed = await protect(book);
		if (token !== revision) return false;
		store.set('book', sealed);
		binding?.retain(new Set(book.profiles.map((profile) => profile.name)));
		notify();
		return true;
	});
	ipcMain.handle(IpcHandlerMessages.ACTIVE_ICE, async (event) => {
		if (event.sender !== global.mainWindow?.webContents) return;
		const book = await readBook(store.get('book'));
		const name = binding?.active() || book.selected;
		const selected = book.profiles.find((p) => p.name === name);
		return selected ? iceServers(selected) : undefined;
	});
}
