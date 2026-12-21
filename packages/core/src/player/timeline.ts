import { clamp } from "../utils/player.js";
import type {
  Chapter,
  ControlVisibilityConfig,
  PlayerSource,
  SubtitleCue,
} from "../types/player.js";
import type { ControlVisibilityBreakpoint, ControlVisibilityKey } from "./types.js";

export function isHlsUrl(url: string): boolean {
  return /\.m3u8($|[?#])/i.test(url);
}

export function getSeekableRange(video: HTMLVideoElement): { start: number; end: number } | null {
  const { seekable } = video;
  if (!seekable || seekable.length === 0) {
    return null;
  }

  const index = seekable.length - 1;
  return {
    start: seekable.start(index),
    end: seekable.end(index),
  };
}

export function getSeekBounds(video: HTMLVideoElement): { start: number; end: number } {
  const seekableRange = getSeekableRange(video);
  if (seekableRange) {
    return seekableRange;
  }

  return {
    start: 0,
    end: video.duration || 0,
  };
}

export function hasFiniteDuration(duration: number): boolean {
  return Number.isFinite(duration) && duration > 0;
}

export function getProgressPercentageForTime(
  video: HTMLVideoElement,
  duration: number,
  time: number,
): number {
  const seekableRange = getSeekableRange(video);
  if (seekableRange && seekableRange.end > seekableRange.start) {
    return clamp(
      ((time - seekableRange.start) / (seekableRange.end - seekableRange.start)) * 100,
      0,
      100,
    );
  }

  return hasFiniteDuration(duration) ? clamp((time / duration) * 100, 0, 100) : 0;
}

export function getTimeForProgressPercentage(
  video: HTMLVideoElement,
  duration: number,
  percentage: number,
): number {
  const clampedPercentage = clamp(percentage, 0, 100);
  const seekableRange = getSeekableRange(video);
  if (seekableRange && seekableRange.end > seekableRange.start) {
    return (
      seekableRange.start + (clampedPercentage / 100) * (seekableRange.end - seekableRange.start)
    );
  }

  if (!hasFiniteDuration(duration)) {
    return 0;
  }

  return (clampedPercentage / 100) * duration;
}

export function findCueIndexAtTime(cues: readonly SubtitleCue[], currentTime: number): number {
  let low = 0;
  let high = cues.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const cue = cues[middle];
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

export function findChapterIndexAtTime(chapters: readonly Chapter[], currentTime: number): number {
  let low = 0;
  let high = chapters.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const chapter = chapters[middle];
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

export function buildQualitySourcePool(src: PlayerSource, options: readonly number[]): PlayerSource {
  if (typeof src === "string" || options.length === 0) {
    return src;
  }

  const allowedQualities = new Set(options);
  const filteredSources = src.filter((source) => allowedQualities.has(source.quality));
  return filteredSources.length > 0 ? filteredSources : src;
}

export function resolveAvailableQuality(
  availableQualities: readonly number[],
  requestedQuality: number | null,
  fallbackQuality: number,
): number | null {
  if (availableQualities.length === 0 || requestedQuality === null) {
    return null;
  }

  if (availableQualities.includes(requestedQuality)) {
    return requestedQuality;
  }

  if (availableQualities.includes(fallbackQuality)) {
    return fallbackQuality;
  }

  return availableQualities[0] ?? null;
}

export function getControlVisibilityBreakpoint(width: number): ControlVisibilityBreakpoint {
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

export function isControlVisible(
  visibility: ControlVisibilityConfig,
  key: ControlVisibilityKey,
  currentBreakpoint: ControlVisibilityBreakpoint,
  isMobile: boolean,
): boolean {
  const rule = visibility[key];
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

  return isMobile ? (rule.mobile ?? true) : (rule.desktop ?? true);
}
