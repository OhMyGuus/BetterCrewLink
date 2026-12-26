import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
	main: {
		plugins: [externalizeDepsPlugin()],
		build: {
			rollupOptions: {
				// Dev-only dependency: never bundled, and absent from packaged builds.
				external: ['electron-devtools-installer'],
				input: {
					index: resolve(__dirname, 'src/main/index.ts'),
				},
			},
		},
	},
	preload: {
		plugins: [externalizeDepsPlugin()],
		build: {
			rollupOptions: {
				output: { format: 'cjs', entryFileNames: '[name].cjs' },
				input: {
					index: resolve(__dirname, 'src/preload/index.ts'),
				},
			},
		},
	},
	renderer: {
		resolve: {
			alias: {
				'@': resolve(__dirname, 'src'),
				path: 'path-browserify',
				buffer: 'buffer',
				process: 'process',
				events: 'events',
			},
		},
		define: {
			global: 'globalThis',
		},
		plugins: [
			react(),
			{
				name: 'renderer-content-policy',
				apply: 'build',
				transformIndexHtml: () => [
					{
						tag: 'meta',
						injectTo: 'head-prepend',
						attrs: {
							'http-equiv': 'Content-Security-Policy',
							content:
								"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' app: http: https: ws: wss:; img-src 'self' data: static: generate: https://cdn.jsdelivr.net; font-src 'self' data:; media-src 'self' app: blob: data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'",
						},
					},
				],
			},
		],
	},
});
