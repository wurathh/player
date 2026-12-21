import type { createI18n } from "../i18n/index.js";
import type { WPlayerEventHandler, WPlayerEventName } from "../types/player.js";

export interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export interface NativeAudioTrack {
  enabled: boolean;
  id?: string;
  label?: string;
  language?: string;
}

export interface NativeAudioTrackList extends ArrayLike<NativeAudioTrack> {
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

export interface ConnectionInfo {
  saveData?: boolean;
  effectiveType?: string;
}

export interface NavigatorWithConnection extends Navigator {
  connection?: ConnectionInfo;
  mozConnection?: ConnectionInfo;
  webkitConnection?: ConnectionInfo;
}

export interface VideoWithPlatformFeatures extends HTMLVideoElement {
  audioTracks?: NativeAudioTrackList;
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
}

export type Translator = ReturnType<typeof createI18n>;
export type PlayerCleanup = () => void;

export type EventCapable = EventTarget & {
  addEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ) => void;
  removeEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: EventListenerOptions | boolean,
  ) => void;
};

export type PlayerEventRegistry = { [K in WPlayerEventName]: Set<WPlayerEventHandler<K>> };
export type ControlVisibilityKey =
  | "skip"
  | "volume"
  | "time"
  | "settings"
  | "fullscreen"
  | "pip"
  | "live";
export type ControlVisibilityBreakpoint = "base" | "sm" | "md" | "lg" | "xl";
export type PlayerMediaSessionAction =
  | "play"
  | "pause"
  | "seekbackward"
  | "seekforward"
  | "seekto";

export const HLS_NETWORK_RETRY_LIMIT = 3;
export const HLS_NETWORK_RETRY_DELAY_MS = 1000;
export const HLS_MEDIA_RECOVERY_LIMIT = 2;
export const HLS_MEDIA_RECOVERY_DELAY_MS = 1000;
export const STATE_SAVE_DEBOUNCE_MS = 250;
export const MEDIA_SESSION_ACTIONS: PlayerMediaSessionAction[] = [
  "play",
  "pause",
  "seekbackward",
  "seekforward",
  "seekto",
];
export const BROWSER_ONLY_ERROR_MESSAGE = "WPlayer can only be created in a browser environment";

export function createPlayerEventRegistry(): PlayerEventRegistry {
  return {
    ready: new Set(),
    play: new Set(),
    pause: new Set(),
    ended: new Set(),
    sourceChange: new Set(),
    metadataLoaded: new Set(),
    loadedData: new Set(),
    seeked: new Set(),
    rateChange: new Set(),
    timeUpdate: new Set(),
    enterFullscreen: new Set(),
    exitFullscreen: new Set(),
    enterPip: new Set(),
    exitPip: new Set(),
    volumeChange: new Set(),
    controlsHidden: new Set(),
    controlsShown: new Set(),
    captionsEnabled: new Set(),
    captionsDisabled: new Set(),
    subtitleChange: new Set(),
    audioTrackChange: new Set(),
    qualityChange: new Set(),
    speedChange: new Set(),
    error: new Set(),
  };
}
