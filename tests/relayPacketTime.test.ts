import { expect, it } from 'vitest';
import { preferLongOpusPackets } from '../src/renderer/lib/PeerConnection';

const audio = 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n';
const data = 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=sctp-port:5000\r\n';

it('adds one packet time only to the active Opus section', () => {
	const session = 'v=0\r\n';
	const result = preferLongOpusPackets(session + audio + data);
	expect(result).toBe(session + audio + 'a=ptime:40\r\n' + data);
	expect(preferLongOpusPackets(result)).toBe(result);
});

it.each([
	audio + 'a=ptime:20\r\n',
	audio + 'a=maxptime:20\r\n',
	audio + 'a=inactive\r\n',
	audio.replace('audio 9', 'audio 0'),
	audio.replace('opus/48000/2', 'PCMU/8000'),
	data,
])('leaves constrained or non-Opus media intact (%s)', (section) => {
	expect(preferLongOpusPackets(section)).toBe(section);
});
