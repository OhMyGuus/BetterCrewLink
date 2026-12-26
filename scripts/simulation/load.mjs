import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';

function cpuTimes() {
	let idle = 0,
		total = 0;
	for (const { times } of cpus()) {
		idle += times.idle;
		total += times.idle + times.user + times.nice + times.sys + times.irq;
	}
	return { idle, total };
}

/** Measures the whole machine and the local signaling/relay process over one stage. */
export function measureLoad(relay) {
	const start = cpuTimes();
	const cpu = process.cpuUsage();
	const began = performance.now();
	const sample = relay?.sampleWorkers();
	return () => {
		const end = cpuTimes();
		const { user, system } = process.cpuUsage(cpu);
		const elapsedMs = performance.now() - began;
		return {
			machinePct:
				end.total > start.total ? Math.round(100 * (1 - (end.idle - start.idle) / (end.total - start.total))) : null,
			serverCores: Number(((user + system) / 1000 / elapsedMs).toFixed(2)),
			workerPct: sample?.().map((n) => Math.round(n * 100)),
		};
	};
}
