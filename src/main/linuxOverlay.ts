import type { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';

type Overlay = Pick<BrowserWindow, 'hide' | 'showInactive' | 'isDestroyed' | 'isVisible'> & EventEmitter;

export function trackLinuxOverlay(events: EventEmitter, overlay: Overlay) {
	let suspended = false;
	function blur() {
		if (overlay.isDestroyed() || !overlay.isVisible()) return;
		suspended = true;
		overlay.hide();
	}
	function focus() {
		if (!suspended || overlay.isDestroyed()) return;
		suspended = false;
		if (!overlay.isVisible()) overlay.showInactive();
	}
	function reset() {
		suspended = false;
	}
	events.on('blur', blur);
	events.on('focus', focus);
	events.on('detach', reset);
	events.on('attach', reset);
	overlay.once('closed', () => {
		events.off('blur', blur);
		events.off('focus', focus);
		events.off('detach', reset);
		events.off('attach', reset);
	});
	return (editing: boolean) => {
		if (!suspended || overlay.isDestroyed()) return;
		if (editing) overlay.showInactive();
		else if (overlay.isVisible()) overlay.hide();
	};
}
