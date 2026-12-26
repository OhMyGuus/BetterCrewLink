import type { MeetingLayout } from './meetingLayout';
import { GamePlatform } from './GamePlatform';
import type { VoiceServer } from './serverBook';
import type { VoiceRules } from './voiceRules';

export interface ISettings {
	alwaysOnTop: boolean;
	language: string;
	microphone: string;
	speaker: string;
	pushToTalkMode: number;
	serverURL: string;
	voiceServers?: VoiceServer[];
	pushToTalkShortcut: string;
	deafenShortcut: string;
	muteShortcut: string;
	impostorRadioShortcut: string;
	focusShortcut: string;
	ghostChatShortcut: string;
	livingChatShortcut: string;
	hideCode: boolean;
	natFix: boolean;
	compactOverlay: boolean;
	overlayPosition: string;
	overlayPoint: { x: number; y: number };
	enableOverlay: boolean;
	meetingOverlay: boolean;
	meetingLayout: MeetingLayout;

	myLobbySettings: ILobbySettings;
	ghostVolumeAsImpostor: number;
	crewVolumeAsGhost: number;
	masterVolume: number;
	microphoneGain: number;
	microphoneGainEnabled: boolean;
	micSensitivity: number;
	micSensitivityEnabled: boolean;
	mobileHost: boolean;
	hardware_acceleration: boolean;
	echoCancellation: boolean;
	muteCueSounds: boolean;
	noiseSuppression: boolean;
	autoGainControl: boolean;
	oldSampleDebug: boolean;

	enableSpatialAudio: boolean;
	oldSampleDebug: boolean;
	playerConfigs: playerConfigs;
	obsOverlay: boolean;
	obsSecret: string | undefined;

	launchPlatform: GamePlatform | string;
	customPlatforms: GamePlatformMap;
}

export interface ILobbySettings extends VoiceRules {
	maxDistance: number;
	visionHearing: boolean;
	visionMultiplier: number;
	haunting: boolean;
	hearImpostorsInVents: boolean;
	impostersHearImpostersInvent: boolean;
	impostorRadioEnabled: boolean;
	impostorRadioPrivate: boolean;
	commsSabotage: boolean;
	deadOnly: boolean;
	meetingGhostOnly: boolean;
	ghostsCanTalkIngame: boolean;
	gracePeriod: number;
	voiceDisguise: number;
	hearThroughCameras: boolean;
	wallsBlockAudio: boolean;
	muffleClosedDoors: boolean;
	globalGhostVoice: boolean;
	externalVoiceChat: boolean;
	publicLobby_on: boolean;
	publicLobby_title: string;
	publicLobby_language: string;
}

export interface SocketConfig {
	volume: number;
	isMuted: boolean;
}

export interface StoredPlayerConfig extends SocketConfig {
	index: number;
}

export interface playerConfigs {
	[playerConfigId: number]: StoredPlayerConfig;
}
