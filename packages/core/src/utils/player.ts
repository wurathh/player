import type {
  KeyboardAction,
  MediaErrorInfo,
  PlayerConfig,
  PlayerConfigInput,
  PlayerSource,
  ThumbnailPreview,
} from "../types/player.js";

export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const QUALITY_ORDER = [
  4320, 3160, 2880, 2160, 1440, 1080, 720, 576, 480, 360, 240, 144,
] as const;
export const SEEK_TIME = 5;
export const VOLUME_STEP = 0.1;

const KEY_TO_ACTION: Record<string, KeyboardAction> = {
  " ": "togglePlay",
  ArrowLeft: "seekBackward",
  ArrowRight: "seekForward",
  ArrowUp: "volumeUp",
  ArrowDown: "volumeDown",
  f: "toggleFullscreen",
  F: "toggleFullscreen",
  m: "toggleMute",
  M: "toggleMute",
  c: "toggleCaptions",
  C: "toggleCaptions",
  ">": "speedUp",
  "<": "speedDown",
  "0": "seekToPercent0",
  "1": "seekToPercent10",
  "2": "seekToPercent20",
  "3": "seekToPercent30",
  "4": "seekToPercent40",
  "5": "seekToPercent50",
  "6": "seekToPercent60",
  "7": "seekToPercent70",
  "8": "seekToPercent80",
  "9": "seekToPercent90",
};

const scoreQuality = (quality: number) => {
  const index = QUALITY_ORDER.indexOf(quality as (typeof QUALITY_ORDER)[number]);
  return index === -1 ? Number.MAX_SAFE_INTEGER - quality : index;
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function formatTime(
  seconds: number,
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string = (value, options) => {
    const str = String(value);
    return options?.minimumIntegerDigits ? str.padStart(options.minimumIntegerDigits, "0") : str;
  },
): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return `${formatNumber(0)}:${formatNumber(0, { minimumIntegerDigits: 2, useGrouping: false })}`;
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = Math.floor(seconds % 60);
  const twoDigit = (value: number) =>
    formatNumber(value, { minimumIntegerDigits: 2, useGrouping: false });

  if (hours > 0) {
    return `${formatNumber(hours)}:${twoDigit(minutes)}:${twoDigit(remainder)}`;
  }

  return `${formatNumber(minutes)}:${twoDigit(remainder)}`;
}

export function formatRemainingTime(
  currentTime: number,
  duration: number,
  formatNumber?: (value: number, options?: Intl.NumberFormatOptions) => string,
): string {
  return `-${formatTime(duration - currentTime, formatNumber)}`;
}

export function getVideoSourceUrl(src: PlayerSource, quality?: number): string {
  if (typeof src === "string") {
    return src;
  }

  if (quality !== undefined) {
    const matched = src.find((item) => item.quality === quality);
    if (matched) {
      return matched.src;
    }
  }

  const sorted = [...src].sort(
    (left, right) => scoreQuality(left.quality) - scoreQuality(right.quality),
  );
  return sorted[0]?.src ?? "";
}

export function getAvailableQualities(src: PlayerSource): number[] {
  if (typeof src === "string") {
    return [];
  }

  return [...new Set(src.map((item) => item.quality))].sort(
    (left, right) => scoreQuality(left) - scoreQuality(right),
  );
}

export function parseVideoError(error: MediaError | null): MediaErrorInfo {
  if (!error) {
    return {
      code: 0,
      message: "Unknown error occurred",
      type: "unknown",
      reason: "unknown",
      recoverable: false,
    };
  }

  const mapped: Record<number, Omit<MediaErrorInfo, "code">> = {
    1: {
      message: "Video loading aborted",
      type: "network",
      reason: "playback_aborted",
      recoverable: true,
    },
    2: {
      message: "Network error while loading video",
      type: "network",
      reason: "network_error",
      recoverable: true,
    },
    3: {
      message: "Video decoding error",
      type: "decode",
      reason: "decode_error",
      recoverable: false,
    },
    4: {
      message: "Video format not supported",
      type: "source",
      reason: "source_not_supported",
      recoverable: false,
    },
  };

  const fallback = mapped[error.code] ?? {
    message: "Unknown error",
    type: "unknown",
    reason: "unknown",
    recoverable: false,
  };

  return {
    code: error.code,
    message: fallback.message,
    type: fallback.type,
    reason: fallback.reason,
    recoverable: fallback.recoverable,
  };
}

export function getBufferedEnd(buffered: TimeRanges | null, currentTime: number): number {
  if (!buffered || buffered.length === 0) {
    return 0;
  }

  for (let index = 0; index < buffered.length; index += 1) {
    if (buffered.start(index) <= currentTime && buffered.end(index) >= currentTime) {
      return buffered.end(index);
    }
  }

  return 0;
}

export function getBufferedPercentage(
  buffered: TimeRanges | null,
  duration: number,
  currentTime: number,
): number {
  const end = getBufferedEnd(buffered, currentTime);
  return duration === 0 ? 0 : (end / duration) * 100;
}

export function getThumbnailPosition(
  time: number,
  duration: number,
  preview: ThumbnailPreview,
): { x: number; y: number } {
  const total = preview.columns * preview.rows;
  if (!Number.isFinite(duration) || duration <= 0 || total <= 0 || preview.columns <= 0) {
    return { x: 0, y: 0 };
  }

  const index = clamp(Math.floor((time / duration) * total), 0, total - 1);
  return {
    x: (index % preview.columns) * preview.width,
    y: Math.floor(index / preview.columns) * preview.height,
  };
}

export function getQualityLabel(
  quality: number,
  formatValue: (value: number) => string = (value) => `${value}p`,
): string {
  const qualityMap: Record<number, string> = {
    4320: "8K",
    3160: "6K",
    2880: "5K",
    2160: "4K",
    1440: "QHD",
    1080: "FHD",
    720: "HD",
    480: "SD",
  };

  return qualityMap[quality] ?? formatValue(quality);
}

export function getNextSpeed(
  current: number,
  direction: "up" | "down",
  options: readonly number[] = PLAYBACK_SPEEDS,
): number {
  const speeds = [...options].sort((left, right) => left - right);
  const currentIndex = speeds.indexOf(current);
  const safeIndex = currentIndex === -1 ? Math.max(speeds.indexOf(1), 0) : currentIndex;

  if (direction === "up") {
    return speeds[Math.min(safeIndex + 1, speeds.length - 1)] ?? 1;
  }

  return speeds[Math.max(safeIndex - 1, 0)] ?? 1;
}

export function getActionFromKey(key: string): KeyboardAction | null {
  return KEY_TO_ACTION[key] ?? null;
}

export function isValidPlayerKey(key: string): boolean {
  return key in KEY_TO_ACTION;
}

export const defaultConfig: PlayerConfig = {
  controls: {
    enabled: true,
    autohide: true,
    autohideDelay: 2500,
    hideOnMobile: false,
    displayDuration: true,
    seekTime: 10,
    clickToPlay: true,
    doubleClickToFullscreen: true,
    visibility: {},
  },
  keyboard: {
    enabled: true,
    global: false,
    focusedOnly: true,
    seekStep: 5,
    volumeStep: 0.1,
  },
  captions: {
    enabled: true,
    defaultActive: false,
    defaultLanguage: "auto",
    updateOnLanguageChange: true,
  },
  quality: {
    defaultQuality: "auto",
    options: [2160, 1440, 1080, 720, 480, 360],
    fallbackQuality: 720,
    forceQuality: false,
  },
  speed: {
    defaultSpeed: 1,
    options: [...PLAYBACK_SPEEDS],
    persistSelection: false,
  },
  persistence: {
    key: "wplyr_state",
    volume: true,
    muted: true,
    speed: false,
  },
  fullscreen: {
    enabled: true,
    fallbackToViewport: true,
    iosNative: false,
    container: null,
  },
  behavior: {
    resetOnEnd: false,
    preload: "metadata",
    playsinline: true,
    autopause: true,
    disableContextMenu: false,
    liveEdgeThreshold: 3,
  },
  i18n: {
    locale: "auto",
    numberingSystem: "auto",
    translations: {},
    customLocales: {},
  },
};

export function mergeConfig(userConfig?: PlayerConfigInput): PlayerConfig {
  if (!userConfig) {
    return structuredClone(defaultConfig);
  }

  return {
    controls: {
      ...defaultConfig.controls,
      ...userConfig.controls,
      visibility: {
        ...defaultConfig.controls.visibility,
        ...userConfig.controls?.visibility,
      },
    },
    keyboard: { ...defaultConfig.keyboard, ...userConfig.keyboard },
    captions: { ...defaultConfig.captions, ...userConfig.captions },
    quality: { ...defaultConfig.quality, ...userConfig.quality },
    speed: { ...defaultConfig.speed, ...userConfig.speed },
    persistence: { ...defaultConfig.persistence, ...userConfig.persistence },
    fullscreen: { ...defaultConfig.fullscreen, ...userConfig.fullscreen },
    behavior: { ...defaultConfig.behavior, ...userConfig.behavior },
    i18n: {
      ...defaultConfig.i18n,
      ...userConfig.i18n,
      customLocales: {
        ...defaultConfig.i18n.customLocales,
        ...userConfig.i18n?.customLocales,
      },
    },
  };
}
