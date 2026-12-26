import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { build } from 'vite';
import { exercise, simulationTimeoutMs } from './exercise.mjs';
import { measureLoad } from './load.mjs';
import { planInstances } from './instances.mjs';

const { values } = parseArgs({
	options: {
		lobbies: { type: 'string', default: '3' },
		players: { type: 'string', default: '5' },
		'join-ms': { type: 'string', default: '1200' },
		'reconnect-rounds': { type: 'string', default: '1' },
		'players-per-instance': { type: 'string' },
		'relay-workers': { type: 'string' },
		'relay-ptime': { type: 'string' },
		disguise: { type: 'boolean', default: false },
		relay: { type: 'boolean', default: false },
	},
});
const lobbies = Number(values.lobbies),
	players = Number(values.players);
const relayPacketTimeMs = values['relay-ptime'] === undefined ? undefined : Number(values['relay-ptime']);
assert(
	relayPacketTimeMs === undefined || (values.relay && [20, 40].includes(relayPacketTimeMs)),
	'Expected --relay with a packet time of 20 or 40 ms'
);
const joinMs = Number(values['join-ms']);
const rounds = Number(values['reconnect-rounds']);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds < players, 'Expected one round per non-host player at most');
assert(Number.isInteger(joinMs) && joinMs >= 0 && joinMs <= 3000, 'Expected a join interval of 0 to 3000 ms');
assert(Number.isInteger(lobbies) && lobbies >= 2 && lobbies <= 4, 'Expected 2 to 4 lobbies');
assert(Number.isInteger(players) && players >= 2 && players <= 15, 'Expected 2 to 15 players per lobby');
const plan = planInstances(
	lobbies,
	players,
	values['players-per-instance'] === undefined ? undefined : Number(values['players-per-instance'])
);
const here = fileURLToPath(new URL('.', import.meta.url));
const serverRoot = resolve(process.env.BCL_SERVER_REPO ?? '../BCL-Server');
const serverRequire = createRequire(join(serverRoot, 'package.json'));
const { createSignalingServer } = serverRequire('./dist/signaling.js');
const loopback = '127.0.0.1';

const streamsPerWorker = 140;
const workerCount = Number(
	values['relay-workers'] ?? Math.ceil((lobbies * players * (players - 1)) / streamsPerWorker)
);
assert(Number.isInteger(workerCount) && workerCount >= 1 && workerCount <= 6, 'Expected 1 to 6 local TURN workers');
assert(values.relay || values['relay-workers'] === undefined, '--relay-workers requires --relay');

async function localRelay() {
	const { startRelayPool } = serverRequire('./dist/relayPool.js');
	const listeningPort = 38175;
	return startRelayPool(
		{
			listeningPort,
			additionalListeningPorts: Array.from({ length: workerCount - 1 }, (_, i) => listeningPort + i + 1),
			listeningIps: [loopback],
			relayIps: [loopback],
			externalIps: null,
			minPort: 42000,
			maxPort: 44400,
			debugLevel: 'ERROR',
			defaultUsername: 'simulation',
			defaultPassword: randomUUID(),
		},
		loopback
	);
}

function openInstance(directory, options, group) {
	const profile = 'profile-' + group.room + '-' + group.first;
	const proc = spawn(electron, ['--user-data-dir=' + join(directory, profile), join(here, 'windows.cjs')], {
		windowsHide: true,
		stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
		env: { ...process.env, BCL_SIMULATION: JSON.stringify({ ...options, ...group }) },
	});
	let pending;
	const watchdog = setTimeout(() => proc.kill(), simulationTimeoutMs(rounds)).unref();
	const closed = once(proc, 'exit')
		.finally(() => clearTimeout(watchdog))
		.then(([code, signal]) => {
			pending?.reject(new Error(profile + ' exited: ' + (signal ?? code)));
			return code;
		});
	proc.on('message', (message) => {
		pending.resolve(message);
		pending = undefined;
	});
	function receive() {
		assert.ok(!pending, 'Overlapping simulation calls');
		return new Promise((resolve, reject) => {
			pending = { resolve, reject };
		});
	}
	return {
		count: group.count,
		ready: receive(),
		call(method, indexes) {
			assert.ok(proc.connected, profile + ' is offline');
			const result = receive();
			proc.send({ method, indexes });
			return result;
		},
		async close() {
			if (proc.connected) proc.disconnect();
			return closed;
		},
	};
}

async function simulate(directory) {
	await build({
		configFile: false,
		cacheDir: join(directory, 'vite'),
		logLevel: 'warn',
		define: { 'process.env.NODE_ENV': '"production"' },
		build: {
			outDir: join(directory, 'app'),
			emptyOutDir: false,
			lib: {
				entry: join(here, 'participant.mjs'),
				formats: ['iife'],
				name: 'participant',
				fileName: () => 'participant.js',
			},
		},
	});
	const page = join(directory, 'app', 'index.html');
	await writeFile(
		page,
		'<!doctype html><script>window.electron={ipcRenderer:{}}</script><script src="participant.js"></script>'
	);
	const http = createServer();
	const relay = values.relay ? await localRelay() : undefined;
	const service = createSignalingServer(
		http,
		{ forceRelayOnly: values.relay, relayPacketTimeMs, iceServers: [] },
		relay
	);
	const lag = monitorEventLoopDelay({ resolution: 20 });
	lag.enable();
	try {
		http.listen(0, loopback);
		await once(http, 'listening');
		const url = 'http://' + loopback + ':' + http.address().port;
		const options = {
			url,
			page,
			lobbies,
			players,
			relay: values.relay,
			disguise: values.disguise,
			relayPacketTimeMs,
			joinMs,
			rounds,
		};
		const instances = plan.map((group) => openInstance(directory, options, group));
		try {
			await exercise(instances, options, relay);
		} finally {
			const codes = await Promise.all(instances.map((instance) => instance.close()));
			assert.ok(
				codes.every((code) => code === 0),
				'Electron room failed'
			);
		}
		for (let i = 0; i < 50 && service.io.engine.clientsCount; i++) await delay(50);
		assert.equal(service.lobbyCount, 0);
		assert.equal(service.io.engine.clientsCount, 0);
		console.log('Server released all lobbies and connections.');
	} finally {
		lag.disable();
		console.log({ maxServerDelayMs: Math.round(lag.max / 1e6) });
		await service.io.close();
		if (relay) {
			console.log({ relayUtilization: relay.utilization().map((x) => Number(x.toFixed(3))) });
			await relay.stop();
		}
	}
}

const sampleBaseline = measureLoad();
const baselineMs = 2500;
await delay(baselineMs);
console.log({ beforeLaunchCpuPct: sampleBaseline().machinePct, baselineMs });
const directory = await mkdtemp(join(tmpdir(), 'bcl-simulation-'));
try {
	await simulate(directory);
} finally {
	await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
