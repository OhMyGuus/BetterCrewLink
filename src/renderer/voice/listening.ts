import { GameState, type Player } from '../../common/AmongUsState';

export type ListeningMode = 'all' | 'living' | 'ghosts';

export function canFilterVoices(phase: GameState, listener?: Pick<Player, 'isDead' | 'disconnected'>): boolean {
	return !!listener?.isDead && !listener.disconnected && (phase === GameState.TASKS || phase === GameState.DISCUSSION);
}

export function nextListeningMode(mode: ListeningMode): ListeningMode {
	return mode === 'all' ? 'living' : mode === 'living' ? 'ghosts' : 'all';
}

/** A local filter can only remove voices from the host-authorized mix. */
export function filteredOut(mode: ListeningMode, speaker: Pick<Player, 'isDead'>): boolean {
	return mode !== 'all' && speaker.isDead !== (mode === 'ghosts');
}
