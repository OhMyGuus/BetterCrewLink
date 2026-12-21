import { GamePlatform } from './GamePlatform';

export interface ISettings {
	alwaysOnTop: boolean;
	language: string;
	microphone: string;
	speaker: string;
	pushToTalkMode: number;
	serverURL: string;
	pushToTalkShortcut: string;
	deafenShortcut: string;
	muteShortcut: string;
	impostorRadioShortcut: string;
	hideCode: boolean;
	natFix: boolean;
	compactOverlay: boolean;
	overlayPosition: string;
	enableOverlay: boolean;
	meetingOverlay: boolean;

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

export interface ILobbySettings {
	maxDistance: number;
	visionHearing: boolean;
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
	hearThroughCameras: boolean;
	wallsBlockAudio: boolean;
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
