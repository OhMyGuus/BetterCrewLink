import { io, type Socket } from 'socket.io-client';
import { type ClientEvents, type ServerEvents, signalingVersion } from './protocol/events';
import { protocolVersion } from './protocol/mobileFrame';
import { serverOrigin } from './serverBook';

export type ProbeResult = 'online' | 'legacy' | 'incompatible' | 'offline';
const connectTimeoutMs = 6000;
const replyTimeoutMs = 2500;

/** Check signaling without joining a room or publishing player details. */
export function probeServer(value: string, signal: AbortSignal): Promise<ProbeResult> {
	const origin = serverOrigin(value);
	if (!origin || signal.aborted) return Promise.resolve('offline');
	return new Promise((resolve) => {
		let socket: Socket<ServerEvents, ClientEvents>;
		let timer: ReturnType<typeof setTimeout>;
		const cancel = () => finish('offline');
		function finish(result: ProbeResult) {
			clearTimeout(timer);
			signal.removeEventListener('abort', cancel);
			socket?.removeAllListeners();
			socket?.disconnect();
			resolve(result);
		}
		try {
			socket = io(origin, {
				transports: ['websocket'],
				forceNew: true,
				reconnection: false,
				autoConnect: false,
				auth: { capabilitiesOnly: true },
			});
			timer = setTimeout(cancel, connectTimeoutMs);
			signal.addEventListener('abort', cancel, { once: true });
			socket.once('connect_error', cancel);
			socket.once('disconnect', cancel);
			socket.once('connect', () => {
				clearTimeout(timer);
				timer = setTimeout(() => finish('legacy'), replyTimeoutMs);
				socket.emit('voice_capabilities', (reply) => {
					finish(
						reply?.signaling === signalingVersion && reply.mobileFrame === protocolVersion ? 'online' : 'incompatible'
					);
				});
			});
			socket.connect();
		} catch {
			cancel();
		}
	});
}
