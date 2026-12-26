import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { trackLinuxOverlay } from '../src/main/linuxOverlay';
import { registerOverlayPlacement } from '../src/main/overlayPlacement';

const handle = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ ipcMain: { handle } }));

function setup(visible = true) {
	const events = new EventEmitter();
	const overlay = Object.assign(new EventEmitter(), {
		isVisible: () => visible,
		isDestroyed: () => false,
		hide: vi.fn(() => {
			visible = false;
			overlay.emit('hide');
		}),
		showInactive: vi.fn(() => {
			visible = true;
		}),
		webContents: { send: vi.fn() },
		setIgnoreMouseEvents: vi.fn(),
	});
	const place = trackLinuxOverlay(events, overlay);
	return { events, overlay, place };
}

it('hides during repeated Alt-Tab events and restores once without taking focus', () => {
	const { events, overlay } = setup();
	events.emit('blur');
	events.emit('blur');
	expect(overlay.isVisible()).toBe(false);
	events.emit('focus');
	events.emit('focus');
	expect(overlay.showInactive).toHaveBeenCalledTimes(1);
	overlay.emit('closed');
	expect(events.eventNames()).toEqual([]);
});

it.each([true, false])('does not restore detached or hidden overlays (visible=%s)', (visible) => {
	const { events, overlay, place } = setup(visible);
	events.emit('blur');
	if (visible) events.emit('detach');
	place(true);
	events.emit('focus');
	expect(overlay.showInactive).not.toHaveBeenCalled();
});

it.each([true, false])('temporarily displays suspended overlays while placing (refocused=%s)', (refocus) => {
	const { events, overlay, place } = setup();
	const settings = setup().overlay;
	vi.stubGlobal('overlay', overlay);
	vi.stubGlobal('settingsWindow', settings);
	try {
		registerOverlayPlacement(place);
		const edit = handle.mock.lastCall![1];
		events.emit('blur');
		expect(edit({ sender: settings.webContents }, true)).toBe(true);
		expect(overlay.isVisible()).toBe(true);
		if (refocus) events.emit('focus');
		edit({ sender: overlay.webContents }, false);
		expect(overlay.isVisible()).toBe(refocus);
		expect(overlay.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
	} finally {
		vi.unstubAllGlobals();
	}
});
