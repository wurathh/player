import { createI18n, localizeDigits, resolveI18nDigitMap, resolveI18nLocale } from "../i18n/index.js";
import { Icons, injectSvgSprite } from "../icons/index.js";
import {
  expandLanguagePreferences,
  getLanguageFallbackChain,
} from "../utils/locale.js";
import type {
  AudioTrack,
  Chapter,
  MediaErrorInfo,
  PersistedPlayerState,
  PlayerCallbacks,
  PlayerConfig,
  PlayerProfileSnapshot,
  SetSourceOptions,
  WPlayerEventHandler,
  WPlayerEventMap,
  WPlayerEventName,
  PlayerState,
  PlayerSource,
  SettingsView,
  SubtitleCue,
  SubtitleTrack,
  ThumbnailPreview,
  WPlayerOptions,
} from "../types/player.js";
import { loadSubtitleCues } from "./subtitles.js";
import { renderPlayerTemplate, renderSettingsTemplate } from "./templates.js";
import {
  clamp,
  formatRemainingTime,
  formatTime,
  getActionFromKey,
  getAvailableQualities,
  getBufferedPercentage,
  getNextSpeed,
  getQualityLabel,
  getThumbnailPosition,
  getVideoSourceUrl,
  isValidPlayerKey,
  mergeConfig,
  parseVideoError,
} from "../utils/player.js";
import {
  getHlsRuntime,
  type HlsInstanceLike,
  type HlsMediaPlaylistLike,
  type HlsRuntimeLike,
} from "./hls-runtime.js";

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface NativeAudioTrack {
  enabled: boolean;
  id?: string;
  label?: string;
  language?: string;
}

interface NativeAudioTrackList extends ArrayLike<NativeAudioTrack> {
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

interface ConnectionInfo {
  saveData?: boolean;
  effectiveType?: string;
}

interface NavigatorWithConnection extends Navigator {
  connection?: ConnectionInfo;
  mozConnection?: ConnectionInfo;
  webkitConnection?: ConnectionInfo;
}

interface VideoWithPlatformFeatures extends HTMLVideoElement {
  audioTracks?: NativeAudioTrackList;
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
}

type Translator = ReturnType<typeof createI18n>;
type PlayerCleanup = () => void;
type EventCapable = EventTarget & {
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
type PlayerEventRegistry = { [K in WPlayerEventName]: Set<WPlayerEventHandler<K>> };
type ControlVisibilityKey = "skip" | "volume" | "time" | "settings" | "fullscreen" | "pip" | "live";
type ControlVisibilityBreakpoint = "base" | "sm" | "md" | "lg" | "xl";
type PlayerMediaSessionAction = "play" | "pause" | "seekbackward" | "seekforward" | "seekto";

const HLS_NETWORK_RETRY_LIMIT = 3;
const HLS_NETWORK_RETRY_DELAY_MS = 1000;
const HLS_MEDIA_RECOVERY_LIMIT = 2;
const HLS_MEDIA_RECOVERY_DELAY_MS = 1000;
const STATE_SAVE_DEBOUNCE_MS = 250;
const MEDIA_SESSION_ACTIONS: PlayerMediaSessionAction[] = [
  "play",
  "pause",
  "seekbackward",
  "seekforward",
  "seekto",
];
const BROWSER_ONLY_ERROR_MESSAGE = "WPlayer can only be created in a browser environment";

const createPlayerEventRegistry = (): PlayerEventRegistry => ({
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
});

export class WPlayer {
  private static _nextInstanceId = 1;
  private static _mediaSessionOwnerId: number | null = null;

  public static isBrowserSupported(): boolean {
    return typeof window !== "undefined" && typeof document !== "undefined";
  }

  private readonly _instanceId = WPlayer._nextInstanceId++;
  private readonly _container: HTMLElement;
  private _src: PlayerSource;
  private _poster?: string;
  private _aspectRatio: string;
  private readonly _loop: boolean;
  private _subtitles: SubtitleTrack[];
  private _audioTracks: AudioTrack[];
  private _chapters: Chapter[];
  private _thumbnailPreview?: ThumbnailPreview;
  private _showPosterDuringPlayback: boolean;
  private readonly _config: PlayerConfig;
  private _t: Translator;
  private _resolvedLocale = "en";
  private _numberFormatter = new Intl.NumberFormat("en");
  private _percentFormatter = new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 0,
  });
  private _digitMap: Record<string, string> = {
    "0": "0",
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "6": "6",
    "7": "7",
    "8": "8",
    "9": "9",
  };
  private readonly _persistedState: PersistedPlayerState;
  private _qualitySourcePool: PlayerSource;
  private _availableQualities: number[];
  private readonly _events: PlayerEventRegistry;

  private _video!: HTMLVideoElement;
  private _refs: Record<string, HTMLElement> = {};
  private _skipTime: number;
  private _autoPlay: boolean;
  private _muted: boolean;
  private _state: PlayerState;
  private _controlsTimeout: number | null = null;
  private _controlsVisible = true;
  private _isSettingsOpen = false;
  private _settingsView: SettingsView = "main";
  private _lastFocusedElementBeforeSettings: HTMLElement | null = null;
  private _hasPlayed = false;
  private _lastTap: { time: number; x: number } | null = null;
  private _showRemaining = false;
  private _volumeExpanded = false;
  private _volumeDragging = false;
  private _progressDragging = false;
  private _suppressedPauseEventCount = 0;
  private _suppressedSeekEventCount = 0;
  private _suppressedVolumeEventCount = 0;
  private _suppressedRateEventCount = 0;
  private _seekingPosition: number | null = null;
  private _lastSeekTime: number | null = null;
  private _subtitleCues: SubtitleCue[] = [];
  private _currentCue: SubtitleCue | null = null;
  private _currentCueIndex = -1;
  private _currentChapter: Chapter | null = null;
  private _currentChapterIndex = -1;
  private _subtitlesVisible = true;
  private _preferredSubtitleLanguage: string | null = null;
  private _preferredAudioTrackId: string | null = null;
  private _subtitleCueCache = new Map<string, SubtitleCue[]>();
  private _subtitleAbortController: AbortController | null = null;
  private _subtitleRequestId = 0;
  private _progressHovering = false;
  private _hoverPosition = 0;
  private _hoverTime = 0;
  private _posterLoaded = false;
  private _thumbnailPreviewLoaded = false;
  private _thumbnailPreviewImage: HTMLImageElement | null = null;
  private _thumbnailPreviewRequestId = 0;
  private _rafId: number | null = null;
  private _cleanups: PlayerCleanup[] = [];
  private _lastCtStr: string | null = null;
  private _lastDStr: string | null = null;
  private _observer: IntersectionObserver | null = null;
  private _domObserver: MutationObserver | null = null;
  private _hls: HlsInstanceLike | null = null;
  private _hlsQualityMap = new Map<number, number>();
  private _lastShowTime = 0;
  private _lastMediaUpdate = 0;
  private _readyEmitted = false;
  private _settingsStructureSignature: string | null = null;
  private _lastProgressPct: number | null = null;
  private _lastBufferedPct: number | null = null;
  private _lastVolumePct: number | null = null;
  private _lastControlVisibilitySignature: string | null = null;
  private _hlsNetworkRetryCount = 0;
  private _hlsMediaRecoveryCount = 0;
  private _mediaLoadRequestId = 0;
  private _sourceAttachStartedAt: number | null = null;
  private _lastSourceAttachDurationMs: number | null = null;
  private _lastSubtitleLoadDurationMs: number | null = null;
  private _stateSaveTimeoutId: number | null = null;
  private _statusAnnounceTimeoutId: number | null = null;
  private _timeouts = new Set<number>();
  private _uiUpdateCount = 0;
  private _settingsRenderCount = 0;
  private _timeDisplayUpdateCount = 0;
  private _progressUpdateCount = 0;
  private _sourceAttachCount = 0;
  private _subtitleLoadCount = 0;
  private _errorCount = 0;
  private _totalHlsNetworkRetries = 0;
  private _totalHlsMediaRecoveries = 0;
  private _lastErrorReason: MediaErrorInfo["reason"] | null = null;
  private _lastRenderedErrorReason: MediaErrorInfo["reason"] | null = null;
  private _destroyed = false;

  constructor(container: string | HTMLElement, options: WPlayerOptions) {
    if (!WPlayer.isBrowserSupported()) {
      throw new Error(BROWSER_ONLY_ERROR_MESSAGE);
    }

    injectSvgSprite();

    const resolvedContainer =
      typeof container === "string" ? document.querySelector<HTMLElement>(container) : container;

    if (!resolvedContainer) {
      throw new Error("WPlayer: container not found");
    }

    this._container = resolvedContainer;
    this._src = options.src;
    this._poster = options.poster;
    this._aspectRatio = options.aspectRatio ?? "16/9";
    this._autoPlay = options.autoPlay ?? false;
    this._loop = options.loop ?? false;
    this._subtitles = options.subtitles ?? [];
    this._audioTracks = options.audioTracks ?? [];
    this._chapters = options.chapters ?? [];
    this._thumbnailPreview = options.thumbnailPreview;
    this._showPosterDuringPlayback = options.showPosterDuringPlayback ?? false;
    this._events = createPlayerEventRegistry();
    this._registerOptionCallbacks(options);
    this._config = mergeConfig(options.config);
    this._syncLocaleFormatters();
    this._t = createI18n(this._config.i18n);
    this._skipTime = this._config.controls.seekTime;
    this._persistedState = this._readPersistedState();
    this._muted =
      options.muted ??
      (this._config.persistence.muted ? this._persistedState.muted : undefined) ??
      false;
    this._subtitlesVisible = this._config.captions.enabled && this._config.captions.defaultActive;

    this._initDataSaver();
    this._qualitySourcePool = this._buildQualitySourcePool();
    this._availableQualities = getAvailableQualities(this._qualitySourcePool);
    this._controlsVisible = !this._shouldHideControlsOnMobile();

    const defaultSpeed =
      (this._shouldPersistSpeed() ? this._persistedState.speed : undefined) ??
      this._config.speed.defaultSpeed ??
      1;
    const configuredQuality = this._resolveInitialQuality();
    const initialAudioTrackPreference = this._getDefaultConfiguredAudioTrackId();
    this._preferredSubtitleLanguage = this._resolvePreferredSubtitleLanguage(null);
    this._preferredAudioTrackId = initialAudioTrackPreference;
    const initialSubtitleLanguage = this._subtitlesVisible ? this._preferredSubtitleLanguage : null;

    this._state = {
      isPlaying: false,
      isPaused: true,
      isEnded: false,
      isLoading: true,
      isBuffering: false,
      isLive: false,
      isAtLiveEdge: false,
      isMuted: this._muted,
      isFullscreen: false,
      currentTime: 0,
      duration: 0,
      buffered: null,
      volume:
        (this._config.persistence.volume ? this._persistedState.volume : undefined) ??
        (this._muted ? 0 : 1),
      playbackRate: defaultSpeed,
      currentQuality: configuredQuality,
      currentSubtitle: initialSubtitleLanguage,
      currentAudioTrack: null,
      error: null,
    };

    this._buildDOM();
    this._bindVideoEvents();
    this._bindControls();
    this._bindKeyboard();
    this._bindFullscreen();
    this._initVideo();
    this._setupIntersectionObserver();
    this._setupMediaSession();
    this._setupAutoDestruct();

    if (initialSubtitleLanguage) {
      void this._loadSubtitles(initialSubtitleLanguage);
    }

    this._updateVolumeUI();
    this._updateProgressUI();
    this._updateTimeDisplay();
  }

  private _registerOptionCallbacks(callbacks: PlayerCallbacks): void {
    if (callbacks.onReady) {
      this.on("ready", callbacks.onReady);
    }
    if (callbacks.onPlay) {
      this.on("play", callbacks.onPlay);
    }
    if (callbacks.onPause) {
      this.on("pause", callbacks.onPause);
    }
    if (callbacks.onEnded) {
      this.on("ended", callbacks.onEnded);
    }
    if (callbacks.onSourceChange) {
      this.on("sourceChange", callbacks.onSourceChange);
    }
    if (callbacks.onMetadataLoaded) {
      this.on("metadataLoaded", callbacks.onMetadataLoaded);
    }
    if (callbacks.onLoadedData) {
      this.on("loadedData", callbacks.onLoadedData);
    }
    if (callbacks.onSeeked) {
      this.on("seeked", callbacks.onSeeked);
    }
    if (callbacks.onRateChange) {
      this.on("rateChange", callbacks.onRateChange);
    }
    if (callbacks.onTimeUpdate) {
      this.on("timeUpdate", callbacks.onTimeUpdate);
    }
    if (callbacks.onEnterFullscreen) {
      this.on("enterFullscreen", callbacks.onEnterFullscreen);
    }
    if (callbacks.onExitFullscreen) {
      this.on("exitFullscreen", callbacks.onExitFullscreen);
    }
    if (callbacks.onEnterPip) {
      this.on("enterPip", callbacks.onEnterPip);
    }
    if (callbacks.onExitPip) {
      this.on("exitPip", callbacks.onExitPip);
    }
    if (callbacks.onVolumeChange) {
      this.on("volumeChange", callbacks.onVolumeChange);
    }
    if (callbacks.onControlsHidden) {
      this.on("controlsHidden", callbacks.onControlsHidden);
    }
    if (callbacks.onControlsShown) {
      this.on("controlsShown", callbacks.onControlsShown);
    }
    if (callbacks.onCaptionsEnabled) {
      this.on("captionsEnabled", callbacks.onCaptionsEnabled);
    }
    if (callbacks.onCaptionsDisabled) {
      this.on("captionsDisabled", callbacks.onCaptionsDisabled);
    }
    if (callbacks.onSubtitleChange) {
      this.on("subtitleChange", callbacks.onSubtitleChange);
    }
    if (callbacks.onAudioTrackChange) {
      this.on("audioTrackChange", callbacks.onAudioTrackChange);
    }
    if (callbacks.onQualityChange) {
      this.on("qualityChange", callbacks.onQualityChange);
    }
    if (callbacks.onSpeedChange) {
      this.on("speedChange", callbacks.onSpeedChange);
    }
    if (callbacks.onError) {
      this.on("error", callbacks.onError);
    }
  }

  private _emit<K extends WPlayerEventName>(event: K, ...args: WPlayerEventMap[K]): void {
    if (this._destroyed) {
      return;
    }

    for (const handler of this._events[event]) {
      handler(...args);
    }
  }

  private _isActive(): boolean {
    return !this._destroyed;
  }

  private _abortSubtitleRequest(): void {
    this._subtitleAbortController?.abort();
    this._subtitleAbortController = null;
  }

  private _shouldPersistSpeed(): boolean {
    return this._config.persistence.speed || this._config.speed.persistSelection;
  }

  private _getPersistedStateKey(): string {
    return this._config.persistence.key.trim() || "wplyr_state";
  }

  private _createPlayerError(
    message: string,
    type: MediaErrorInfo["type"],
    reason: MediaErrorInfo["reason"],
    recoverable: boolean,
  ): MediaErrorInfo {
    return {
      code: 0,
      message,
      type,
      reason,
      recoverable,
    };
  }

  private _recordError(error: MediaErrorInfo, showInOverlay = true): void {
    this._errorCount += 1;
    this._lastErrorReason = error.reason;

    if (showInOverlay) {
      this._updateState({ error });
    }

    this._emit("error", error);
    this._announceStatus(error.message || this._t("status.error"));
    this._updateUI();
  }

  private _announceStatus(message: string): void {
    if (!message || !this._refs.statusAnnouncer) {
      return;
    }

    this._clearTimeout(this._statusAnnounceTimeoutId);
    this._refs.statusAnnouncer.textContent = "";
    this._statusAnnounceTimeoutId = this._scheduleTimeout(() => {
      this._refs.statusAnnouncer.textContent = message;
    }, 10);
  }

  private _getSubtitleLabel(language: string | null): string {
    if (!language) {
      return this._t("settings.off");
    }

    return (
      this._subtitles.find((track) => track.srcLang === language)?.label ??
      language
    );
  }

  private _getAudioTrackLabel(trackId: string | null): string {
    if (!trackId) {
      return this._t("settings.default");
    }

    return this._getAudioTracksForUI().find((track) => track.id === trackId)?.label ?? trackId;
  }

  private _getDefaultConfiguredAudioTrackId(): string | null {
    return this._audioTracks.find((track) => track.default)?.id ?? this._audioTracks[0]?.id ?? null;
  }

  private _getDesiredAudioTrackId(): string | null {
    return this._preferredAudioTrackId ?? this._state.currentAudioTrack;
  }

  private _getLiveLatency(): number | null {
    const liveEdge = this._getLiveEdgeTime();
    if (liveEdge === null) {
      return null;
    }

    return Math.max(0, liveEdge - this._video.currentTime);
  }

  private _completeSourceAttachMetric(): void {
    if (this._sourceAttachStartedAt === null) {
      return;
    }

    this._lastSourceAttachDurationMs = performance.now() - this._sourceAttachStartedAt;
    this._sourceAttachStartedAt = null;
  }

  private _buildDOM(): void {
    this._container.classList.add("wplyr-container");
    this._container.setAttribute("role", "region");
    this._container.setAttribute("aria-roledescription", this._t("aria.playerRegion"));
    this._container.setAttribute("aria-label", this._t("controls.videoPlayer"));
    this._container.setAttribute("tabindex", "0");
    this._container.style.setProperty("--wplyr-aspect-ratio", this._aspectRatio);

    this._container.innerHTML = renderPlayerTemplate({
      poster: this._poster,
      subtitles: this._subtitles,
      chapters: this._chapters,
      thumbnailPreview: this._thumbnailPreview,
      skipTime: this._skipTime,
      formatNumber: (value) => this._formatNumber(value),
      formatTime: (value) => formatTime(value, (timeValue, options) => this._formatNumber(timeValue, options)),
      pipEnabled: document.pictureInPictureEnabled,
      playsinline: this._config.behavior.playsinline,
      aspectRatio: this._aspectRatio,
      t: this._t,
    });

    this._refs = {};
    for (const node of this._container.querySelectorAll<HTMLElement>("[data-ref]")) {
      const ref = node.dataset.ref;
      if (ref) {
        this._refs[ref] = node;
      }
    }

    this._video = this._refs.video as HTMLVideoElement;
    this._refs.settingsMenu.id = `wplyr-settings-menu-${this._instanceId}`;
    this._refs.errorMsg.id = `wplyr-error-message-${this._instanceId}`;
    this._refs.errorOverlay.setAttribute("aria-describedby", this._refs.errorMsg.id);
    this._refs.liveBadge.setAttribute("aria-live", "polite");
    this._refs.statusAnnouncer.setAttribute("aria-label", this._t("aria.liveStatus"));
    this._refs.settingsMenu.setAttribute("aria-label", this._t("aria.settingsMenu"));
    this._refs.settingsBtn.setAttribute("aria-haspopup", "dialog");
    this._refs.settingsBtn.setAttribute("aria-controls", this._refs.settingsMenu.id);
    this._settingsStructureSignature = null;
    this._lastControlVisibilitySignature = null;
    this._container.classList.toggle("wplyr-controls-hidden", !this._controlsVisible);

    if (!this._canUseFullscreen()) {
      this._refs.fsBtn.style.display = "none";
    }

    this._applyControlVisibility();
    this._syncPosterElement();
    this._syncThumbnailPreviewElement();
  }

  private _refreshLocalizedUI(): void {
    this._syncLocaleFormatters();
    this._t = createI18n(this._config.i18n);
    this._container.setAttribute("aria-roledescription", this._t("aria.playerRegion"));
    this._container.setAttribute("aria-label", this._t("controls.videoPlayer"));
    this._refs.statusAnnouncer.setAttribute("aria-label", this._t("aria.liveStatus"));
    this._refs.settingsMenu.setAttribute("aria-label", this._t("aria.settingsMenu"));
    this._refs.loader.setAttribute("aria-label", this._t("status.loading"));
    this._refs.retryBtn.setAttribute("aria-label", this._t("errors.retryLabel"));
    this._refs.retryBtn.innerHTML = `${Icons.retry}${this._t("errors.retry")}`;
    this._refs.bigPlay.setAttribute("aria-label", this._t("controls.play"));
    this._refs.progressBar.setAttribute("aria-label", this._t("aria.videoProgress"));
    this._refs.skipBack.setAttribute(
      "aria-label",
      this._t("controls.rewind", { seektime: this._skipTime }),
    );
    this._refs.skipFwd.setAttribute(
      "aria-label",
      this._t("controls.forward", { seektime: this._skipTime }),
    );
    this._refs.volSlider.setAttribute("aria-label", this._t("controls.volume"));
    this._refs.settingsBtn.setAttribute("aria-label", this._t("controls.settings"));
    this._refs.fsBtn.setAttribute(
      "aria-label",
      this._state.isFullscreen
        ? this._t("controls.exitFullscreen")
        : this._t("controls.enterFullscreen"),
    );

    const errorTitle = this._refs.errorOverlay.querySelector<HTMLElement>(".wplyr-error-title");
    if (errorTitle) {
      errorTitle.textContent = this._t("errors.playbackError");
    }

    this._updateUI();
    this._updateVolumeUI();
    this._updateTimeDisplay();
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  private _syncLocaleFormatters(): void {
    this._resolvedLocale = resolveI18nLocale(this._config.i18n);
    this._digitMap = resolveI18nDigitMap(this._config.i18n);
    this._numberFormatter = new Intl.NumberFormat(this._resolvedLocale);
    this._percentFormatter = new Intl.NumberFormat(this._resolvedLocale, {
      style: "percent",
      maximumFractionDigits: 0,
    });
  }

  private _formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    if (!options || Object.keys(options).length === 0) {
      return localizeDigits(this._numberFormatter.format(value), this._digitMap);
    }

    return localizeDigits(
      new Intl.NumberFormat(this._resolvedLocale, options).format(value),
      this._digitMap,
    );
  }

  private _formatPlaybackRate(rate: number): string {
    return `${this._formatNumber(rate)}x`;
  }

  private _formatQualityValue(value: number): string {
    return `${this._formatNumber(value)}p`;
  }

  private _syncPosterElement(): void {
    const posterEl = this._refs.poster as HTMLImageElement | undefined;
    if (!posterEl) {
      return;
    }

    if (this._poster) {
      if (posterEl.getAttribute("src") !== this._poster) {
        this._setPosterLoaded(false);
        posterEl.setAttribute("src", this._poster);
      }

      if (posterEl.complete) {
        this._setPosterLoaded(posterEl.naturalWidth > 0);
      }
      return;
    }

    this._setPosterLoaded(false);
    posterEl.removeAttribute("src");
    posterEl.style.display = "none";
  }

  private _syncSubtitleTrackElements(): void {
    for (const track of this._video.querySelectorAll('track[data-generated-subtitle="true"]')) {
      track.remove();
    }

    for (const track of this._subtitles) {
      const trackElement = document.createElement("track");
      trackElement.kind = "subtitles";
      trackElement.src = track.src;
      trackElement.srclang = track.srcLang;
      trackElement.label = track.label;
      trackElement.default = Boolean(track.default);
      trackElement.setAttribute("data-generated-subtitle", "true");
      this._video.append(trackElement);
    }
  }

  private _syncChapterMarkerElements(): void {
    for (const marker of this._refs.progressTrack.querySelectorAll(".wplyr-chapter-marker")) {
      marker.remove();
    }

    for (const chapter of this._chapters) {
      const marker = document.createElement("div");
      marker.className = "wplyr-chapter-marker";
      marker.style.left = "0%";
      marker.title = chapter.title;
      marker.dataset.chapterId = chapter.id;
      this._refs.progressTrack.insertBefore(marker, this._refs.progressThumb);
    }
  }

  private _syncThumbnailPreviewElement(): void {
    const previewEl = this._refs.thumbPreview;
    if (!previewEl) {
      return;
    }

    if (this._thumbnailPreview) {
      this._setThumbnailPreviewLoaded(false);
      previewEl.style.backgroundImage = "";
      previewEl.style.backgroundPosition = "";
      previewEl.style.width = "";
      previewEl.style.height = "";
      this._preloadThumbnailPreview();
      return;
    }

    this._clearThumbnailPreviewPreload();
    this._setThumbnailPreviewLoaded(false);
    previewEl.style.display = "none";
    previewEl.style.backgroundImage = "";
    previewEl.style.backgroundPosition = "";
    previewEl.style.width = "";
    previewEl.style.height = "";
  }

  private _setPosterLoaded(isLoaded: boolean): void {
    if (this._posterLoaded === isLoaded) {
      return;
    }

    this._posterLoaded = isLoaded;
    this._updateUI();
  }

  private _setThumbnailPreviewLoaded(isLoaded: boolean): void {
    if (this._thumbnailPreviewLoaded === isLoaded) {
      return;
    }

    this._thumbnailPreviewLoaded = isLoaded;

    if (this._refs.thumbPreview) {
      this._refs.thumbPreview.style.display =
        this._thumbnailPreview && this._thumbnailPreviewLoaded ? "" : "none";
    }
  }

  private _clearThumbnailPreviewPreload(): void {
    this._thumbnailPreviewRequestId += 1;

    if (!this._thumbnailPreviewImage) {
      return;
    }

    this._thumbnailPreviewImage.onload = null;
    this._thumbnailPreviewImage.onerror = null;
    this._thumbnailPreviewImage = null;
  }

  private _preloadThumbnailPreview(): void {
    if (!this._thumbnailPreview) {
      this._clearThumbnailPreviewPreload();
      return;
    }

    this._clearThumbnailPreviewPreload();

    const requestId = this._thumbnailPreviewRequestId;
    const thumbnailUrl = this._thumbnailPreview.url;
    const image = new Image();
    this._thumbnailPreviewImage = image;

    image.onload = () => {
      if (
        this._thumbnailPreviewRequestId !== requestId ||
        this._thumbnailPreview?.url !== thumbnailUrl
      ) {
        return;
      }

      this._setThumbnailPreviewLoaded(image.naturalWidth > 0);
    };

    image.onerror = () => {
      if (
        this._thumbnailPreviewRequestId !== requestId ||
        this._thumbnailPreview?.url !== thumbnailUrl
      ) {
        return;
      }

      this._setThumbnailPreviewLoaded(false);
    };

    image.src = thumbnailUrl;

    if (image.complete) {
      this._setThumbnailPreviewLoaded(image.naturalWidth > 0);
    }
  }

  private _syncSourceElements(): void {
    this._syncPosterElement();
    this._syncSubtitleTrackElements();
    this._syncChapterMarkerElements();
    this._syncThumbnailPreviewElement();
  }

  private _getSeekableRange(): { start: number; end: number } | null {
    const { seekable } = this._video;
    if (!seekable || seekable.length === 0) {
      return null;
    }

    const index = seekable.length - 1;
    return {
      start: seekable.start(index),
      end: seekable.end(index),
    };
  }

  private _getLiveEdgeTime(): number | null {
    return this._getSeekableRange()?.end ?? null;
  }

  private _getSeekBounds(): { start: number; end: number } {
    const seekableRange = this._getSeekableRange();
    if (seekableRange) {
      return seekableRange;
    }

    return {
      start: 0,
      end: this._video.duration || 0,
    };
  }

  private _getSeekWindowDuration(): number {
    const { start, end } = this._getSeekBounds();
    return Math.max(end - start, 0);
  }

  private _clampToSeekBounds(time: number): number {
    const { start, end } = this._getSeekBounds();
    return clamp(time, start, end);
  }

  private _getTimeForProgressPercentage(percentage: number): number {
    const clampedPercentage = clamp(percentage, 0, 100);
    const seekableRange = this._getSeekableRange();
    if (seekableRange && seekableRange.end > seekableRange.start) {
      return seekableRange.start + (clampedPercentage / 100) * (seekableRange.end - seekableRange.start);
    }

    if (!this._hasFiniteDuration()) {
      return 0;
    }

    return (clampedPercentage / 100) * this._state.duration;
  }

  private _restoreFocusAfterErrorOverlay(): void {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement) || !this._refs.errorOverlay.contains(activeElement)) {
      return;
    }

    const controlsVisible = this._config.controls.enabled && this._refs.controls.style.display !== "none";
    const fallbackTarget = controlsVisible ? this._refs.playPause : this._container;
    fallbackTarget.focus();
  }

  private _updateLiveState(isLive = this._state.isLive): void {
    if (!isLive) {
      if (this._state.isLive || this._state.isAtLiveEdge) {
        this._updateState({ isLive: false, isAtLiveEdge: false });
      }
      return;
    }

    const liveEdge = this._getLiveEdgeTime();
    const isAtLiveEdge =
      liveEdge !== null
        ? liveEdge - this._video.currentTime <= this._config.behavior.liveEdgeThreshold
        : true;
    this._updateState({ isLive: true, isAtLiveEdge });
  }

  private _syncHlsQualities(hls: HlsInstanceLike): void {
    this._hlsQualityMap.clear();

    const qualities = Array.from(
      new Set(
        hls.levels
          .map((level, index) => {
            const height = Number(level.height);
            if (height > 0 && !this._hlsQualityMap.has(height)) {
              this._hlsQualityMap.set(height, index);
            }
            return height;
          })
          .filter((height) => height > 0),
      ),
    ).sort((left, right) => right - left);

    this._availableQualities = qualities;
    if (
      this._state.currentQuality !== null &&
      !this._hlsQualityMap.has(this._state.currentQuality)
    ) {
      this._updateState({ currentQuality: null });
    }
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  private _setHlsQuality(quality: number | null): boolean {
    if (!this._hls) {
      return false;
    }

    if (quality === null) {
      this._hls.currentLevel = -1;
      this._hls.nextLevel = -1;
      this._updateState({ currentQuality: null });
      if (this._isSettingsOpen) {
        this._renderSettings();
      }
      return true;
    }

    const levelIndex = this._hlsQualityMap.get(quality);
    if (levelIndex === undefined) {
      return false;
    }

    this._hls.currentLevel = levelIndex;
    this._hls.nextLevel = levelIndex;
    this._updateState({ currentQuality: quality });
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
    return true;
  }

  private _getHlsAudioTracks(): HlsMediaPlaylistLike[] {
    return this._hls?.audioTracks ?? [];
  }

  private _setCurrentSubtitle(language: string | null): void {
    if (this._state.currentSubtitle === language) {
      return;
    }

    this._state.currentSubtitle = language;
    this._announceStatus(
      language
        ? this._t("status.subtitlesChanged", { label: this._getSubtitleLabel(language) })
        : this._t("status.subtitlesOff"),
    );
    this._emit("subtitleChange", language);
  }

  private _setCurrentAudioTrack(trackId: string | null): void {
    if (this._state.currentAudioTrack === trackId) {
      return;
    }

    this._state.currentAudioTrack = trackId;
    this._announceStatus(this._t("status.audioChanged", { label: this._getAudioTrackLabel(trackId) }));
    this._emit("audioTrackChange", trackId);
  }

  private _findMatchingHlsAudioTrackIndex(trackId: string | null): number {
    const audioTracks = this._getHlsAudioTracks();
    if (audioTracks.length === 0) {
      return -1;
    }

    if (trackId === null) {
      return this._hls?.audioTrack ?? 0;
    }

    const configuredTrack = this._audioTracks.find((track) => track.id === trackId);
    return audioTracks.findIndex(
      (track) =>
        String(track.id) === trackId ||
        track.lang === trackId ||
        track.name === trackId ||
        (configuredTrack !== undefined &&
          (track.name === configuredTrack.label || track.lang === configuredTrack.id)),
    );
  }

  private _applyHlsAudioTrack(trackId: string | null): string | null {
    if (!this._hls) {
      return null;
    }

    const audioTracks = this._getHlsAudioTracks();
    if (audioTracks.length === 0) {
      return null;
    }

    const nextTrackIndex = this._findMatchingHlsAudioTrackIndex(trackId);
    if (nextTrackIndex === -1) {
      return this._state.currentAudioTrack;
    }

    this._hls.audioTrack = nextTrackIndex;
    const activeTrack = audioTracks[nextTrackIndex];
    if (!activeTrack) {
      return this._state.currentAudioTrack;
    }

    const configuredMatch = this._audioTracks.find(
      (track) =>
        track.id === String(activeTrack.id) ||
        track.id === activeTrack.lang ||
        track.label === activeTrack.name,
    );
    return configuredMatch?.id ?? String(activeTrack.id);
  }

  private _syncHlsAudioTrackState(): void {
    if (!this._hls) {
      return;
    }

    const audioTracks = this._getHlsAudioTracks();
    if (audioTracks.length === 0) {
      return;
    }

    const activeTrackIndex = this._hls.audioTrack;
    const activeTrack =
      audioTracks[activeTrackIndex] ?? audioTracks.find((track) => track.default) ?? audioTracks[0];
    if (!activeTrack) {
      return;
    }

    const configuredMatch = this._audioTracks.find(
      (track) =>
        track.id === String(activeTrack.id) ||
        track.id === activeTrack.lang ||
        track.label === activeTrack.name,
    );
    this._setCurrentAudioTrack(configuredMatch?.id ?? String(activeTrack.id));

    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  private _applyPreferredAudioTrack(): void {
    const desiredTrackId = this._getDesiredAudioTrackId();

    if (this._hls) {
      this._applyHlsAudioTrack(desiredTrackId);
      this._syncHlsAudioTrackState();
      return;
    }

    this._applyNativeAudioTrack(desiredTrackId);
    this._syncNativeAudioTrackState();
  }

  private _isHlsUrl(url: string): boolean {
    return /\.m3u8($|[?#])/i.test(url);
  }

  private _bindHlsSource(
    HlsRuntime: HlsRuntimeLike,
    hls: HlsInstanceLike,
    sourceUrl: string,
  ): void {
    this._hls = hls;
    hls.on(HlsRuntime.Events.MANIFEST_PARSED, () => {
      this._hlsNetworkRetryCount = 0;
      this._hlsMediaRecoveryCount = 0;
      this._completeSourceAttachMetric();
      this._syncHlsQualities(hls);
      this._applyPreferredAudioTrack();
    });
    hls.on(HlsRuntime.Events.AUDIO_TRACKS_UPDATED, () => {
      this._applyPreferredAudioTrack();
    });
    hls.on(HlsRuntime.Events.AUDIO_TRACK_SWITCHED, () => {
      this._syncHlsAudioTrackState();
    });
    hls.on(HlsRuntime.Events.LEVEL_LOADED, (_event, data) => {
      this._hlsNetworkRetryCount = 0;
      this._hlsMediaRecoveryCount = 0;
      this._syncHlsQualities(hls);
      this._updateLiveState(Boolean(data.details.live));
      this._updateUI();
    });
    hls.on(HlsRuntime.Events.LEVEL_SWITCHED, (_event, data) => {
      if (this._state.currentQuality === null) {
        return;
      }

      const activeHeight = Number(hls.levels[data.level]?.height);
      if (activeHeight > 0 && activeHeight !== this._state.currentQuality) {
        this._updateState({ currentQuality: activeHeight });
        if (this._isSettingsOpen) {
          this._renderSettings();
        }
      }
    });
    hls.attachMedia(this._video);
    hls.on(HlsRuntime.Events.MEDIA_ATTACHED, () => {
      hls.loadSource(sourceUrl);
    });
    hls.on(HlsRuntime.Events.ERROR, (_event, data) => {
      if (!data.fatal) {
        return;
      }

      if (data.type === HlsRuntime.ErrorTypes.NETWORK_ERROR) {
        if (this._hls !== hls) {
          return;
        }

        if (this._hlsNetworkRetryCount < HLS_NETWORK_RETRY_LIMIT) {
          this._hlsNetworkRetryCount += 1;
          this._totalHlsNetworkRetries += 1;
          this._scheduleTimeout(() => {
            if (this._hls !== hls) {
              return;
            }

            hls.startLoad();
          }, HLS_NETWORK_RETRY_DELAY_MS);
          return;
        }

        this._failHlsPlayback(
          data.error?.message ??
            `HLS playback failed after ${HLS_NETWORK_RETRY_LIMIT} network retries`,
          "network",
          "hls_network_retry_exhausted",
        );
        return;
      }

      if (data.type === HlsRuntime.ErrorTypes.MEDIA_ERROR) {
        if (this._scheduleHlsMediaRecovery(hls)) {
          return;
        }

        this._failHlsPlayback(
          data.error?.message ??
            `HLS playback failed after ${HLS_MEDIA_RECOVERY_LIMIT} media recovery attempts`,
          "decode",
          "hls_media_recovery_exhausted",
        );
        return;
      }

      this._failHlsPlayback(
        data.error?.message ?? "HLS playback error",
        "source",
        this._getHlsFatalReason(data.details),
      );
    });
  }

  private async _attachHlsSource(sourceUrl: string, loadRequestId: number): Promise<void> {
    const HlsRuntime = await getHlsRuntime();

    if (this._destroyed || loadRequestId !== this._mediaLoadRequestId) {
      return;
    }

    if (!HlsRuntime || !HlsRuntime.isSupported()) {
      const error = this._createHlsError(
        "HLS playback is not supported in this browser",
        "source",
        "hls_not_supported",
        false,
      );
      this._updateState({ isLoading: false });
      this._completeSourceAttachMetric();
      this._recordError(error);
      return;
    }

    const hls = new HlsRuntime();
    this._bindHlsSource(HlsRuntime, hls, sourceUrl);
  }

  private _getHlsFatalReason(details: string | undefined): MediaErrorInfo["reason"] {
    return details?.includes("MANIFEST") ? "hls_manifest_error" : "hls_error";
  }

  private _createHlsError(
    message: string,
    type: "network" | "decode" | "source" = "source",
    reason: MediaErrorInfo["reason"] = type === "network"
      ? "hls_network_retry_exhausted"
      : "hls_error",
    recoverable = type === "network",
  ): MediaErrorInfo {
    return this._createPlayerError(message, type, reason, recoverable);
  }

  private _createPlaybackExceptionError(error: DOMException): MediaErrorInfo {
    if (error.name === "NotAllowedError") {
      return this._createPlayerError(
        error.message || "Playback was blocked by browser policy",
        "source",
        "playback_not_allowed",
        true,
      );
    }

    if (error.name === "NotSupportedError") {
      return this._createPlayerError(
        error.message || "Video format not supported",
        "source",
        "source_not_supported",
        false,
      );
    }

    if (error.name === "InvalidStateError") {
      return this._createPlayerError(
        error.message || "Video is not ready to play",
        "source",
        "invalid_playback_state",
        true,
      );
    }

    return this._createPlayerError(error.message || "Playback failed", "unknown", "unknown", false);
  }

  private _destroyHls(): void {
    this._hls?.destroy();
    this._hls = null;
    this._hlsQualityMap.clear();
    this._hlsNetworkRetryCount = 0;
    this._hlsMediaRecoveryCount = 0;
  }

  private _scheduleHlsMediaRecovery(hls: HlsInstanceLike): boolean {
    if (this._hls !== hls || this._hlsMediaRecoveryCount >= HLS_MEDIA_RECOVERY_LIMIT) {
      return false;
    }

    this._hlsMediaRecoveryCount += 1;
    this._totalHlsMediaRecoveries += 1;
    this._scheduleTimeout(() => {
      if (this._hls !== hls || this._destroyed) {
        return;
      }

      hls.recoverMediaError();
    }, HLS_MEDIA_RECOVERY_DELAY_MS);
    return true;
  }

  private _failHlsPlayback(
    message: string,
    type: "network" | "decode" | "source" = "source",
    reason?: MediaErrorInfo["reason"],
  ): void {
    const error = this._createHlsError(message, type, reason);
    this._completeSourceAttachMetric();
    this._destroyHls();
    this._updateState({ isLoading: false });
    this._recordError(error);
  }

  private _attachCurrentSource(): number {
    const loadRequestId = ++this._mediaLoadRequestId;
    this._sourceAttachCount += 1;
    this._sourceAttachStartedAt = performance.now();
    const sourceUrl = this._getVideoSourceUrlForQuality(this._state.currentQuality);
    this._destroyHls();
    this._video.removeAttribute("src");

    if (!sourceUrl) {
      this._updateLiveState(false);
      this._video.load();
      this._updateState({ isLoading: false });
      this._completeSourceAttachMetric();
      this._recordError(
        this._createPlayerError("No playable source was provided", "source", "source_not_supported", false),
      );
      return loadRequestId;
    }

    if (!this._isHlsUrl(sourceUrl)) {
      this._updateLiveState(false);
      this._video.src = sourceUrl;
      this._video.load();
      return loadRequestId;
    }

    const canPlayNativeHls =
      this._video.canPlayType("application/vnd.apple.mpegurl") !== "" ||
      this._video.canPlayType("application/x-mpegURL") !== "";

    if (canPlayNativeHls) {
      this._updateLiveState(false);
      this._video.src = sourceUrl;
      this._video.load();
      return loadRequestId;
    }

    void this._attachHlsSource(sourceUrl, loadRequestId);

    return loadRequestId;
  }

  private _bindVideoEvents(): void {
    const on = (event: string, listener: EventListener): void => {
      this._video.addEventListener(event, listener);
      this._cleanups.push(() => this._video.removeEventListener(event, listener));
    };

    on("play", () => {
      this._updateState({ isPlaying: true, isPaused: false, isEnded: false });
      this._emit("play");
      this._hasPlayed = true;
      this._updateSubtitleCue();
      this._updateUI();
      this._startProgressRAF();
    });

    on("playing", () => {
      this._hlsMediaRecoveryCount = 0;
      this._updateState({ isBuffering: false, isPlaying: true, isPaused: false });
      this._updateSubtitleCue();
      this._updateUI();
      this._startProgressRAF();
    });

    on("pause", () => {
      this._updateState({ isPlaying: false, isPaused: true });
      if (this._suppressedPauseEventCount > 0) {
        this._suppressedPauseEventCount -= 1;
      } else {
        this._emit("pause");
      }
      this._updateUI();
      this._stopProgressRAF();

      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = "paused";
      }
    });

    on("ended", () => {
      this._updateState({ isPlaying: false, isPaused: true, isEnded: true });
      this._emit("ended");
      this._stopProgressRAF();

      if (this._config.behavior.resetOnEnd) {
        this._resetPlaybackPosition();
      }

      this._updateUI();
    });

    on("timeupdate", () => {
      const currentTime = this._video.currentTime;
      this._syncPlaybackTime(currentTime);
      this._emit("timeUpdate", currentTime);

      if (this._lastSeekTime !== null && Math.abs(currentTime - this._lastSeekTime) < 1) {
        this._lastSeekTime = null;
        this._seekingPosition = null;
      }

      this._throttleMediaSessionUpdate();
    });

    on("durationchange", () => {
      this._updateState({ duration: this._video.duration });
      if (this._isHlsUrl(this._getVideoSourceUrlForQuality(this._state.currentQuality))) {
        this._updateLiveState(this._state.isLive || !Number.isFinite(this._video.duration));
      }
      this._updateTimeDisplay();
      this._updateChapterMarkers();
      this._updateMediaSessionPosition();
    });

    on("volumechange", () => {
      this._updateState({ volume: this._video.volume, isMuted: this._video.muted });
      this._updateVolumeUI();
      if (this._suppressedVolumeEventCount > 0) {
        this._suppressedVolumeEventCount -= 1;
        return;
      }

      this._emit("volumeChange", this._video.volume, this._video.muted);
      this._scheduleStateSave();
    });

    on("progress", () => {
      this._updateState({ buffered: this._video.buffered });
      this._updateBuffered();
    });

    on("loadstart", () => {
      this._readyEmitted = false;
      this._updateState({ isLoading: true });
      this._updateUI();
    });

    on("loadedmetadata", () => {
      this._completeSourceAttachMetric();
      this._updateState({ isLoading: false, duration: this._video.duration });
      if (this._isHlsUrl(this._getVideoSourceUrlForQuality(this._state.currentQuality))) {
        this._updateLiveState(this._state.isLive || !Number.isFinite(this._video.duration));
      }
      this._emit("metadataLoaded", this._video.duration);
      this._updateUI();
      this._updateTimeDisplay();
      this._applyPreferredAudioTrack();
    });

    on("loadeddata", () => {
      this._updateState({ isLoading: false });
      this._emit("loadedData");
      this._updateUI();
    });

    on("enterpictureinpicture", () => {
      this._container.classList.add("wplyr-is-pip");
      this._emit("enterPip");
      this._updateUI();
    });

    on("leavepictureinpicture", () => {
      this._container.classList.remove("wplyr-is-pip");
      this._emit("exitPip");
      this._updateUI();
    });

    on("waiting", () => {
      this._updateState({ isBuffering: true });
      this._updateUI();
      this._stopProgressRAF();
    });

    on("seeking", () => {
      if (this._suppressedSeekEventCount > 0) {
        return;
      }

      this._updateState({ isBuffering: true });
      this._updateUI();
    });

    on("seeked", () => {
      if (this._suppressedSeekEventCount > 0) {
        this._suppressedSeekEventCount -= 1;
        return;
      }

      this._updateState({ isBuffering: false });
      this._emit("seeked");
      this._updateUI();

      if (this._state.isPlaying) {
        this._startProgressRAF();
      }

      this._updateMediaSessionPosition();
    });

    on("canplay", () => {
      this._hlsMediaRecoveryCount = 0;
      this._updateState({ isBuffering: false, isLoading: false });
      if (!this._readyEmitted) {
        this._emit("ready");
        this._readyEmitted = true;
      }
      this._updateUI();
    });

    on("ratechange", () => {
      this._updateState({ playbackRate: this._video.playbackRate });
      if (this._suppressedRateEventCount > 0) {
        this._suppressedRateEventCount -= 1;
        return;
      }

      this._emit("rateChange", this._video.playbackRate);
      this._scheduleStateSave();
      this._updateMediaSessionPosition();
    });

    on("error", () => {
      this._completeSourceAttachMetric();
      const error = parseVideoError(this._video.error);
      this._updateState({ isLoading: false });
      this._recordError(error);
      this._stopProgressRAF();
    });
  }

  private _initVideo(): void {
    if (this._config.behavior.preload) {
      this._video.setAttribute("preload", this._config.behavior.preload);
    }

    this._attachCurrentSource();
    this._video.loop = this._loop;
    this._syncInitialMediaSettings();
    this._video.toggleAttribute("playsinline", this._config.behavior.playsinline);

    this._applyPreferredAudioTrack();

    if (this._autoPlay) {
      void this._video.play().catch(() => undefined);
    }
  }

  public on<K extends WPlayerEventName>(event: K, handler: WPlayerEventHandler<K>): this {
    if (!this._isActive()) {
      return this;
    }

    this._events[event].add(handler);
    return this;
  }

  public off<K extends WPlayerEventName>(event: K, handler: WPlayerEventHandler<K>): this {
    if (!this._isActive()) {
      return this;
    }

    this._events[event].delete(handler);
    return this;
  }

  public once<K extends WPlayerEventName>(event: K, handler: WPlayerEventHandler<K>): this {
    if (!this._isActive()) {
      return this;
    }

    const onceHandler: WPlayerEventHandler<K> = (...args) => {
      this.off(event, onceHandler);
      handler(...args);
    };

    return this.on(event, onceHandler);
  }

  private _setupIntersectionObserver(): void {
    if (!this._config.behavior.autopause || typeof IntersectionObserver === "undefined") {
      return;
    }

    this._observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && this._state.isPlaying) {
            this.pause();
          }
        }
      },
      { threshold: 0.1 },
    );

    this._observer.observe(this._container);
    this._cleanups.push(() => this._observer?.disconnect());
  }

  private _bindControls(): void {
    const click = (ref: string, listener: EventListener): void => {
      const element = this._refs[ref];
      if (!element) {
        return;
      }

      element.addEventListener("click", listener);
      this._cleanups.push(() => element.removeEventListener("click", listener));
    };

    const listen = (
      target: EventCapable,
      event: string,
      listener: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions | boolean,
    ): void => {
      target.addEventListener(event, listener, options);
      this._cleanups.push(() => target.removeEventListener(event, listener, options));
    };

    const posterEl = this._refs.poster as HTMLImageElement | undefined;
    if (posterEl) {
      listen(posterEl, "load", () => {
        if (posterEl.getAttribute("src") !== this._poster) {
          return;
        }

        this._setPosterLoaded(posterEl.naturalWidth > 0);
      });

      listen(posterEl, "error", () => {
        if (posterEl.getAttribute("src") !== this._poster) {
          return;
        }

        this._setPosterLoaded(false);
      });
    }

    click("bigPlay", () => {
      void this.play();
    });
    click("playPause", () => {
      void this.togglePlay();
    });
    click("skipBack", () => this._handleSkip(-this._skipTime, "left"));
    click("skipFwd", () => this._handleSkip(this._skipTime, "right"));
    click("muteBtn", (event) => {
      event.stopPropagation();
      this.toggleMute();
    });
      click("settingsBtn", () => this._toggleSettings());
      click("fsBtn", () => {
        void this.toggleFullscreen();
      });
      click("liveBadge", (event) => {
        event.stopPropagation();
        this.goLive();
      });
      click("pipBtn", () => {
        void this.togglePip();
      });
    click("retryBtn", () => this.retry());
    click("timeDisplay", (event) => {
      event.stopPropagation();
      this._showRemaining = !this._showRemaining;
      this._updateTimeDisplay();
    });

    listen(this._video, "click", (event) => this._handleVideoClick(event as MouseEvent));
    listen(this._video, "touchend", (event) => this._handleVideoClick(event as TouchEvent));
    listen(this._video, "dblclick", () => {
      if (
        this._config.controls.doubleClickToFullscreen &&
        !window.matchMedia("(pointer: coarse)").matches
      ) {
        void this.toggleFullscreen();
      }
    });

    if (this._config.behavior.disableContextMenu) {
      listen(this._container, "contextmenu", (event) => {
        event.preventDefault();
      });
    }

    listen(this._container, "mousemove", () => this._showControls());
    listen(this._container, "mouseleave", () => {
      if (this._state.isPlaying) {
        this._setControlsVisible(false);
      }
    });

    listen(this._refs.settingsMenu, "click", (event) =>
      this._handleSettingsMenuClick(event as MouseEvent),
    );
    listen(this._refs.settingsMenu, "keydown", (event) =>
      this._handleSettingsMenuKeyDown(event as KeyboardEvent),
    );
    listen(document, "mousedown", (event) => this._handleDocumentPointerDown(event as MouseEvent));
    listen(document, "keydown", (event) => this._handleDocumentKeyDown(event as KeyboardEvent));
    listen(window, "resize", () => this._syncResponsiveControls());
    listen(window, "languagechange", () => {
      void this._handleLanguageChange();
    });

    const volumeControl = this._refs.volumeControl;
    if (volumeControl) {
      listen(volumeControl, "mouseenter", () => {
        this._volumeExpanded = true;
        this._refs.volContainer.classList.add("wplyr-expanded");
      });
      listen(volumeControl, "mouseleave", () => {
        if (!this._volumeDragging) {
          this._volumeExpanded = false;
          this._refs.volContainer.classList.remove("wplyr-expanded");
        }
      });
    }

    this._bindSlider(this._refs.volSlider, {
      onStart: (clientX) => {
        this._volumeDragging = true;
        this.setVolume(this._calcVolume(clientX));
      },
      onMove: (clientX) => this.setVolume(this._calcVolume(clientX)),
      onEnd: () => {
        this._volumeDragging = false;
        if (!this._volumeExpanded) {
          this._refs.volContainer.classList.remove("wplyr-expanded");
        }
      },
      onKey: (event) => {
        event.stopPropagation();
        const step = this._config.keyboard.volumeStep;
        if (event.key === "ArrowUp" || event.key === "ArrowRight") {
          this.setVolume(Math.min(1, this._state.volume + step));
        } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
          this.setVolume(Math.max(0, this._state.volume - step));
        }
      },
    });

    let hoverRafId: number | null = null;
    let hoverRect: DOMRect | null = null;
    let hoverPreviewWidth = 0;

    const updateHover = (clientX: number): void => {
      if (!this._canSeekWithinMedia()) {
        hideHover();
        return;
      }

      if (!hoverRect) {
        hoverRect = this._refs.progressBar.getBoundingClientRect();
      }

      if (hoverRafId !== null) {
        cancelAnimationFrame(hoverRafId);
      }

      hoverRafId = requestAnimationFrame(() => {
        const currentRect = hoverRect;
        if (!currentRect) {
          return;
        }

        this._refs.hoverPreview.style.display = "flex";

        if (!hoverPreviewWidth) {
          hoverPreviewWidth = this._refs.hoverPreview.offsetWidth || 0;
        }

        const positionPixels = Math.max(0, Math.min(currentRect.width, clientX - currentRect.left));
        this._hoverPosition = (positionPixels / currentRect.width) * 100;
        this._hoverTime = this._getTimeForProgressPercentage(this._hoverPosition);

        const safePosition = Math.max(
          hoverPreviewWidth / 2,
          Math.min(currentRect.width - hoverPreviewWidth / 2, positionPixels),
        );
        this._refs.hoverPreview.style.left = `${safePosition}px`;
        this._refs.hoverTime.textContent = formatTime(this._hoverTime, (value, options) =>
          this._formatNumber(value, options),
        );

        if (
          this._thumbnailPreview &&
          this._thumbnailPreviewLoaded &&
          this._refs.thumbPreview &&
          this._hasFiniteDuration()
        ) {
          const position = getThumbnailPosition(
            this._hoverTime,
            this._state.duration,
            this._thumbnailPreview,
          );
          this._refs.thumbPreview.style.backgroundImage = `url(${this._thumbnailPreview.url})`;
          this._refs.thumbPreview.style.backgroundPosition = `-${position.x}px -${position.y}px`;
          this._refs.thumbPreview.style.width = `${this._thumbnailPreview.width}px`;
          this._refs.thumbPreview.style.height = `${this._thumbnailPreview.height}px`;
        }
      });
    };

    const hideHover = (): void => {
      this._refs.hoverPreview.style.display = "none";
      hoverRect = null;
      hoverPreviewWidth = 0;

      if (hoverRafId !== null) {
        cancelAnimationFrame(hoverRafId);
        hoverRafId = null;
      }
    };

    this._bindSlider(this._refs.progressBar, {
      onStart: (clientX) => {
        if (!this._canSeekWithinMedia()) {
          return;
        }

        this._stopProgressRAF();
        this._progressDragging = true;
        this._refs.progressBar.classList.add("wplyr-dragging");
        updateHover(clientX);
        this._seekingPosition = this._calcPct(clientX);
        this.seek(this._calcTime(clientX));
      },
      onMove: (clientX) => {
        if (!this._canSeekWithinMedia()) {
          return;
        }

        updateHover(clientX);
        this._seekingPosition = this._calcPct(clientX);
        this.seek(this._calcTime(clientX));
        this._updateProgressUI();
      },
      onEnd: (clientX) => {
        if (!this._canSeekWithinMedia()) {
          return;
        }

        this._progressDragging = false;
        this._refs.progressBar.classList.remove("wplyr-dragging");

        if (!this._progressHovering) {
          hideHover();
        }

        const time = this._calcTime(clientX);
        this._seekingPosition = this._calcPct(clientX);
        this.seek(time);
        this._lastSeekTime = time;

        this._scheduleSeekReset(time);

        if (this._state.isPlaying) {
          this._startProgressRAF();
        }
      },
      onKey: (event) => {
        event.stopPropagation();
        if (!this._canSeekWithinMedia()) {
          return;
        }

        let nextTime = this._state.currentTime;
        const step = this._config.keyboard.seekStep;
        const { start, end } = this._getSeekBounds();

        if (event.key === "ArrowRight") {
          nextTime = Math.min(end, nextTime + step);
        } else if (event.key === "ArrowLeft") {
          nextTime = Math.max(start, nextTime - step);
        } else {
          return;
        }

        this._seekingPosition = this._getProgressPercentageForTime(nextTime);
        this.seek(nextTime);
        this._lastSeekTime = nextTime;

        this._scheduleSeekReset(nextTime);
      },
    });

    listen(this._refs.progressBar, "mouseenter", () => {
      this._progressHovering = true;
    });
    listen(this._refs.progressBar, "mouseleave", () => {
      this._progressHovering = false;
      if (!this._progressDragging) {
        hideHover();
      }
    });
    listen(this._refs.progressBar, "mousemove", (event) => {
      if (this._progressDragging) {
        return;
      }

      updateHover((event as MouseEvent).clientX);
    });
  }

  private _bindSlider(
    element: HTMLElement,
    {
      onStart,
      onMove,
      onEnd,
      onKey,
    }: {
      onStart: (clientX: number) => boolean | void;
      onMove: (clientX: number) => void;
      onEnd: (clientX: number) => void;
      onKey?: (event: KeyboardEvent) => void;
    },
  ): void {
    let dragging = false;
    let activePointerId: number | null = null;

    const start = (clientX: number): void => {
      const shouldStart = onStart(clientX);
      dragging = shouldStart !== false;
    };

    const move = (clientX: number): void => {
      if (dragging) {
        onMove(clientX);
      }
    };

    const end = (clientX: number): void => {
      if (!dragging) {
        return;
      }

      dragging = false;
      onEnd(clientX);
    };

    const handlePointerDown = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      activePointerId = event.pointerId;
      element.setPointerCapture?.(event.pointerId);
      start(event.clientX);
    };

    const isActivePointer = (event: PointerEvent): boolean =>
      activePointerId === null || event.pointerId === activePointerId;

    const handlePointerMove = (event: PointerEvent): void => {
      if (!isActivePointer(event)) {
        return;
      }

      if (dragging) {
        event.preventDefault();
      }

      move(event.clientX);
    };

    const handlePointerEnd = (event: PointerEvent): void => {
      if (!isActivePointer(event)) {
        return;
      }

      end(event.clientX);
      element.releasePointerCapture?.(event.pointerId);
      activePointerId = null;
    };

    element.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerEnd);
    document.addEventListener("pointercancel", handlePointerEnd);

    this._cleanups.push(() => {
      element.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerEnd);
      document.removeEventListener("pointercancel", handlePointerEnd);
    });

    if (onKey) {
      element.addEventListener("keydown", onKey as EventListener);
      this._cleanups.push(() => element.removeEventListener("keydown", onKey as EventListener));
    }
  }

  private _calcVolume(clientX: number): number {
    const rect = this._refs.volSlider.getBoundingClientRect();
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  }

  private _calcTime(clientX: number): number {
    if (!this._canSeekWithinMedia()) {
      return 0;
    }

    const rect = this._refs.progressBar.getBoundingClientRect();
    const { start, end } = this._getSeekBounds();
    return start + clamp((clientX - rect.left) / rect.width, 0, 1) * Math.max(end - start, 0);
  }

  private _calcPct(clientX: number): number {
    if (!this._canSeekWithinMedia()) {
      return 0;
    }

    const rect = this._refs.progressBar.getBoundingClientRect();
    return clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
  }

  private _bindKeyboard(): void {
    const keyboardTarget = this._config.keyboard.global ? document : this._container;

    const handler = (event: KeyboardEvent): void => {
      if (!this._config.keyboard.enabled) {
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      if (this._config.keyboard.focusedOnly && this._config.keyboard.global) {
        const activeElement = document.activeElement;
        if (!activeElement || !this._container.contains(activeElement)) {
          return;
        }
      }

      if (!isValidPlayerKey(event.key)) {
        return;
      }

      const action = getActionFromKey(event.key);
      if (!action) {
        return;
      }

      event.preventDefault();

      switch (action) {
        case "togglePlay": {
          void this.togglePlay();
          break;
        }
        case "seekBackward":
          this.seekRelative(-this._config.keyboard.seekStep);
          this._showControls();
          break;
        case "seekForward":
          this.seekRelative(this._config.keyboard.seekStep);
          this._showControls();
          break;
        case "volumeUp":
          this.setVolume(Math.min(this._state.volume + this._config.keyboard.volumeStep, 1));
          this._showControls();
          break;
        case "volumeDown":
          this.setVolume(Math.max(this._state.volume - this._config.keyboard.volumeStep, 0));
          this._showControls();
          break;
        case "toggleFullscreen":
          void this.toggleFullscreen();
          break;
        case "toggleMute":
          this.toggleMute();
          this._showControls();
          break;
        case "toggleCaptions":
          void this._toggleSubtitleVisibility();
          break;
        case "speedUp":
          this.setPlaybackRate(
            getNextSpeed(this._state.playbackRate, "up", (this._config.speed.options as number[])),
          );
          break;
        case "speedDown":
          this.setPlaybackRate(
            getNextSpeed(this._state.playbackRate, "down", (this._config.speed.options as number[])),
          );
          break;
        default:
          if (action.startsWith("seekToPercent")) {
            const percent = Number.parseInt(action.replace("seekToPercent", ""), 10);
            this.seek(this._getTimeForProgressPercentage(percent));
          }
      }
    };

    keyboardTarget.addEventListener("keydown", handler as EventListener);
    this._cleanups.push(() =>
      keyboardTarget.removeEventListener("keydown", handler as EventListener),
    );
  }

  private _bindFullscreen(): void {
    const handler = (): void => {
      const fullscreenDocument = document as FullscreenDocument;
      this._updateFullscreenState(
        Boolean(document.fullscreenElement || fullscreenDocument.webkitFullscreenElement),
      );
    };
    const nativeEnter = (): void => this._updateFullscreenState(true);
    const nativeExit = (): void => this._updateFullscreenState(false);

    document.addEventListener("fullscreenchange", handler);
    document.addEventListener("webkitfullscreenchange", handler);
    this._video.addEventListener("webkitbeginfullscreen", nativeEnter as EventListener);
    this._video.addEventListener("webkitendfullscreen", nativeExit as EventListener);
    this._cleanups.push(() => {
      document.removeEventListener("fullscreenchange", handler);
      document.removeEventListener("webkitfullscreenchange", handler);
      this._video.removeEventListener("webkitbeginfullscreen", nativeEnter as EventListener);
      this._video.removeEventListener("webkitendfullscreen", nativeExit as EventListener);
    });
  }

  private _handleSettingsMenuClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest<HTMLElement>("[data-action]");
    if (!button) {
      return;
    }

    const action = button.dataset.action;

    switch (action) {
      case "closeSettings":
        this._closeSettings();
        break;
      case "settingsBack":
        this._settingsView = "main";
        this._renderSettings();
        break;
      case "settingsView":
        this._settingsView = (button.dataset.view as SettingsView | undefined) ?? "main";
        this._renderSettings();
        break;
      case "setQuality": {
        const quality = Number(button.dataset.quality);
        this.setQuality(quality);
        this._closeSettings();
        break;
      }
      case "setQualityAuto":
        this.setQuality(null);
        this._closeSettings();
        break;
      case "setSpeed": {
        const speed = Number(button.dataset.speed);
        this.setPlaybackRate(speed);
        this._renderSettings();
        break;
      }
      case "setSubtitle": {
        const language = button.dataset.lang || null;
        void this._setSubtitleTrack(language);
        this._renderSettings();
        break;
      }
      case "setAudio": {
        this.setAudioTrack(button.dataset.trackId || null);
        this._renderSettings();
        break;
      }
      default:
        break;
    }
  }

  private _getSettingsFocusableItems(): HTMLElement[] {
    return Array.from(
      this._refs.settingsMenu.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    );
  }

  private _focusSettingsItem(index: number): void {
    const items = this._getSettingsFocusableItems();
    if (items.length === 0) {
      return;
    }

    const safeIndex = ((index % items.length) + items.length) % items.length;
    items[safeIndex]?.focus();
  }

  private _focusFirstSettingsItem(): void {
    this._focusSettingsItem(0);
  }

  private _getSettingsFocusRestoreSelector(element: HTMLElement | null): string | null {
    if (!element?.dataset.action) {
      return null;
    }

    switch (element.dataset.action) {
      case "closeSettings":
      case "settingsBack":
      case "setQualityAuto":
        return `[data-action="${element.dataset.action}"]`;
      case "settingsView":
        return `[data-action="settingsView"][data-view="${element.dataset.view ?? ""}"]`;
      case "setQuality":
        return `[data-action="setQuality"][data-quality="${element.dataset.quality ?? ""}"]`;
      case "setSpeed":
        return `[data-action="setSpeed"][data-speed="${element.dataset.speed ?? ""}"]`;
      case "setSubtitle":
        return `[data-action="setSubtitle"][data-lang="${element.dataset.lang ?? ""}"]`;
      case "setAudio":
        return `[data-action="setAudio"][data-track-id="${element.dataset.trackId ?? ""}"]`;
      default:
        return null;
    }
  }

  private _handleSettingsMenuKeyDown(event: KeyboardEvent): void {
    if (!this._isSettingsOpen) {
      return;
    }

    const items = this._getSettingsFocusableItems();
    if (items.length === 0) {
      return;
    }

    const activeIndex = items.findIndex((item) => item === document.activeElement);
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        event.preventDefault();
        this._focusSettingsItem(activeIndex + 1);
        break;
      case "ArrowUp":
      case "ArrowLeft":
        event.preventDefault();
        this._focusSettingsItem(activeIndex <= 0 ? items.length - 1 : activeIndex - 1);
        break;
      case "Home":
        event.preventDefault();
        this._focusSettingsItem(0);
        break;
      case "End":
        event.preventDefault();
        this._focusSettingsItem(items.length - 1);
        break;
      case "Tab": {
        event.preventDefault();
        const nextIndex = activeIndex === -1 ? 0 : activeIndex + (event.shiftKey ? -1 : 1);
        this._focusSettingsItem(nextIndex);
        break;
      }
      case "Escape":
        event.preventDefault();
        this._closeSettings();
        break;
      default:
        break;
    }
  }

  private _handleDocumentPointerDown(event: MouseEvent): void {
    if (!this._isSettingsOpen) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }

    if (!this._refs.settingsMenu.contains(target) && !this._refs.settingsBtn.contains(target)) {
      this._closeSettings();
    }
  }

  private _handleDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape" && this._isSettingsOpen) {
      this._closeSettings();
    }
  }

  public async toggleFullscreen(): Promise<void> {
    if (!this._isActive()) {
      return;
    }

    if (!this._config.fullscreen.enabled) {
      return;
    }

    const fullscreenDocument = document as FullscreenDocument;
    const video = this._video as VideoWithPlatformFeatures;

    if (this._state.isFullscreen) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else {
        await fullscreenDocument.webkitExitFullscreen?.();
        video.webkitExitFullscreen?.();
      }
      return;
    }

    const fullscreenElement = this._getFullscreenElement();
    if (fullscreenElement.requestFullscreen) {
      await fullscreenElement.requestFullscreen();
    } else if (fullscreenElement.webkitRequestFullscreen) {
      await fullscreenElement.webkitRequestFullscreen?.();
    } else if (this._config.fullscreen.iosNative) {
      video.webkitEnterFullscreen?.();
      return;
    } else {
      return;
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      await orientation.lock?.("landscape");
    } catch {
      // Ignore orientation lock failures on unsupported platforms.
    }
  }

  public async play(): Promise<void> {
    if (!this._isActive()) {
      return;
    }

    try {
      await this._video.play();
      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = "playing";
      }
    } catch (error) {
      if (error instanceof DOMException) {
        if (error.name === "AbortError") {
          return;
        }

        if (error.name === "NotAllowedError") {
          this._updateState({ isLoading: false, isBuffering: false });
          this._recordError(this._createPlaybackExceptionError(error), false);
          this._updateUI();
          return;
        }

        const playbackError = this._video.error
          ? parseVideoError(this._video.error)
          : this._createPlaybackExceptionError(error);
        this._updateState({ isLoading: false, isBuffering: false });
        this._recordError(playbackError);
        return;
      }

      const parsedError = parseVideoError(this._video.error);
      this._recordError(parsedError);
    }
  }

  private _pauseWithoutEmittingEvent(): void {
    if (this._video.paused) {
      return;
    }

    this._suppressedPauseEventCount += 1;
    this._video.pause();
  }

  private _setCurrentTimeWithoutSeekEvent(time: number): void {
    if (Math.abs(this._video.currentTime - time) < 0.001) {
      return;
    }

    this._suppressedSeekEventCount += 1;
    this._video.currentTime = time;
  }

  private _syncInitialMediaSettings(): void {
    const nextMuted = this._muted;
    const nextPlaybackRate = this._state.playbackRate;
    const shouldSetVolume = !this._muted;
    const nextVolume = this._state.volume;

    if (this._video.muted !== nextMuted) {
      this._suppressedVolumeEventCount += 1;
    }
    if (shouldSetVolume && Math.abs(this._video.volume - nextVolume) > 0.001) {
      this._suppressedVolumeEventCount += 1;
    }
    if (Math.abs(this._video.playbackRate - nextPlaybackRate) > 0.001) {
      this._suppressedRateEventCount += 1;
    }

    this._video.muted = nextMuted;
    this._video.playbackRate = nextPlaybackRate;

    if (shouldSetVolume) {
      this._video.volume = nextVolume;
    }

    this._scheduleTimeout(() => {
      this._suppressedVolumeEventCount = 0;
      this._suppressedRateEventCount = 0;
    }, 0);
  }

  public pause(): void {
    if (!this._isActive()) {
      return;
    }

    this._video.pause();
  }

  public async togglePlay(): Promise<void> {
    if (!this._isActive()) {
      return;
    }

    if (this._state.isPlaying) {
      this.pause();
      return;
    }

    await this.play();
  }

  public setSource(source: PlayerSource, options: SetSourceOptions = {}): this {
    if (!this._isActive()) {
      return this;
    }

    const shouldAutoPlay = options.autoPlay ?? !this._video.paused;
    const previousSubtitle = this._state.currentSubtitle;

    this._stopProgressRAF();
    this._pauseWithoutEmittingEvent();
    this._abortSubtitleRequest();
    this._subtitleRequestId += 1;
    this._src = source;

    if ("poster" in options) {
      this._poster = options.poster ?? undefined;
    }
    if (options.aspectRatio) {
      this._aspectRatio = options.aspectRatio;
    }
    if ("subtitles" in options) {
      this._subtitles = options.subtitles ?? [];
      this._subtitleCueCache.clear();
    }
    if ("audioTracks" in options) {
      this._audioTracks = options.audioTracks ?? [];
    }
    if ("chapters" in options) {
      this._chapters = options.chapters ?? [];
    }
    if ("thumbnailPreview" in options) {
      this._thumbnailPreview = options.thumbnailPreview ?? undefined;
    }
    if ("showPosterDuringPlayback" in options) {
      this._showPosterDuringPlayback = options.showPosterDuringPlayback ?? false;
    }

    this._qualitySourcePool = this._buildQualitySourcePool();
    this._availableQualities = getAvailableQualities(this._qualitySourcePool);

    const nextQuality = this._resolveRequestedQuality(this._state.currentQuality);
    const nextPreferredSubtitleLanguage = this._resolvePreferredSubtitleLanguage(
      this._preferredSubtitleLanguage,
    );
    this._preferredSubtitleLanguage = nextPreferredSubtitleLanguage;
    const nextSubtitleLanguage = this._subtitlesVisible ? nextPreferredSubtitleLanguage : null;
    const nextAudioTrackPreference = this._getDefaultConfiguredAudioTrackId();

    this._container.style.setProperty("--wplyr-aspect-ratio", this._aspectRatio);
    this._video.style.aspectRatio = this._aspectRatio;
    this._hasPlayed = false;
    this._lastSeekTime = null;
    this._seekingPosition = null;
    this._currentCue = null;
    this._currentCueIndex = -1;
    this._currentChapter = null;
    this._currentChapterIndex = -1;
    this._subtitleCues = [];
    this._hoverPosition = 0;
    this._hoverTime = 0;
    this._readyEmitted = false;
    this._settingsStructureSignature = null;
    this._lastCtStr = null;
    this._lastDStr = null;
    this._lastProgressPct = null;
    this._lastBufferedPct = null;
    this._lastControlVisibilitySignature = null;

    this._refs.subtitleDisplay.textContent = "";
    this._refs.subtitleDisplay.style.display = "none";
    this._refs.chapterTitle.textContent = "";
    this._refs.chapterTitle.style.display = "none";
    this._refs.hoverPreview.style.display = "none";
    this._refs.progressBar.setAttribute("aria-valuemax", "0");
    this._refs.progressBar.setAttribute("aria-valuenow", "0");
    this._refs.progressBar.setAttribute(
      "aria-valuetext",
      formatTime(0, (value, options) => this._formatNumber(value, options)),
    );
    this._preferredAudioTrackId = nextAudioTrackPreference;

    this._updateState({
      isPlaying: false,
      isPaused: true,
      isEnded: false,
      isLoading: true,
      isBuffering: false,
      isLive: false,
      isAtLiveEdge: false,
      currentTime: 0,
      duration: 0,
      buffered: null,
      currentQuality: nextQuality,
      currentSubtitle: nextSubtitleLanguage,
      currentAudioTrack: null,
      error: null,
    });
    if (previousSubtitle !== nextSubtitleLanguage) {
      this._emit("subtitleChange", nextSubtitleLanguage);
    }
    this._emit("sourceChange", this._src);

    this._syncSourceElements();
    this._updateTimeDisplay();
    this._updateProgressUI();
    this._updateBuffered();
    this._updateUI();

    const loadRequestId = this._attachCurrentSource();

    if (nextSubtitleLanguage) {
      void this._loadSubtitles(nextSubtitleLanguage);
    }

    if (shouldAutoPlay) {
      this._video.addEventListener(
        "loadedmetadata",
        () => {
          if (this._mediaLoadRequestId !== loadRequestId) {
            return;
          }

          void this.play().catch(() => undefined);
        },
        { once: true },
      );
    }

    return this;
  }

  public goLive(): this {
    if (!this._isActive()) {
      return this;
    }

    this.seekToLive();
    this._announceStatus(this._t("status.liveNow"));
    this._updateLiveState(true);
    return this;
  }

  public getState(): Readonly<PlayerState> {
    if (!this._isActive()) {
      return {
        isPlaying: false,
        isPaused: true,
        isEnded: false,
        isLoading: false,
        isBuffering: false,
        isLive: false,
        isAtLiveEdge: false,
        isMuted: false,
        isFullscreen: false,
        currentTime: 0,
        duration: 0,
        buffered: null,
        volume: 1,
        playbackRate: 1,
        currentQuality: null,
        currentSubtitle: null,
        currentAudioTrack: null,
        error: null,
      };
    }

    return {
      ...this._state,
      error: this._state.error ? { ...this._state.error } : null,
    };
  }

  public getCurrentTime(): number {
    return this._isActive() ? this._state.currentTime : 0;
  }

  public getDuration(): number {
    return this._isActive() ? this._state.duration : 0;
  }

  public getVolume(): number {
    return this._isActive() ? this._state.volume : 1;
  }

  public getPlaybackRate(): number {
    return this._isActive() ? this._state.playbackRate : 1;
  }

  public getCurrentQuality(): number | null {
    return this._isActive() ? this._state.currentQuality : null;
  }

  public getAvailableQualities(): readonly number[] {
    return this._isActive() ? [...this._availableQualities] : [];
  }

  public getCurrentSubtitle(): string | null {
    return this._isActive() ? this._state.currentSubtitle : null;
  }

  public getAvailableSubtitles(): readonly SubtitleTrack[] {
    return this._isActive() ? [...this._subtitles] : [];
  }

  public getCurrentAudioTrack(): string | null {
    return this._isActive() ? this._state.currentAudioTrack : null;
  }

  public getAvailableAudioTracks(): readonly AudioTrack[] {
    return this._isActive() ? [...this._getAudioTracksForUI()] : [];
  }

  public getError(): Readonly<MediaErrorInfo> | null {
    return this._isActive() && this._state.error ? { ...this._state.error } : null;
  }

  public isPlaying(): boolean {
    return this._isActive() ? this._state.isPlaying : false;
  }

  public isMuted(): boolean {
    return this._isActive() ? this._state.isMuted : false;
  }

  public isFullscreen(): boolean {
    return this._isActive() ? this._state.isFullscreen : false;
  }

  public isLive(): boolean {
    return this._isActive() ? this._state.isLive : false;
  }

  public isCaptionsEnabled(): boolean {
    return this._isActive() && this._subtitlesVisible && this._state.currentSubtitle !== null;
  }

  public async setCaptionsEnabled(enabled: boolean): Promise<void> {
    if (!this._isActive()) {
      return;
    }

    if (!enabled) {
      await this._setSubtitleTrack(null);
      return;
    }

    const preferredLanguage = this._resolvePreferredSubtitleLanguage(
      this._preferredSubtitleLanguage,
    );
    if (!preferredLanguage) {
      return;
    }

    await this._setSubtitleTrack(preferredLanguage);
  }

  public seek(time: number): void {
    if (!this._isActive()) {
      return;
    }

    const safeTime = this._clampToSeekBounds(time);
    this._updateState({ currentTime: safeTime });
    this._video.currentTime = safeTime;
    this._updateTimeDisplay();
    this._syncPlaybackDecorations(safeTime);
    this._updateProgressUI();
  }

  public seekRelative(delta: number): void {
    if (!this._isActive()) {
      return;
    }

    this.seek(this._video.currentTime + delta);
  }

  public seekToLive(): void {
    if (!this._isActive()) {
      return;
    }

    const liveEdgeTime = this._getLiveEdgeTime();
    if (liveEdgeTime === null) {
      return;
    }

    this.seek(Math.max(this._getSeekBounds().start, liveEdgeTime - 0.5));
  }

  public async togglePip(): Promise<void> {
    if (!this._isActive()) {
      return;
    }

    if (!document.pictureInPictureEnabled) {
      this._recordError(
        this._createPlayerError("Picture-in-Picture is not supported in this browser", "source", "pip_not_supported", false),
        false,
      );
      return;
    }

    try {
      if (document.pictureInPictureElement !== this._video) {
        await this._video.requestPictureInPicture();
      } else {
        await document.exitPictureInPicture();
      }
    } catch (error) {
      if (error instanceof DOMException) {
        this._recordError(this._createPlayerError(error.message || "Picture-in-Picture failed", "source", "pip_not_supported", true), false);
      }
    }
  }

  public setVolume(volume: number): void {
    if (!this._isActive()) {
      return;
    }

    const safeVolume = clamp(volume, 0, 1);
    this._video.volume = safeVolume;
    this._video.muted = safeVolume === 0;
  }

  public toggleMute(): void {
    if (!this._isActive()) {
      return;
    }

    this._video.muted = !this._video.muted;
  }

  public setMuted(muted: boolean): void {
    if (!this._isActive()) {
      return;
    }

    this._video.muted = muted;
  }

  public setPlaybackRate(rate: number): void {
    if (!this._isActive()) {
      return;
    }

    const previousRate = this._video.playbackRate;
    this._video.playbackRate = rate;
    this._updateState({ playbackRate: rate });
    if (previousRate !== rate) {
      this._announceStatus(this._t("status.speedChanged", { speed: this._formatPlaybackRate(rate) }));
      this._emit("speedChange", rate);
    }
  }

  public retry(): void {
    if (!this._isActive()) {
      return;
    }

    this._lastErrorReason = null;
    this._lastRenderedErrorReason = null;
    this._updateState({ error: null, isLoading: true, isBuffering: false, isEnded: false });
    this._updateUI();
    this._attachCurrentSource();
  }

  public reload(): void {
    if (!this._isActive()) {
      return;
    }

    this.retry();
  }

  public clearError(): void {
    if (!this._isActive() || !this._state.error) {
      return;
    }

    this._lastErrorReason = null;
    this._lastRenderedErrorReason = null;
    this._updateState({ error: null });
    this._updateUI();
  }

  public setQuality(quality: number | null): void {
    if (!this._isActive()) {
      return;
    }

    const currentTime = this._video.currentTime;
    const wasPlaying = !this._video.paused;
    const nextQuality = this._resolveRequestedQuality(quality);

    if (nextQuality === this._state.currentQuality) {
      return;
    }

    if (this._setHlsQuality(nextQuality)) {
      this._emit("qualityChange", nextQuality);
      return;
    }

    this._updateState({ currentQuality: nextQuality, isLoading: true });
    this._updateUI();
    const loadRequestId = this._attachCurrentSource();

    this._video.addEventListener(
      "loadedmetadata",
      () => {
        if (this._mediaLoadRequestId !== loadRequestId) {
          return;
        }

        const safeTime = this._clampToSeekBounds(currentTime);
        this._setCurrentTimeWithoutSeekEvent(safeTime);
        this._syncPlaybackTime(safeTime);

        if (wasPlaying) {
          void this._video.play().catch(() => undefined);
        }
      },
      { once: true },
    );
    this._emit("qualityChange", nextQuality);
  }

  public setAudioTrack(trackId: string | null): void {
    if (!this._isActive()) {
      return;
    }

    this._preferredAudioTrackId = trackId;
    this._applyPreferredAudioTrack();
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  public captureProfileSnapshot(): PlayerProfileSnapshot {
    if (!this._isActive()) {
      return {
        timestamp: Date.now(),
        sourceType: typeof this._src === "string" ? "single" : "quality-list",
        isSettingsOpen: false,
        hasPlayed: false,
        subtitleCueCount: 0,
        chapterCount: 0,
        audioTrackCount: 0,
        qualityCount: 0,
        bufferedRanges: 0,
        dom: {
          totalNodes: 0,
          controlNodes: 0,
          settingsNodes: 0,
        },
        metrics: {
          uiUpdateCount: 0,
          settingsRenderCount: 0,
          timeDisplayUpdateCount: 0,
          progressUpdateCount: 0,
          sourceAttachCount: 0,
          subtitleLoadCount: 0,
          errorCount: 0,
          hlsNetworkRetryCount: 0,
          hlsMediaRecoveryCount: 0,
          lastSourceAttachDurationMs: null,
          lastSubtitleLoadDurationMs: null,
          liveLatencyMs: null,
        },
        state: {
          isPlaying: false,
          isPaused: true,
          isEnded: false,
          isLoading: false,
          isBuffering: false,
          isLive: false,
          isMuted: false,
          isFullscreen: false,
          currentTime: 0,
          duration: 0,
          playbackRate: 1,
          currentQuality: null,
          currentSubtitle: null,
          currentAudioTrack: null,
        },
      };
    }

    return {
      timestamp: Date.now(),
      sourceType: typeof this._src === "string" ? "single" : "quality-list",
      isSettingsOpen: this._isSettingsOpen,
      hasPlayed: this._hasPlayed,
      subtitleCueCount: this._subtitleCues.length,
      chapterCount: this._chapters.length,
      audioTrackCount: this._getAudioTracksForUI().length,
      qualityCount: this._availableQualities.length,
      bufferedRanges: this._state.buffered?.length ?? 0,
      dom: {
        totalNodes: this._container.querySelectorAll("*").length,
        controlNodes: this._refs.controls?.querySelectorAll("*").length ?? 0,
        settingsNodes: this._refs.settingsMenu?.querySelectorAll("*").length ?? 0,
      },
      metrics: {
        uiUpdateCount: this._uiUpdateCount,
        settingsRenderCount: this._settingsRenderCount,
        timeDisplayUpdateCount: this._timeDisplayUpdateCount,
        progressUpdateCount: this._progressUpdateCount,
        sourceAttachCount: this._sourceAttachCount,
        subtitleLoadCount: this._subtitleLoadCount,
        errorCount: this._errorCount,
        hlsNetworkRetryCount: this._totalHlsNetworkRetries,
        hlsMediaRecoveryCount: this._totalHlsMediaRecoveries,
        lastSourceAttachDurationMs: this._lastSourceAttachDurationMs,
        lastSubtitleLoadDurationMs: this._lastSubtitleLoadDurationMs,
        liveLatencyMs: this._state.isLive ? this._getLiveLatency() : null,
      },
      state: {
        isPlaying: this._state.isPlaying,
        isPaused: this._state.isPaused,
        isEnded: this._state.isEnded,
        isLoading: this._state.isLoading,
        isBuffering: this._state.isBuffering,
        isLive: this._state.isLive,
        isMuted: this._state.isMuted,
        isFullscreen: this._state.isFullscreen,
        currentTime: this._state.currentTime,
        duration: this._state.duration,
        playbackRate: this._state.playbackRate,
        currentQuality: this._state.currentQuality,
        currentSubtitle: this._state.currentSubtitle,
        currentAudioTrack: this._state.currentAudioTrack,
      },
    };
  }

  public reset(): void {
    if (!this._isActive()) {
      return;
    }

    this.pause();
    this.clearError();
    this._resetPlaybackPosition();
    this._updateUI();
  }

  private _handleSkip(delta: number, side: "left" | "right"): void {
    if (!this._canSeekWithinMedia()) {
      return;
    }

    this.seekRelative(delta);
    const target = side === "left" ? this._refs.tapLeft : this._refs.tapRight;
    target.classList.add("wplyr-animate");
    this._scheduleTimeout(() => target.classList.remove("wplyr-animate"), 400);
  }

  private _handleVideoClick(event: MouseEvent | TouchEvent): void {
    if (this._state.isLoading) {
      return;
    }

    const isTouchInteraction = "touches" in event || window.matchMedia("(pointer: coarse)").matches;

    if (!isTouchInteraction) {
      if (this._config.controls.clickToPlay) {
        void this.togglePlay();
      } else {
        this._showControls();
      }
      return;
    }

    const now = Date.now();
    const clientX =
      "changedTouches" in event ? (event.changedTouches[0]?.clientX ?? 0) : event.clientX;
    const width = this._container.clientWidth || 1;
    const relativePosition = (clientX - this._container.getBoundingClientRect().left) / width;

    if (this._lastTap && now - this._lastTap.time < 300) {
      if (relativePosition <= 0.3) {
        this._handleSkip(-this._skipTime, "left");
      } else if (relativePosition >= 0.7) {
        this._handleSkip(this._skipTime, "right");
      } else if (this._config.controls.doubleClickToFullscreen) {
        void this.toggleFullscreen();
      }

      this._lastTap = null;
      return;
    }

    this._lastTap = { time: now, x: clientX };

    this._scheduleTimeout(() => {
      if (this._lastTap?.time === now) {
        this._showControls();
        if (this._config.controls.clickToPlay) {
          void this.togglePlay();
        }
        this._lastTap = null;
      }
    }, 300);
  }

  private _getFullscreenElement(): FullscreenElement {
    if (this._config.fullscreen.container) {
      const configuredTarget = document.querySelector<HTMLElement>(
        this._config.fullscreen.container,
      );
      if (configuredTarget) {
        return configuredTarget as FullscreenElement;
      }
    }

    return this._container as FullscreenElement;
  }

  private _buildQualitySourcePool(): PlayerSource {
    if (typeof this._src === "string") {
      return this._src;
    }

    if (this._config.quality.options.length === 0) {
      return this._src;
    }

    const allowedQualities = new Set(this._config.quality.options);
    const filteredSources = this._src.filter((source) => allowedQualities.has(source.quality));
    return filteredSources.length > 0 ? filteredSources : this._src;
  }

  private _resolveAvailableQuality(requestedQuality: number | null): number | null {
    if (this._availableQualities.length === 0) {
      return null;
    }

    if (requestedQuality === null) {
      return null;
    }

    if (requestedQuality !== null && this._availableQualities.includes(requestedQuality)) {
      return requestedQuality;
    }

    if (this._availableQualities.includes(this._config.quality.fallbackQuality)) {
      return this._config.quality.fallbackQuality;
    }

    return this._availableQualities[0] ?? null;
  }

  private _resolveForcedQuality(): number | null {
    return this._resolveAvailableQuality(
      this._config.quality.defaultQuality === "auto"
        ? this._config.quality.fallbackQuality
        : this._config.quality.defaultQuality,
    );
  }

  private _resolveRequestedQuality(requestedQuality: number | null): number | null {
    if (this._config.quality.forceQuality) {
      return this._resolveForcedQuality();
    }

    return this._resolveAvailableQuality(requestedQuality);
  }

  private _resolveInitialQuality(): number | null {
    return this._resolveRequestedQuality(
      this._config.quality.defaultQuality === "auto" ? null : this._config.quality.defaultQuality,
    );
  }

  private _getVideoSourceUrlForQuality(quality: number | null): string {
    return getVideoSourceUrl(this._qualitySourcePool, quality ?? undefined);
  }

  private _hasFiniteDuration(duration = this._state.duration): boolean {
    return Number.isFinite(duration) && duration > 0;
  }

  private _canSeekWithinMedia(): boolean {
    const seekableRange = this._getSeekableRange();
    return (
      Boolean(seekableRange && seekableRange.end > seekableRange.start) || this._hasFiniteDuration()
    );
  }

  private _getProgressPercentageForTime(time: number): number {
    const seekableRange = this._getSeekableRange();
    if (seekableRange && seekableRange.end > seekableRange.start) {
      return clamp(
        ((time - seekableRange.start) / (seekableRange.end - seekableRange.start)) * 100,
        0,
        100,
      );
    }

    return this._hasFiniteDuration() ? clamp((time / this._state.duration) * 100, 0, 100) : 0;
  }

  private _isMobileViewport(): boolean {
    return window.matchMedia("(pointer: coarse), (max-width: 768px)").matches;
  }

  private _shouldHideControlsOnMobile(): boolean {
    return this._config.controls.hideOnMobile && this._isMobileViewport();
  }

  private _getControlVisibilityBreakpoint(): ControlVisibilityBreakpoint {
    const width = this._container.clientWidth || window.innerWidth;
    if (width >= 1280) {
      return "xl";
    }
    if (width >= 960) {
      return "lg";
    }
    if (width >= 640) {
      return "md";
    }
    if (width >= 400) {
      return "sm";
    }
    return "base";
  }

  private _isControlVisible(
    key: ControlVisibilityKey,
    currentBreakpoint = this._getControlVisibilityBreakpoint(),
  ): boolean {
    const rule = this._config.controls.visibility[key];
    if (!rule) {
      return true;
    }

    const breakpointOrder: ControlVisibilityBreakpoint[] = ["base", "sm", "md", "lg", "xl"];
    const hasBreakpointRule = breakpointOrder.some((breakpoint) => rule[breakpoint] !== undefined);
    if (hasBreakpointRule) {
      let resolved = rule.base;
      for (const breakpoint of breakpointOrder) {
        if (breakpointOrder.indexOf(breakpoint) > breakpointOrder.indexOf(currentBreakpoint)) {
          break;
        }
        if (rule[breakpoint] !== undefined) {
          resolved = rule[breakpoint];
        }
      }

      return resolved ?? true;
    }

    const isMobile = this._isMobileViewport();
    return isMobile ? (rule.mobile ?? true) : (rule.desktop ?? true);
  }

  private _getControlVisibilityState(): Record<ControlVisibilityKey, boolean> & {
    signature: string;
  } {
    const breakpoint = this._getControlVisibilityBreakpoint();
    const state = {
      skip: this._isControlVisible("skip", breakpoint),
      volume: this._isControlVisible("volume", breakpoint),
      time: this._isControlVisible("time", breakpoint),
      settings: this._isControlVisible("settings", breakpoint),
      fullscreen: this._isControlVisible("fullscreen", breakpoint) && this._canUseFullscreen(),
      pip: this._isControlVisible("pip", breakpoint),
      live: this._isControlVisible("live", breakpoint),
    };

    return {
      ...state,
      signature: `${breakpoint}:${Number(state.skip)}${Number(state.volume)}${Number(state.time)}${Number(state.settings)}${Number(state.fullscreen)}${Number(state.pip)}${Number(state.live)}`,
    };
  }

  private _applyControlVisibility(): void {
    const visibility = this._getControlVisibilityState();
    if (visibility.signature === this._lastControlVisibilitySignature) {
      return;
    }

    this._lastControlVisibilitySignature = visibility.signature;

    const setDisplay = (ref: string, visible: boolean): void => {
      const element = this._refs[ref];
      if (!element) {
        return;
      }

      element.style.display = visible ? "" : "none";
    };

    setDisplay("skipBack", visibility.skip);
    setDisplay("skipFwd", visibility.skip);
    setDisplay("volumeControl", visibility.volume);
    setDisplay("timeDisplay", visibility.time);
    setDisplay("settingsBtn", visibility.settings);
    setDisplay("fsBtn", visibility.fullscreen);
    setDisplay("pipBtn", visibility.pip);

    if (this._refs.liveBadge) {
      if (!visibility.live) {
        this._refs.liveBadge.style.display = "none";
      }
    }

    if (!visibility.settings && this._isSettingsOpen) {
      this._closeSettings();
    }
  }

  private _syncResponsiveControls(): void {
    if (!this._config.controls.enabled) {
      return;
    }

    this._applyControlVisibility();

    if (this._shouldHideControlsOnMobile()) {
      this._setControlsVisible(false);
      return;
    }

    if (!this._controlsVisible) {
      this._showControls();
    }
  }

  private _scheduleTimeout(callback: () => void, delay: number): number {
    const timeoutId = window.setTimeout(() => {
      this._timeouts.delete(timeoutId);
      if (this._destroyed) {
        return;
      }
      callback();
    }, delay);
    this._timeouts.add(timeoutId);
    return timeoutId;
  }

  private _clearTimeout(timeoutId: number | null): void {
    if (timeoutId === null) {
      return;
    }

    window.clearTimeout(timeoutId);
    this._timeouts.delete(timeoutId);
  }

  private _clearAllTimeouts(): void {
    for (const timeoutId of this._timeouts) {
      window.clearTimeout(timeoutId);
    }

    this._timeouts.clear();
  }

  private _scheduleSeekReset(expectedTime: number): void {
    this._scheduleTimeout(() => {
      if (this._lastSeekTime === expectedTime) {
        this._lastSeekTime = null;
        this._seekingPosition = null;
      }
    }, 2000);
  }

  private _syncPlaybackTime(currentTime: number): void {
    this._updateState({ currentTime });
    this._updateLiveState();
    this._updateTimeDisplay();
  }

  private _syncPlaybackDecorations(currentTime = this._video.currentTime): void {
    this._updateSubtitleCue(currentTime);
    this._updateChapter(currentTime);
  }

  private _getPreferredSubtitleLanguages(): string[] {
    const navigatorLanguages = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    return expandLanguagePreferences(navigatorLanguages);
  }

  private _matchSubtitleTrackFromLanguages(languages: readonly string[]): string | null {
    for (const language of languages) {
      const matchedTrack = this._subtitles.find((track) =>
        getLanguageFallbackChain(track.srcLang).includes(language),
      );
      if (matchedTrack) {
        return matchedTrack.srcLang;
      }
    }

    return null;
  }

  private _findCueIndexAtTime(currentTime: number): number {
    let low = 0;
    let high = this._subtitleCues.length - 1;

    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const cue = this._subtitleCues[middle];
      if (!cue) {
        break;
      }

      if (currentTime < cue.startTime) {
        high = middle - 1;
        continue;
      }

      if (currentTime > cue.endTime) {
        low = middle + 1;
        continue;
      }

      return middle;
    }

    return -1;
  }

  private _findChapterIndexAtTime(currentTime: number): number {
    let low = 0;
    let high = this._chapters.length - 1;

    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const chapter = this._chapters[middle];
      if (!chapter) {
        break;
      }

      if (currentTime < chapter.startTime) {
        high = middle - 1;
        continue;
      }

      if (currentTime >= chapter.endTime) {
        low = middle + 1;
        continue;
      }

      return middle;
    }

    return -1;
  }

  private _canUseFullscreen(): boolean {
    if (!this._config.fullscreen.enabled) {
      return false;
    }

    const fullscreenElement = this._getFullscreenElement();
    const fullscreenDocument = document as FullscreenDocument;
    if (
      document.fullscreenEnabled ||
      typeof fullscreenElement.webkitRequestFullscreen === "function" ||
      typeof fullscreenDocument.webkitExitFullscreen === "function"
    ) {
      return true;
    }

    const video = this._video as VideoWithPlatformFeatures;
    return this._config.fullscreen.iosNative && typeof video.webkitEnterFullscreen === "function";
  }

  private _updateFullscreenState(isFullscreen: boolean): void {
    this._state.isFullscreen = isFullscreen;
    this._container.classList.toggle("wplyr-fullscreen", isFullscreen);
    this._refs.fsBtn.innerHTML = isFullscreen ? Icons.exitFullscreen : Icons.fullscreen;
    this._refs.fsBtn.setAttribute(
      "aria-label",
      isFullscreen ? this._t("controls.exitFullscreen") : this._t("controls.enterFullscreen"),
    );

    if (isFullscreen) {
      this._emit("enterFullscreen");
    } else {
      this._emit("exitFullscreen");
    }
  }

  private _showControls(): void {
    if (!this._config.controls.enabled) {
      return;
    }

    const now = Date.now();

    if (this._controlsVisible && now - this._lastShowTime < 100) {
      return;
    }

    this._lastShowTime = now;
    this._setControlsVisible(true);
    this._clearTimeout(this._controlsTimeout);
    this._controlsTimeout = null;

    if (
      this._state.isPlaying &&
      this._config.controls.autohide &&
      !this._shouldKeepControlsVisible()
    ) {
      this._controlsTimeout = this._scheduleTimeout(
        () => this._setControlsVisible(false),
        this._config.controls.autohideDelay,
      );
    }
  }

  private _setControlsVisible(visible: boolean): void {
    if (!this._config.controls.enabled) {
      this._controlsVisible = false;
      this._container.classList.add("wplyr-controls-hidden");
      return;
    }

    if (!visible && this._shouldKeepControlsVisible()) {
      visible = true;
    }

    if (this._controlsVisible === visible) {
      return;
    }

    this._controlsVisible = visible;
    this._container.classList.toggle("wplyr-controls-hidden", !visible);

    if (!visible) {
      this._closeSettings();
      this._emit("controlsHidden");
      return;
    }

    this._emit("controlsShown");
  }

  private _shouldKeepControlsVisible(): boolean {
    return Boolean(this._state.error) && this._isMobileViewport();
  }

  private _toggleSettings(): void {
    if (!this._config.controls.enabled) {
      return;
    }

    if (this._isSettingsOpen) {
      this._closeSettings();
      return;
    }

    this._openSettings();
  }

  private _openSettings(): void {
    this._lastFocusedElementBeforeSettings =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : this._refs.settingsBtn;
    this._isSettingsOpen = true;
    this._settingsView = "main";
    this._renderSettings();
    this._refs.settingsMenu.style.display = "flex";
    this._refs.settingsBtn.setAttribute("aria-expanded", "true");
    this._focusFirstSettingsItem();
  }

  private _closeSettings(): void {
    this._isSettingsOpen = false;
    this._refs.settingsMenu.style.display = "none";
    this._refs.settingsBtn.setAttribute("aria-expanded", "false");
    const previousFocusTarget = this._lastFocusedElementBeforeSettings;
    const nextFocusTarget =
      previousFocusTarget &&
      previousFocusTarget.isConnected &&
      !this._refs.settingsMenu.contains(previousFocusTarget)
        ? previousFocusTarget
        : this._refs.settingsBtn;
    nextFocusTarget.focus();
    this._lastFocusedElementBeforeSettings = null;
  }

  private _getSettingsRenderContext(): Parameters<typeof renderSettingsTemplate>[0] {
    const qualityOptions = this._config.quality.forceQuality ? [] : this._availableQualities;
    const settingsState =
      this._state.currentAudioTrack === null && this._preferredAudioTrackId !== null
        ? { ...this._state, currentAudioTrack: this._preferredAudioTrackId }
        : this._state;
    return {
      view: this._settingsView,
      availableQualities: qualityOptions,
      allowAutoQuality: !this._config.quality.forceQuality,
      speedOptions: this._config.speed.options,
      state: settingsState,
      subtitles: this._config.captions.enabled ? this._subtitles : [],
      audioTracks: this._getAudioTracksForUI(),
      t: this._t,
      formatNumber: (value) => this._formatNumber(value),
      formatPlaybackRate: (value) => this._formatPlaybackRate(value),
      formatQualityValue: (value) => this._formatQualityValue(value),
    };
  }

  private _getSettingsStructureSignature(
    context: Parameters<typeof renderSettingsTemplate>[0],
  ): string {
    return [
      context.view,
      context.allowAutoQuality ? "auto" : "manual",
      context.availableQualities.join(","),
      context.speedOptions.join(","),
      context.subtitles.map((track) => `${track.srcLang}:${track.label}`).join("|"),
      context.audioTracks.map((track) => `${track.id}:${track.label}`).join("|"),
    ].join("::");
  }

  private _setSettingsSummaryValue(
    key: "quality" | "speed" | "subtitles" | "audio",
    value: string,
  ): boolean {
    const element = this._refs.settingsMenu.querySelector<HTMLElement>(
      `[data-setting-summary="${key}"]`,
    );
    if (!element) {
      return false;
    }

    if (element.textContent !== value) {
      element.textContent = value;
    }

    return true;
  }

  private _patchSettingsOptionGroup(
    group: "quality" | "speed" | "subtitles" | "audio",
    activeValue: string,
  ): boolean {
    const items = this._refs.settingsMenu.querySelectorAll<HTMLElement>(
      `[data-setting-option-group="${group}"]`,
    );
    if (items.length === 0) {
      return false;
    }

    for (const item of items) {
      const isActive = (item.dataset.settingOptionValue ?? "") === activeValue;
      item.classList.toggle("wplyr-active", isActive);
      item.setAttribute("aria-checked", String(isActive));
    }

    return true;
  }

  private _patchSettings(context: Parameters<typeof renderSettingsTemplate>[0]): boolean {
    switch (context.view) {
      case "main": {
        const qualityPatched =
          context.availableQualities.length === 0 ||
          this._setSettingsSummaryValue(
            "quality",
            context.state.currentQuality
              ? getQualityLabel(context.state.currentQuality, context.formatQualityValue)
              : this._t("settings.auto"),
          );
        const speedPatched = this._setSettingsSummaryValue(
          "speed",
          context.formatPlaybackRate(context.state.playbackRate),
        );
        const subtitlePatched =
          context.subtitles.length === 0 ||
          this._setSettingsSummaryValue(
            "subtitles",
            context.state.currentSubtitle
              ? (context.subtitles.find((track) => track.srcLang === context.state.currentSubtitle)
                  ?.label ?? this._t("settings.enabled"))
              : this._t("settings.off"),
          );
        const audioPatched =
          context.audioTracks.length <= 1 ||
          this._setSettingsSummaryValue(
            "audio",
            context.audioTracks.find((track) => track.id === context.state.currentAudioTrack)
              ?.label ?? this._t("settings.default"),
          );
        return qualityPatched && speedPatched && subtitlePatched && audioPatched;
      }
      case "quality":
        return this._patchSettingsOptionGroup(
          "quality",
          context.state.currentQuality === null ? "auto" : String(context.state.currentQuality),
        );
      case "speed":
        return this._patchSettingsOptionGroup("speed", String(context.state.playbackRate));
      case "subtitles":
        return this._patchSettingsOptionGroup("subtitles", context.state.currentSubtitle ?? "off");
      case "audio":
        return this._patchSettingsOptionGroup("audio", context.state.currentAudioTrack ?? "");
      default:
        return false;
    }
  }

  private _renderSettings(): void {
    this._settingsRenderCount += 1;
    const context = this._getSettingsRenderContext();
    const nextStructureSignature = this._getSettingsStructureSignature(context);
    if (
      nextStructureSignature === this._settingsStructureSignature &&
      this._refs.settingsMenu.childElementCount > 0 &&
      this._patchSettings(context)
    ) {
      return;
    }

    const activeSettingsElement = this._refs.settingsMenu.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
    const restoreSelector = this._getSettingsFocusRestoreSelector(activeSettingsElement);
    this._refs.settingsMenu.innerHTML = renderSettingsTemplate(context);
    this._settingsStructureSignature = nextStructureSignature;
    if (this._isSettingsOpen && activeSettingsElement) {
      const restoreTarget = restoreSelector
        ? this._refs.settingsMenu.querySelector<HTMLElement>(restoreSelector)
        : null;
      (restoreTarget ?? this._getSettingsFocusableItems()[0] ?? this._refs.settingsMenu).focus();
    }
  }

  private async _setSubtitleTrack(language: string | null): Promise<void> {
    if (!this._config.captions.enabled) {
      return;
    }

    if (!language) {
      this._abortSubtitleRequest();
      this._subtitleRequestId += 1;
      this._preferredSubtitleLanguage =
        this._state.currentSubtitle ?? this._preferredSubtitleLanguage;
      this._subtitlesVisible = false;
      this._setCurrentSubtitle(null);
      this._subtitleCues = [];
      this._currentCue = null;
      this._currentCueIndex = -1;
      this._refs.subtitleDisplay.textContent = "";
      this._refs.subtitleDisplay.style.display = "none";
      if (this._isSettingsOpen) {
        this._renderSettings();
      }
      this._emit("captionsDisabled");
      return;
    }

    this._subtitlesVisible = true;
    const didLoad = await this._loadSubtitles(language);
    if (didLoad) {
      this._preferredSubtitleLanguage = language;
      if (this._isSettingsOpen) {
        this._renderSettings();
      }
      this._emit("captionsEnabled");
    }
  }

  private async _toggleSubtitleVisibility(): Promise<void> {
    if (!this._config.captions.enabled || this._subtitles.length === 0) {
      return;
    }

    this._subtitlesVisible = !this._subtitlesVisible;

    if (this._subtitlesVisible) {
      this._currentCue = null;
      this._currentCueIndex = -1;
      const preferredLanguage = this._resolvePreferredSubtitleLanguage(
        this._preferredSubtitleLanguage,
      );
      if (preferredLanguage) {
        const didLoad =
          this._preferredSubtitleLanguage === preferredLanguage && this._subtitleCues.length > 0
            ? true
            : await this._loadSubtitles(preferredLanguage);
        if (didLoad) {
          this._setCurrentSubtitle(preferredLanguage);
          this._updateSubtitleCue();
          if (this._isSettingsOpen) {
            this._renderSettings();
          }
          this._emit("captionsEnabled");
        }
      }
      return;
    }

    this._abortSubtitleRequest();
    this._subtitleRequestId += 1;
    this._preferredSubtitleLanguage =
      this._state.currentSubtitle ?? this._preferredSubtitleLanguage;
    this._setCurrentSubtitle(null);
    this._refs.subtitleDisplay.style.display = "none";
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
    this._emit("captionsDisabled");
  }

  private _resolvePreferredSubtitleLanguage(currentLanguage: string | null): string | null {
    if (!this._config.captions.enabled || this._subtitles.length === 0) {
      return null;
    }

    if (currentLanguage && this._subtitles.some((track) => track.srcLang === currentLanguage)) {
      return currentLanguage;
    }

    if (this._config.captions.defaultLanguage === "auto") {
      const browserLanguageMatch = this._matchSubtitleTrackFromLanguages(
        this._getPreferredSubtitleLanguages(),
      );
      if (browserLanguageMatch) {
        return browserLanguageMatch;
      }
    }

    if (
      this._config.captions.defaultLanguage !== "auto" &&
      this._subtitles.some((track) => track.srcLang === this._config.captions.defaultLanguage)
    ) {
      return this._config.captions.defaultLanguage;
    }

    return (
      this._subtitles.find((track) => track.default)?.srcLang ?? this._subtitles[0]?.srcLang ?? null
    );
  }

  private async _handleLanguageChange(): Promise<void> {
    if (this._config.i18n.locale === "auto") {
      this._refreshLocalizedUI();
    }

    if (!this._config.captions.updateOnLanguageChange || this._subtitles.length === 0) {
      return;
    }

    const preferredLanguage = this._resolvePreferredSubtitleLanguage(null);
    if (!preferredLanguage) {
      return;
    }

    if (this._subtitlesVisible) {
      await this._setSubtitleTrack(preferredLanguage);
      return;
    }

    this._preferredSubtitleLanguage = preferredLanguage;
    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  private _getSubtitleTrackCacheKey(track: SubtitleTrack): string {
    return `${track.srcLang}:${track.src}`;
  }

  private async _loadSubtitles(language: string): Promise<boolean> {
    const subtitleLoadStartedAt = performance.now();
    this._subtitleLoadCount += 1;
    this._abortSubtitleRequest();
    const abortController = new AbortController();
    this._subtitleAbortController = abortController;
    const requestId = ++this._subtitleRequestId;
    const track = this._subtitles.find((item) => item.srcLang === language);
    if (!track) {
      if (this._subtitleAbortController === abortController) {
        this._subtitleAbortController = null;
      }
      if (requestId === this._subtitleRequestId) {
        this._setCurrentSubtitle(null);
        this._subtitlesVisible = false;
      }
      this._subtitleCues = [];
      return false;
    }

    const cacheKey = this._getSubtitleTrackCacheKey(track);
    try {
      const cachedCues = this._subtitleCueCache.get(cacheKey);
      const cues = cachedCues ?? (await loadSubtitleCues(track, { signal: abortController.signal }));
      if (this._subtitleAbortController === abortController) {
        this._subtitleAbortController = null;
      }
      if (requestId !== this._subtitleRequestId) {
        return false;
      }

      if (!cachedCues) {
        this._subtitleCueCache.set(cacheKey, cues);
      }
      this._lastSubtitleLoadDurationMs = performance.now() - subtitleLoadStartedAt;
      this._subtitleCues = cues;
      this._preferredSubtitleLanguage = language;
      this._setCurrentSubtitle(language);
      this._currentCue = null;
      this._currentCueIndex = -1;
      this._updateSubtitleCue();
      return true;
    } catch (error) {
      if (this._subtitleAbortController === abortController) {
        this._subtitleAbortController = null;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        return false;
      }
      if (requestId !== this._subtitleRequestId) {
        return false;
      }

      this._subtitleCues = [];
      this._currentCue = null;
      this._currentCueIndex = -1;
      this._setCurrentSubtitle(null);
      this._subtitlesVisible = false;
      this._refs.subtitleDisplay.textContent = "";
      this._refs.subtitleDisplay.style.display = "none";
      this._lastSubtitleLoadDurationMs = performance.now() - subtitleLoadStartedAt;
      this._recordError(
        this._createPlayerError("Subtitle track failed to load", "source", "subtitle_load_failed", true),
        false,
      );
      return false;
    }
  }

  private _updateSubtitleCue(currentTime = this._video.currentTime): void {
    if (!this._hasPlayed || !this._subtitlesVisible || !this._state.currentSubtitle) {
      this._currentCue = null;
      this._currentCueIndex = -1;
      this._refs.subtitleDisplay.style.display = "none";
      return;
    }

    if (
      this._currentCue &&
      currentTime >= this._currentCue.startTime &&
      currentTime <= this._currentCue.endTime
    ) {
      if (this._refs.subtitleDisplay.style.display === "none") {
        this._refs.subtitleDisplay.style.display = "";
      }
      return;
    }

    const nextCueIndex = this._findCueIndexAtTime(currentTime);
    if (nextCueIndex === -1) {
      this._currentCue = null;
      this._currentCueIndex = -1;
      this._refs.subtitleDisplay.style.display = "none";
      return;
    }

    if (nextCueIndex === this._currentCueIndex && this._currentCue) {
      if (this._refs.subtitleDisplay.style.display === "none") {
        this._refs.subtitleDisplay.style.display = "";
      }
      return;
    }

    this._currentCueIndex = nextCueIndex;
    this._currentCue = this._subtitleCues[nextCueIndex] ?? null;

    if (this._currentCue) {
      if (this._refs.subtitleDisplay.textContent !== this._currentCue.text) {
        this._refs.subtitleDisplay.textContent = this._currentCue.text;
      }
      this._refs.subtitleDisplay.style.display = "";
      return;
    }

    this._refs.subtitleDisplay.style.display = "none";
  }

  private _updateState(updates: Partial<PlayerState>): void {
    Object.assign(this._state, updates);
  }

  private _setProgressPercentage(percentage: number): void {
    if (this._lastProgressPct === percentage) {
      return;
    }

    const cssValue = `${percentage}%`;
    this._refs.progressFill.style.width = cssValue;
    this._refs.progressThumb.style.left = cssValue;
    this._lastProgressPct = percentage;
  }

  private _setBufferedPercentage(percentage: number): void {
    if (this._lastBufferedPct === percentage) {
      return;
    }

    this._refs.progressBuffered.style.width = `${percentage}%`;
    this._lastBufferedPct = percentage;
  }

  private _setVolumePercentage(percentage: number): void {
    if (this._lastVolumePct === percentage) {
      return;
    }

    const cssValue = `${percentage}%`;
    this._refs.volFill.style.width = cssValue;
    this._refs.volThumb.style.left = cssValue;
    this._lastVolumePct = percentage;
  }

  private _resetPlaybackPosition(): void {
    this._setCurrentTimeWithoutSeekEvent(0);
    this._lastSeekTime = null;
    this._seekingPosition = null;
    this._currentCue = null;
    this._currentCueIndex = -1;
    this._currentChapter = null;
    this._currentChapterIndex = -1;
    this._updateState({ currentTime: 0, isEnded: false });
    this._updateTimeDisplay();
    this._updateProgressUI();
    this._updateSubtitleCue();
    this._updateChapter();
    this._updateMediaSessionPosition();
  }

  private _updateUI(): void {
    this._uiUpdateCount += 1;
    const { error, isBuffering, isLoading, isPlaying } = this._state;
    const controlsEnabled = this._config.controls.enabled;
    const controlVisibility = this._getControlVisibilityState();

    const nextLoaderDisplay = (isLoading || isBuffering) && !error ? "" : "none";
    if (this._refs.loader.style.display !== nextLoaderDisplay) {
      this._refs.loader.style.display = nextLoaderDisplay;
    }

    const nextErrorDisplay = error ? "" : "none";
    if (this._refs.errorOverlay.style.display !== nextErrorDisplay) {
      if (nextErrorDisplay === "none") {
        this._restoreFocusAfterErrorOverlay();
      }
      this._refs.errorOverlay.style.display = nextErrorDisplay;
    }
    this._container.classList.toggle("wplyr-has-error", Boolean(error));

    if (error) {
      this._refs.errorMsg.textContent = error.message;
    }

    const nextControlsDisplay = controlsEnabled ? "" : "none";
    if (this._refs.controls.style.display !== nextControlsDisplay) {
      this._refs.controls.style.display = nextControlsDisplay;
    }
    if (!controlsEnabled) {
      this._closeSettings();
      this._container.classList.add("wplyr-controls-hidden");
    } else if (this._shouldHideControlsOnMobile() && !this._isSettingsOpen) {
      this._container.classList.toggle("wplyr-controls-hidden", !this._controlsVisible);
    }

    this._applyControlVisibility();

    const nextBigPlayDisplay =
      !isPlaying &&
      !isLoading &&
      !isBuffering &&
      !error &&
      (controlsEnabled || this._config.controls.clickToPlay)
        ? ""
        : "none";
    if (this._refs.bigPlay.style.display !== nextBigPlayDisplay) {
      this._refs.bigPlay.style.display = nextBigPlayDisplay;
    }
    this._refs.playPause.innerHTML = isPlaying
      ? Icons.pause
      : `<span style="display:flex;align-items:center;justify-content:center;width:15px;height:15px">${Icons.play}</span>`;
    this._refs.playPause.setAttribute(
      "aria-label",
      isPlaying ? this._t("controls.pause") : this._t("controls.play"),
    );
    if (this._refs.pipBtn) {
      const isPipActive = document.pictureInPictureElement === this._video;
      this._refs.pipBtn.setAttribute(
        "aria-label",
        isPipActive ? this._t("controls.exitPip") : this._t("controls.enterPip"),
      );
    }

    if (this._refs.poster) {
      const nextPosterDisplay =
        this._poster && this._posterLoaded && (!this._hasPlayed || this._showPosterDuringPlayback)
          ? ""
          : "none";
      if (this._refs.poster.style.display !== nextPosterDisplay) {
        this._refs.poster.style.display = nextPosterDisplay;
      }
      this._video.style.opacity = nextPosterDisplay === "none" ? "1" : "0";
    }

    const nextLiveBadgeDisplay = this._state.isLive && controlVisibility.live ? "" : "none";
    if (this._refs.liveBadge.style.display !== nextLiveBadgeDisplay) {
      this._refs.liveBadge.style.display = nextLiveBadgeDisplay;
    }
    this._refs.liveBadge.classList.toggle("wplyr-live-edge", this._state.isAtLiveEdge);
    this._refs.liveBadge.textContent = this._state.isAtLiveEdge
      ? this._t("controls.live")
      : this._t("controls.goLive");
    this._refs.liveBadge.setAttribute(
      "aria-label",
      this._state.isAtLiveEdge ? this._t("status.liveNow") : this._t("controls.goLive"),
    );
    if (this._state.isAtLiveEdge) {
      this._refs.liveBadge.setAttribute("aria-current", "true");
    } else {
      this._refs.liveBadge.removeAttribute("aria-current");
    }

    const disabled = isLoading;
    this._refs.skipBack.toggleAttribute("disabled", disabled);
    this._refs.skipFwd.toggleAttribute("disabled", disabled);
    this._refs.playPause.toggleAttribute("disabled", disabled);

    if (this._shouldKeepControlsVisible()) {
      this._clearTimeout(this._controlsTimeout);
      this._controlsTimeout = null;
      this._setControlsVisible(true);
    }

    if (this._isSettingsOpen) {
      this._renderSettings();
    }

    if (error && this._lastRenderedErrorReason !== error.reason) {
      this._refs.retryBtn.focus();
      this._lastRenderedErrorReason = error.reason;
      return;
    }

    if (!error) {
      this._lastRenderedErrorReason = null;
    }
  }

  private _updateVolumeUI(): void {
    const volume = this._state.isMuted ? 0 : this._state.volume;
    this._setVolumePercentage(volume * 100);
    this._refs.volSlider.setAttribute("aria-valuenow", String(Math.round(volume * 100)));
    this._refs.volSlider.setAttribute(
      "aria-valuetext",
      this._state.isMuted ? this._t("controls.mute") : this._percentFormatter.format(volume),
    );

    if (this._state.isMuted || this._state.volume === 0) {
      this._refs.muteBtn.innerHTML = Icons.volumeMuted;
    } else if (this._state.volume < 0.5) {
      this._refs.muteBtn.innerHTML = Icons.volumeLow;
    } else {
      this._refs.muteBtn.innerHTML = Icons.volumeHigh;
    }

    this._refs.muteBtn.setAttribute(
      "aria-label",
      this._state.isMuted ? this._t("controls.unmute") : this._t("controls.mute"),
    );
  }

  private _updateTimeDisplay(): void {
    this._timeDisplayUpdateCount += 1;
    const seekBounds = this._getSeekBounds();
    const progressWindowDuration = this._state.isLive
      ? this._getSeekWindowDuration()
      : (this._hasFiniteDuration() ? this._state.duration : 0);
    const progressValueNow = this._state.isLive
      ? Math.max(0, this._state.currentTime - seekBounds.start)
      : this._state.currentTime;
    const currentTimeString = this._showRemaining
      ? formatRemainingTime(this._state.currentTime, this._state.duration, (value, options) =>
          this._formatNumber(value, options),
        )
      : formatTime(this._state.currentTime, (value, options) => this._formatNumber(value, options));
    const durationString = formatTime(this._state.duration, (value, options) =>
      this._formatNumber(value, options),
    );
    const showDuration =
      !this._state.isLive && this._config.controls.displayDuration && this._hasFiniteDuration();

    const nextSeparatorDisplay = showDuration ? "" : "none";
    if (this._refs.timeSeparator.style.display !== nextSeparatorDisplay) {
      this._refs.timeSeparator.style.display = nextSeparatorDisplay;
    }
    if (this._refs.durationEl.style.display !== nextSeparatorDisplay) {
      this._refs.durationEl.style.display = nextSeparatorDisplay;
    }

    if (this._lastCtStr !== currentTimeString) {
      this._refs.currentTimeEl.textContent = currentTimeString;
      this._refs.progressBar.setAttribute(
        "aria-valuetext",
        this._state.isLive
          ? this._state.isAtLiveEdge
            ? this._t("status.liveNow")
            : `${currentTimeString} ${this._t("status.liveBehind")}`
          : showDuration
            ? `${currentTimeString} / ${durationString}`
            : currentTimeString,
      );
      this._lastCtStr = currentTimeString;
    }

    this._refs.progressBar.setAttribute(
      "aria-valuemax",
      String(Math.round(progressWindowDuration)),
    );
    this._refs.progressBar.setAttribute(
      "aria-valuenow",
      String(Math.round(clamp(progressValueNow, 0, progressWindowDuration))),
    );

    if (this._lastDStr !== durationString) {
      this._refs.durationEl.textContent = durationString;
      this._lastDStr = durationString;
    }

    this._refs.timeDisplay.setAttribute(
      "aria-label",
      this._showRemaining ? this._t("controls.showElapsed") : this._t("controls.showRemaining"),
    );
  }

  private _updateProgressUI(): void {
    this._progressUpdateCount += 1;
    const percentage =
      this._seekingPosition !== null
        ? this._seekingPosition
        : this._getProgressPercentageForTime(this._state.currentTime);
    this._setProgressPercentage(percentage);
  }

  private _updateBuffered(): void {
    const percentage = this._hasFiniteDuration()
      ? getBufferedPercentage(this._state.buffered, this._state.duration, this._state.currentTime)
      : 0;
    this._setBufferedPercentage(percentage);
  }

  private _updateChapter(currentTime = this._state.currentTime): void {
    if (this._chapters.length === 0) {
      return;
    }

    if (
      this._currentChapter &&
      currentTime >= this._currentChapter.startTime &&
      currentTime < this._currentChapter.endTime
    ) {
      return;
    }

    const nextChapterIndex = this._findChapterIndexAtTime(currentTime);
    if (nextChapterIndex === -1) {
      this._currentChapter = null;
      this._currentChapterIndex = -1;
      this._refs.chapterTitle.style.display = "none";
      return;
    }

    if (nextChapterIndex === this._currentChapterIndex && this._currentChapter) {
      if (this._refs.chapterTitle.style.display === "none") {
        this._refs.chapterTitle.style.display = "";
      }
      return;
    }

    this._currentChapterIndex = nextChapterIndex;
    this._currentChapter = this._chapters[nextChapterIndex] ?? null;

    if (this._currentChapter) {
      if (this._refs.chapterTitle.textContent !== this._currentChapter.title) {
        this._refs.chapterTitle.textContent = this._currentChapter.title;
      }
      this._refs.chapterTitle.style.display = "";
      return;
    }

    this._refs.chapterTitle.style.display = "none";
  }

  private _updateChapterMarkers(): void {
    if (this._chapters.length === 0 || !this._canSeekWithinMedia()) {
      return;
    }

    const markers = this._refs.progressTrack.querySelectorAll<HTMLElement>(".wplyr-chapter-marker");
    markers.forEach((marker, index) => {
      const chapter = this._chapters[index];
      if (chapter) {
        marker.style.left = `${this._getProgressPercentageForTime(chapter.startTime)}%`;
      }
    });
  }

  private _startProgressRAF(): void {
    if (this._rafId !== null) {
      return;
    }

    const update = (): void => {
      if (this._state.isPlaying) {
        this._syncPlaybackDecorations(this._video.currentTime);
      }

      if (this._state.isPlaying && !this._progressDragging && this._seekingPosition === null) {
        const percentage = this._getProgressPercentageForTime(this._video.currentTime);
        this._setProgressPercentage(percentage);
      }

      this._rafId = requestAnimationFrame(update);
    };

    this._rafId = requestAnimationFrame(update);
  }

  private _stopProgressRAF(): void {
    if (this._rafId === null) {
      return;
    }

    cancelAnimationFrame(this._rafId);
    this._rafId = null;
  }

  private _initDataSaver(): void {
    const connectionNavigator = navigator as NavigatorWithConnection;
    const connection =
      connectionNavigator.connection ??
      connectionNavigator.mozConnection ??
      connectionNavigator.webkitConnection;

    if (
      connection &&
      (connection.saveData ||
        connection.effectiveType === "slow-2g" ||
        connection.effectiveType === "2g")
    ) {
      this._config.behavior.preload = "none";
      this._autoPlay = false;
    }
  }

  private _readPersistedState(): PersistedPlayerState {
    try {
      const saved = localStorage.getItem(this._getPersistedStateKey());
      return saved ? (JSON.parse(saved) as PersistedPlayerState) : {};
    } catch {
      return {};
    }
  }

  private _scheduleStateSave(): void {
    if (
      !this._config.persistence.volume &&
      !this._config.persistence.muted &&
      !this._shouldPersistSpeed()
    ) {
      return;
    }

    this._clearTimeout(this._stateSaveTimeoutId);
    this._stateSaveTimeoutId = this._scheduleTimeout(() => {
      this._stateSaveTimeoutId = null;
      this._saveState();
    }, STATE_SAVE_DEBOUNCE_MS);
  }

  private _flushStateSave(): void {
    if (this._stateSaveTimeoutId === null) {
      return;
    }

    this._clearTimeout(this._stateSaveTimeoutId);
    this._stateSaveTimeoutId = null;
    this._saveState();
  }

  private _saveState(): void {
    try {
      const nextState: PersistedPlayerState = {};
      if (this._config.persistence.muted) {
        nextState.muted = this._video.muted;
      }
      if (this._config.persistence.volume) {
        nextState.volume = this._video.volume;
      }
      if (this._shouldPersistSpeed()) {
        nextState.speed = this._video.playbackRate;
      }

      localStorage.setItem(this._getPersistedStateKey(), JSON.stringify(nextState));
    } catch {
      // Ignore storage failures in private mode or restricted environments.
    }
  }

  private _setupMediaSession(): void {
    if (!("mediaSession" in navigator)) {
      return;
    }

    WPlayer._mediaSessionOwnerId = this._instanceId;

    navigator.mediaSession.setActionHandler("play", () => {
      void this.play();
    });
    navigator.mediaSession.setActionHandler("pause", () => this.pause());
    navigator.mediaSession.setActionHandler("seekbackward", (details) => {
      this.seekRelative(-(details.seekOffset || 10));
      this._updateMediaSessionPosition();
    });
    navigator.mediaSession.setActionHandler("seekforward", (details) => {
      this.seekRelative(details.seekOffset || 10);
      this._updateMediaSessionPosition();
    });
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined) {
        this.seek(details.seekTime);
        this._updateMediaSessionPosition();
      }
    });

    this._cleanups.push(() => {
      if (!("mediaSession" in navigator) || WPlayer._mediaSessionOwnerId !== this._instanceId) {
        return;
      }

      WPlayer._mediaSessionOwnerId = null;
      for (const action of MEDIA_SESSION_ACTIONS) {
        navigator.mediaSession.setActionHandler(action, null);
      }
    });
  }

  private _throttleMediaSessionUpdate(): void {
    if (!("mediaSession" in navigator)) {
      return;
    }

    const now = Date.now();
    if (now - this._lastMediaUpdate > 1000) {
      this._updateMediaSessionPosition();
      this._lastMediaUpdate = now;
    }
  }

  private _updateMediaSessionPosition(): void {
    if (!("mediaSession" in navigator) || !("setPositionState" in navigator.mediaSession)) {
      return;
    }

    const seekBounds = this._getSeekBounds();
    const duration = this._state.isLive
      ? Math.max(seekBounds.end - seekBounds.start, 0)
      : this._state.duration;
    const position = this._state.isLive
      ? Math.max(0, this._video.currentTime - seekBounds.start)
      : this._video.currentTime;

    if (duration <= 0 || !Number.isFinite(duration)) {
      return;
    }

    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this._video.playbackRate,
        position,
      });
    } catch {
      // Ignore platforms without full Media Session support.
    }
  }

  private _setupAutoDestruct(): void {
    if (typeof MutationObserver === "undefined" || !this._container.parentNode) {
      return;
    }

    this._domObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.removedNodes) {
          if (
            node === this._container ||
            (node instanceof Element && node.contains(this._container))
          ) {
            this.destroy();
            return;
          }
        }
      }
    });

    this._domObserver.observe(this._container.parentNode, { childList: true, subtree: true });
    this._cleanups.push(() => this._domObserver?.disconnect());
  }

  private _getNativeAudioTracks(): NativeAudioTrack[] {
    const video = this._video as VideoWithPlatformFeatures;
    const { audioTracks } = video;
    if (!audioTracks || audioTracks.length === 0) {
      return [];
    }

    return Array.from({ length: audioTracks.length }, (_, index) => audioTracks[index]).filter(
      (track): track is NativeAudioTrack => Boolean(track),
    );
  }

  private _findMatchingNativeAudioTrack(trackId: string | null): NativeAudioTrack | null {
    const nativeTracks = this._getNativeAudioTracks();
    if (trackId === null) {
      return nativeTracks[0] ?? null;
    }

    const configuredTrack = this._audioTracks.find((track) => track.id === trackId);
    return (
      nativeTracks.find((track) => track.id === trackId) ??
      nativeTracks.find((track) => track.language === trackId) ??
      nativeTracks.find((track) => track.label === trackId) ??
      nativeTracks.find((track) => track.label === configuredTrack?.label) ??
      null
    );
  }

  private _applyNativeAudioTrack(trackId: string | null): string | null {
    const nativeTracks = this._getNativeAudioTracks();
    if (nativeTracks.length === 0) {
      return null;
    }

    const activeTrack = this._findMatchingNativeAudioTrack(trackId);
    if (!activeTrack) {
      return this._state.currentAudioTrack;
    }

    for (const track of nativeTracks) {
      track.enabled = track === activeTrack;
    }

    const configuredMatch = this._audioTracks.find(
      (track) =>
        track.id === activeTrack.id ||
        track.id === activeTrack.language ||
        track.label === activeTrack.label,
    );
    return (
      configuredMatch?.id ?? activeTrack.id ?? activeTrack.language ?? activeTrack.label ?? trackId
    );
  }

  private _syncNativeAudioTrackState(): void {
    if (this._hls && this._getHlsAudioTracks().length > 0) {
      this._syncHlsAudioTrackState();
      return;
    }

    const nativeTracks = this._getNativeAudioTracks();
    if (nativeTracks.length === 0) {
      return;
    }

    const activeTrack = nativeTracks.find((track) => track.enabled) ?? nativeTracks[0];
    const configuredMatch = this._audioTracks.find(
      (track) =>
        track.id === activeTrack?.id ||
        track.id === activeTrack?.language ||
        track.label === activeTrack?.label,
    );
    this._setCurrentAudioTrack(
      configuredMatch?.id ?? activeTrack?.id ?? activeTrack?.language ?? activeTrack?.label ?? null,
    );

    if (this._isSettingsOpen) {
      this._renderSettings();
    }
  }

  private _getAudioTracksForUI(): AudioTrack[] {
    const hlsAudioTracks = this._getHlsAudioTracks();
    if (hlsAudioTracks.length > 1) {
      if (this._audioTracks.length > 0) {
        return this._audioTracks;
      }

      return hlsAudioTracks.map((track, index) => ({
        id: String(track.id),
        label: track.name || track.lang || `Track ${index + 1}`,
        default: track.default,
      }));
    }

    const nativeTracks = this._getNativeAudioTracks();
    if (nativeTracks.length <= 1) {
      return [];
    }

    if (this._audioTracks.length > 0) {
      return this._audioTracks;
    }

    return nativeTracks.map((track, index) => ({
      id: track.id ?? track.language ?? String(index),
      label: track.label ?? track.language ?? `Track ${index + 1}`,
      default: track.enabled,
    }));
  }

  public destroy(): void {
    if (this._destroyed) {
      return;
    }

    this._destroyed = true;
    this._flushStateSave();
    this._clearTimeout(this._controlsTimeout);
    this._controlsTimeout = null;
    this._clearAllTimeouts();
    this._stopProgressRAF();
    this._abortSubtitleRequest();

    for (const cleanup of this._cleanups) {
      cleanup();
    }

    this._cleanups = [];
    this._observer?.disconnect();
    this._domObserver?.disconnect();
    for (const handlers of Object.values(this._events)) {
      handlers.clear();
    }
    this._destroyHls();
    this._clearThumbnailPreviewPreload();
    this._video.pause();
    this._video.removeAttribute("src");
    this._video.load();
    this._container.innerHTML = "";
    this._container.classList.remove(
      "wplyr-container",
      "wplyr-fullscreen",
      "wplyr-controls-hidden",
      "wplyr-has-error",
    );
    this._settingsStructureSignature = null;
    this._lastControlVisibilitySignature = null;
  }

  public dispose(): void {
    this.destroy();
  }
}
