import console from 'node:console';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const mobile = resolve(root, process.env.BCL_MOBILE_REPO ?? '../BCL-Mobile');
const server = resolve(root, process.env.BCL_SERVER_REPO ?? '../BCL-Server');
const update = process.argv.includes('--write');
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

function sync(source, target) {
	const content = read(resolve(root, source)).replaceAll("from '../../common/", "from '../common/");
	if (update) {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	} else if (read(target) !== content) {
		console.error('Protocol mismatch in ' + target);
		process.exitCode = 1;
	}
}

for (const file of ['events.ts', 'peerSignal.ts', 'mobileFrame.ts']) {
	const source = 'src/common/protocol/' + file;
	sync(source, resolve(server, 'src/protocol', file));
	sync(source, resolve(mobile, 'src/app/common/protocol', file));
}
sync('src/renderer/lib/PeerConnection.ts', resolve(mobile, 'src/app/lib/PeerConnection.ts'));
for (const file of ['AmongusMap.ts', 'ColliderMap.ts', 'serverBook.ts', 'serverProbe.ts']) {
	sync('src/common/' + file, resolve(mobile, 'src/app/common', file));
}
sync('src/common/readLobbySettings.ts', resolve(mobile, 'src/app/common/readLobbySettings.ts'));
sync('src/common/voiceRules.ts', resolve(mobile, 'src/app/common/voiceRules.ts'));
for (const file of ['voicePhase.ts', 'voiceRange.ts', 'spatialAudio.ts', 'listening.ts', 'voiceEffects.ts']) {
	sync('src/renderer/voice/' + file, resolve(mobile, 'src/app/voice', file));
}
