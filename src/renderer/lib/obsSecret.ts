const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const length = 9;
const threshold = Math.floor(256 / alphabet.length) * alphabet.length;

export function createObsSecret(): string {
	const bytes = new Uint8Array(length);
	let secret = '';
	while (secret.length < length) {
		crypto.getRandomValues(bytes);
		for (const byte of bytes) {
			if (byte < threshold) secret += alphabet[byte % alphabet.length];
			if (secret.length === length) break;
		}
	}
	return secret;
}
