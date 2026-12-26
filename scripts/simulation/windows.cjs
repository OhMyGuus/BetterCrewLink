const { app, BrowserWindow } = require('electron');
const { url, page, room, players, first, count, disguise } = JSON.parse(process.env.BCL_SIMULATION);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('allow-loopback-in-peer-connection');
app.disableHardwareAcceleration();

async function openPlayer(index) {
	const win = new BrowserWindow({
		show: false,
		webPreferences: {
			backgroundThrottling: false,
			partition: 'player' + index,
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
		},
	});
	win.webContents.setAudioMuted(true);
	await win.loadFile(page);
	const params = { url, room, index, players, disguise };
	await win.webContents.executeJavaScript('participant.prepare(' + JSON.stringify(params) + ')');
	return win;
}

async function run() {
	const windows = await Promise.all(Array.from({ length: count }, (_, index) => openPlayer(first + index)));
	const actions = new Set(['start', 'report', 'routes', 'interrupt', 'stop']);
	process.on('message', async ({ method, indexes }) => {
		try {
			if (!actions.has(method)) throw new Error('Unsupported simulation action');
			const results = await Promise.all(
				indexes.map((i) => windows[i].webContents.executeJavaScript('participant.' + method + '()'))
			);
			process.send(results);
		} catch (error) {
			console.error(error);
			app.exit(1);
		}
	});
	process.send(windows.map((win) => win.webContents.getOSProcessId()));
}
process.on('disconnect', () => app.exit(0));
app
	.whenReady()
	.then(run)
	.catch((error) => {
		console.error(error);
		app.exit(1);
	});
