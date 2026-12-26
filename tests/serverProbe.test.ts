import { EventEmitter } from 'node:events';
import { it, vi, beforeEach, afterEach, expect } from 'vitest';
import { io } from 'socket.io-client';
import { probeServer } from '../src/common/serverProbe';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));
const socket = Object.assign(new EventEmitter(), { connect: vi.fn(), disconnect: vi.fn() });
const controller = () => new AbortController();
const url = 'https://voice.example';

beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
});
afterEach(() => {
	expect(vi.getTimerCount()).toBe(0);
	expect(socket.eventNames()).toEqual([]);
	vi.clearAllMocks();
	vi.useRealTimers();
});

it.each([
	[{ signaling: 1, mobileFrame: 1 }, 'online'],
	[{ signaling: 2, mobileFrame: 1 }, 'incompatible'],
	[{ signaling: 1, mobileFrame: 2 }, 'incompatible'],
	[null, 'incompatible'],
])('checks both protocol versions against %j', async (reply, result) => {
	const response = probeServer(url, controller().signal);
	expect(io).toHaveBeenCalledWith(
		url,
		expect.objectContaining({ auth: { capabilitiesOnly: true }, forceNew: true, reconnection: false })
	);
	socket.once('voice_capabilities', (ack) => ack(reply));
	socket.emit('connect');
	expect(await response).toBe(result);
	expect(socket.disconnect).toHaveBeenCalledTimes(1);
});

it('distinguishes no response after connection from an unreachable host', async () => {
	const legacy = probeServer(url, controller().signal);
	socket.emit('connect');
	vi.runAllTimers();
	expect(await legacy).toBe('legacy');
	const offline = probeServer(url, controller().signal);
	vi.runAllTimers();
	expect(await offline).toBe('offline');
});

it('cancels a pending check and never connects to invalid targets', async () => {
	const abort = controller();
	const pending = probeServer(url, abort.signal);
	abort.abort();
	expect(await pending).toBe('offline');
	expect(await probeServer('http://u@voice.example', controller().signal)).toBe('offline');
	expect(await probeServer(url, abort.signal)).toBe('offline');
	expect(io).toHaveBeenCalledTimes(1);
});
