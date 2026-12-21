import type { AudioTrack } from "../types/player.js";
import type { HlsMediaPlaylistLike } from "./hls-runtime.js";
import type { NativeAudioTrack, VideoWithPlatformFeatures } from "./types.js";

export function getNativeAudioTracks(video: HTMLVideoElement): NativeAudioTrack[] {
  const { audioTracks } = video as VideoWithPlatformFeatures;
  if (!audioTracks || audioTracks.length === 0) {
    return [];
  }

  return Array.from({ length: audioTracks.length }, (_, index) => audioTracks[index]).filter(
    (track): track is NativeAudioTrack => Boolean(track),
  );
}

export function findMatchingNativeAudioTrack(
  nativeTracks: readonly NativeAudioTrack[],
  configuredTracks: readonly AudioTrack[],
  trackId: string | null,
): NativeAudioTrack | null {
  if (trackId === null) {
    return nativeTracks[0] ?? null;
  }

  const configuredTrack = configuredTracks.find((track) => track.id === trackId);
  return (
    nativeTracks.find((track) => track.id === trackId) ??
    nativeTracks.find((track) => track.language === trackId) ??
    nativeTracks.find((track) => track.label === trackId) ??
    nativeTracks.find((track) => track.label === configuredTrack?.label) ??
    null
  );
}

export function findMatchingHlsAudioTrackIndex(
  hlsTracks: readonly HlsMediaPlaylistLike[],
  configuredTracks: readonly AudioTrack[],
  trackId: string | null,
  fallbackIndex = 0,
): number {
  if (hlsTracks.length === 0) {
    return -1;
  }

  if (trackId === null) {
    return fallbackIndex;
  }

  const configuredTrack = configuredTracks.find((track) => track.id === trackId);
  return hlsTracks.findIndex(
    (track) =>
      String(track.id) === trackId ||
      track.lang === trackId ||
      track.name === trackId ||
      (configuredTrack !== undefined &&
        (track.name === configuredTrack.label || track.lang === configuredTrack.id)),
  );
}

export function resolveHlsAudioTrackId(
  configuredTracks: readonly AudioTrack[],
  track: HlsMediaPlaylistLike,
): string {
  const configuredMatch = configuredTracks.find(
    (item) =>
      item.id === String(track.id) || item.id === track.lang || item.label === track.name,
  );
  return configuredMatch?.id ?? String(track.id);
}

export function resolveNativeAudioTrackId(
  configuredTracks: readonly AudioTrack[],
  track: NativeAudioTrack | undefined,
  fallbackId: string | null = null,
): string | null {
  const configuredMatch = configuredTracks.find(
    (item) =>
      item.id === track?.id || item.id === track?.language || item.label === track?.label,
  );
  return configuredMatch?.id ?? track?.id ?? track?.language ?? track?.label ?? fallbackId;
}

export function getAudioTracksForUI(
  hlsAudioTracks: readonly HlsMediaPlaylistLike[],
  nativeTracks: readonly NativeAudioTrack[],
  configuredTracks: readonly AudioTrack[],
): AudioTrack[] {
  if (hlsAudioTracks.length > 1) {
    if (configuredTracks.length > 0) {
      return [...configuredTracks];
    }

    return hlsAudioTracks.map((track, index) => ({
      id: String(track.id),
      label: track.name || track.lang || `Track ${index + 1}`,
      default: track.default,
    }));
  }

  if (nativeTracks.length <= 1) {
    return [];
  }

  if (configuredTracks.length > 0) {
    return [...configuredTracks];
  }

  return nativeTracks.map((track, index) => ({
    id: track.id ?? track.language ?? String(index),
    label: track.label ?? track.language ?? `Track ${index + 1}`,
    default: track.enabled,
  }));
}
