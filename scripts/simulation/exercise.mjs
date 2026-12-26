import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { connectInstances } from './instances.mjs';
import { checkTraffic, checkContinuity, checkSources } from './traffic.mjs';
import { checkRoster, summarize } from './roster.mjs';
import { measureLoad } from './load.mjs';

const maxWaitMs = 60000;
const observationMs = 2000;

export function simulationTimeoutMs(rounds) {
	const startupAllowanceMs = 60000;
	const stages = 2 + rounds;
	return startupAllowanceMs + stages * maxWaitMs;
}

export async function exercise(
	instances,
	{ lobbies, players, relay, disguise, relayPacketTimeMs, joinMs, rounds },
	pool
) {
	const total = lobbies * players;
	const streams = total * (players - 1);
	const { all, invoke } = connectInstances(instances);
	const processes = new Set((await Promise.all(instances.map((instance) => instance.ready))).flat()).size;
	assert.equal(processes, total);
	console.log({ lobbies, players, relay, disguise, relayPacketTimeMs, joinMs, processes, instances: instances.length });
	const expected = Array(total).fill(0);
	let previous = [];
	let previousStreams = new Map();
	async function stage(name, reset) {
		for (const index of reset) expected[index]++;
		const began = Date.now();
		const readLoad = measureLoad(pool);
		if (!reset.length) {
			for (let i = 0; i < players; i++) {
				if (i && joinMs) await delay(joinMs);
				await Promise.all(Array.from({ length: lobbies }, (_, room) => invoke(room * players + i, 'start')));
			}
		}
		const start = Date.now();
		const progressIntervalMs = 5000;
		let nextProgress = start + progressIntervalMs;
		if (reset.length) await Promise.all(reset.map((i) => invoke(i, 'interrupt')));
		let reports;
		let baseline, measuredAt, lastTraffic, rosterMs, connectedMs, routedMs, tonesMs, duringRecovery;
		do {
			await delay(300);
			reports = await all('report');
			if (reports.some((report, i) => report.disconnects.length > expected[i]))
				console.error(summarize(reports, players));
			const { ids, roster, connected } = checkRoster(reports, players, expected, reset, previous);
			const elapsedMs = Date.now() - began;
			if (roster) rosterMs ??= elapsedMs;
			if (connected) connectedMs ??= elapsedMs;
			const routed = connected && reports.every((r) => r.routed);
			if (routed) routedMs ??= elapsedMs;
			const audible = connected && reports.every((r) => r.active === players - 1);
			if (audible) tonesMs ??= elapsedMs;
			const complete = routed && audible;
			if (!complete && Date.now() >= nextProgress) {
				console.log(
					JSON.stringify({
						waitingFor: name,
						elapsedMs,
						rosterMs,
						routedMs,
						connectedMs,
						rooms: summarize(reports, players),
					})
				);
				nextProgress = Date.now() + progressIntervalMs;
			}
			if (complete && (!baseline || Date.now() - measuredAt >= observationMs)) {
				const routes = (await all('routes')).flat();
				if (!checkSources(routes)) {
					baseline = undefined;
					continue;
				}
				const { current, passed, ...traffic } = checkTraffic(baseline, routes, streams, relay);
				lastTraffic = traffic;
				if (!passed) {
					if (reset.length && current) {
						const { received, lost, advancing } = checkTraffic(previousStreams, routes, streams, relay);
						duringRecovery = { received, lost, advancing };
					}
					baseline = current;
					measuredAt = Date.now();
					continue;
				}
				checkContinuity(previousStreams, current, ids);
				previousStreams = current;
				console.log(
					JSON.stringify({
						stage: name,
						streams,
						rosterMs,
						connectedMs,
						routedMs,
						tonesMs,
						ms: measuredAt - began,
						duringRecovery,
						observedMs: Date.now() - measuredAt,
						...traffic,
						load: readLoad(),
						disconnected: reset.length,
						rooms: summarize(reports, players),
					})
				);
				previous = ids;
				return;
			}
		} while (Date.now() - start < maxWaitMs);
		if (lastTraffic) console.error(lastTraffic);
		console.error({ rosterMs, connectedMs, routedMs, tonesMs, load: readLoad() });
		console.error(summarize(reports, players));
		throw new Error('Timed out during ' + name);
	}
	await stage('join', []);
	await stage('one host reconnects', [0]);
	for (let round = 1; round <= rounds; round++) {
		await stage(
			'one player per lobby reconnects' + (rounds === 1 ? '' : ' ' + round),
			Array.from({ length: lobbies }, (_, room) => (room + 1) * players - round)
		);
	}
	assert.ok(
		(await all('stop')).every((count) => count === 0),
		'Leaked audio streams'
	);
}
