import type { LocaleCode, LocaleInput } from "../i18n/locales/index.js";

export interface VideoSource {
  src: string;
  quality: number;
}

export type PlayerSource = string | VideoSource[];

export interface SubtitleTrack {
  src: string;
  srcLang: string;
  label: string;
  default?: boolean;
}

export interface AudioTrack {
  id: string;
  label: string;
  default?: boolean;
}

export interface Chapter {
  id: string;
  title: string;
  startTime: number;
  endTime: number;
}

export interface ThumbnailPreview {
  url: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
}

export type PlayerErrorCode =
  | "unknown"
  | "network_error"
  | "playback_aborted"
  | "decode_error"
  | "source_not_supported"
  | "hls_not_supported"
  | "hls_manifest_error"
  | "hls_network_retry_exhausted"
  | "hls_media_recovery_exhausted"
  | "hls_error"
  | "playback_not_allowed"
  | "invalid_playback_state"
  | "pip_not_supported"
  | "subtitle_load_failed";

export interface MediaErrorInfo {
  code: number;
  message: string;
  type: "network" | "decode" | "source" | "unknown";
  reason: PlayerErrorCode;
  recoverable: boolean;
}

export interface WPlayerEventMap {
  ready: [];
  play: [];
  pause: [];
  ended: [];
  sourceChange: [source: PlayerSource];
  metadataLoaded: [duration: number];
  loadedData: [];
  seeked: [];
  rateChange: [rate: number];
  timeUpdate: [time: number];
  enterFullscreen: [];
  exitFullscreen: [];
  enterPip: [];
  exitPip: [];
  volumeChange: [volume: number, muted: boolean];
  controlsHidden: [];
  controlsShown: [];
  captionsEnabled: [];
  captionsDisabled: [];
  subtitleChange: [language: string | null];
  audioTrackChange: [trackId: string | null];
  qualityChange: [quality: number | null];
  speedChange: [speed: number];
  error: [error: MediaErrorInfo];
}

export type WPlayerEventName = keyof WPlayerEventMap;
export type WPlayerEventHandler<K extends WPlayerEventName> = (...args: WPlayerEventMap[K]) => void;

export interface SubtitleCue {
  startTime: number;
  endTime: number;
  text: string;
}

export interface PersistedPlayerState {
  muted?: boolean;
  volume?: number;
  speed?: number;
}

export interface PlayerCallbacks {
  onReady?: WPlayerEventHandler<"ready">;
  onPlay?: WPlayerEventHandler<"play">;
  onPause?: WPlayerEventHandler<"pause">;
  onEnded?: WPlayerEventHandler<"ended">;
  onSourceChange?: WPlayerEventHandler<"sourceChange">;
  onMetadataLoaded?: WPlayerEventHandler<"metadataLoaded">;
  onLoadedData?: WPlayerEventHandler<"loadedData">;
  onSeeked?: WPlayerEventHandler<"seeked">;
  onRateChange?: WPlayerEventHandler<"rateChange">;
  onTimeUpdate?: WPlayerEventHandler<"timeUpdate">;
  onEnterFullscreen?: WPlayerEventHandler<"enterFullscreen">;
  onExitFullscreen?: WPlayerEventHandler<"exitFullscreen">;
  onEnterPip?: WPlayerEventHandler<"enterPip">;
  onExitPip?: WPlayerEventHandler<"exitPip">;
  onVolumeChange?: WPlayerEventHandler<"volumeChange">;
  onControlsHidden?: WPlayerEventHandler<"controlsHidden">;
  onControlsShown?: WPlayerEventHandler<"controlsShown">;
  onCaptionsEnabled?: WPlayerEventHandler<"captionsEnabled">;
  onCaptionsDisabled?: WPlayerEventHandler<"captionsDisabled">;
  onSubtitleChange?: WPlayerEventHandler<"subtitleChange">;
  onAudioTrackChange?: WPlayerEventHandler<"audioTrackChange">;
  onQualityChange?: WPlayerEventHandler<"qualityChange">;
  onSpeedChange?: WPlayerEventHandler<"speedChange">;
  onError?: WPlayerEventHandler<"error">;
}

export interface ControlsConfig {
  enabled: boolean;
  autohide: boolean;
  autohideDelay: number;
  hideOnMobile: boolean;
  displayDuration: boolean;
  seekTime: number;
  clickToPlay: boolean;
  doubleClickToFullscreen: boolean;
  visibility: ControlVisibilityConfig;
}

export type ControlVisibilityBreakpoint = "base" | "sm" | "md" | "lg" | "xl";

export interface ControlVisibilityRule {
  base?: boolean;
  sm?: boolean;
  md?: boolean;
  lg?: boolean;
  xl?: boolean;
  desktop?: boolean;
  mobile?: boolean;
}

export interface ControlVisibilityConfig {
  skip?: ControlVisibilityRule;
  volume?: ControlVisibilityRule;
  time?: ControlVisibilityRule;
  settings?: ControlVisibilityRule;
  fullscreen?: ControlVisibilityRule;
  pip?: ControlVisibilityRule;
  live?: ControlVisibilityRule;
}

export interface KeyboardConfig {
  enabled: boolean;
  global: boolean;
  focusedOnly: boolean;
  seekStep: number;
  volumeStep: number;
}

export interface CaptionsConfig {
  enabled: boolean;
  defaultActive: boolean;
  defaultLanguage: string;
  updateOnLanguageChange: boolean;
}

export interface QualityConfig {
  defaultQuality: "auto" | number;
  options: number[];
  fallbackQuality: number;
  forceQuality: boolean;
}

export interface SpeedConfig {
  defaultSpeed: number;
  options: number[];
  persistSelection: boolean;
}

export interface PersistenceConfig {
  key: string;
  volume: boolean;
  muted: boolean;
  speed: boolean;
}

export interface FullscreenConfig {
  enabled: boolean;
  fallbackToViewport: boolean;
  iosNative: boolean;
  container: string | null;
}

export interface BehaviorConfig {
  resetOnEnd: boolean;
  preload: "none" | "metadata" | "auto";
  playsinline: boolean;
  autopause: boolean;
  disableContextMenu: boolean;
  liveEdgeThreshold: number;
}

export interface I18nConfig {
  locale: LocaleInput;
  numberingSystem: "auto" | (string & {});
  translations: Record<string, unknown>;
  customLocales: Record<string, Record<string, unknown>>;
}

export interface PlayerConfig {
  controls: ControlsConfig;
  keyboard: KeyboardConfig;
  captions: CaptionsConfig;
  quality: QualityConfig;
  speed: SpeedConfig;
  persistence: PersistenceConfig;
  fullscreen: FullscreenConfig;
  behavior: BehaviorConfig;
  i18n: I18nConfig;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? string extends keyof T[K]
        ? T[K]
        : DeepPartial<T[K]>
      : T[K];
};

export type PlayerConfigInput = DeepPartial<PlayerConfig>;

export interface WPlayerOptions extends PlayerCallbacks {
  src: PlayerSource;
  poster?: string;
  aspectRatio?: string;
  autoPlay?: boolean;
  loop?: boolean;
  muted?: boolean;
  subtitles?: SubtitleTrack[];
  audioTracks?: AudioTrack[];
  chapters?: Chapter[];
  thumbnailPreview?: ThumbnailPreview;
  showPosterDuringPlayback?: boolean;
  config?: PlayerConfigInput;
}

export interface SetSourceOptions {
  poster?: string | null;
  aspectRatio?: string;
  subtitles?: SubtitleTrack[];
  audioTracks?: AudioTrack[];
  chapters?: Chapter[];
  thumbnailPreview?: ThumbnailPreview | null;
  showPosterDuringPlayback?: boolean;
  autoPlay?: boolean;
}

export type { LocaleCode, LocaleInput };

export interface PlayerState {
  isPlaying: boolean;
  isPaused: boolean;
  isEnded: boolean;
  isLoading: boolean;
  isBuffering: boolean;
  isLive: boolean;
  isAtLiveEdge: boolean;
  isMuted: boolean;
  isFullscreen: boolean;
  currentTime: number;
  duration: number;
  buffered: TimeRanges | null;
  volume: number;
  playbackRate: number;
  currentQuality: number | null;
  currentSubtitle: string | null;
  currentAudioTrack: string | null;
  error: MediaErrorInfo | null;
}

export interface PlayerProfileSnapshot {
  timestamp: number;
  sourceType: "single" | "quality-list";
  isSettingsOpen: boolean;
  hasPlayed: boolean;
  subtitleCueCount: number;
  chapterCount: number;
  audioTrackCount: number;
  qualityCount: number;
  bufferedRanges: number;
  dom: {
    totalNodes: number;
    controlNodes: number;
    settingsNodes: number;
  };
  metrics: {
    uiUpdateCount: number;
    settingsRenderCount: number;
    timeDisplayUpdateCount: number;
    progressUpdateCount: number;
    sourceAttachCount: number;
    subtitleLoadCount: number;
    errorCount: number;
    hlsNetworkRetryCount: number;
    hlsMediaRecoveryCount: number;
    lastSourceAttachDurationMs: number | null;
    lastSubtitleLoadDurationMs: number | null;
    liveLatencyMs: number | null;
  };
  state: Pick<
    PlayerState,
    | "isPlaying"
    | "isPaused"
    | "isEnded"
    | "isLoading"
    | "isBuffering"
    | "isLive"
    | "isMuted"
    | "isFullscreen"
    | "currentTime"
    | "duration"
    | "playbackRate"
    | "currentQuality"
    | "currentSubtitle"
    | "currentAudioTrack"
  >;
}

export type SettingsView = "main" | "quality" | "speed" | "subtitles" | "audio";

export type KeyboardAction =
  | "togglePlay"
  | "seekBackward"
  | "seekForward"
  | "volumeUp"
  | "volumeDown"
  | "toggleFullscreen"
  | "toggleMute"
  | "toggleCaptions"
  | "speedUp"
  | "speedDown"
  | `seekToPercent${number}`;
