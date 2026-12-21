import type * as React from "react";
import { forwardRef, useEffect, useRef } from "react";

import { WPlayer } from "@wurathh/player-core";
import type { WPlayerEventHandler, WPlayerEventName, WPlayerOptions } from "@wurathh/player-core";

const CALLBACK_BINDINGS = [
  ["ready", "onReady"],
  ["play", "onPlay"],
  ["pause", "onPause"],
  ["ended", "onEnded"],
  ["sourceChange", "onSourceChange"],
  ["metadataLoaded", "onMetadataLoaded"],
  ["loadedData", "onLoadedData"],
  ["seeked", "onSeeked"],
  ["rateChange", "onRateChange"],
  ["timeUpdate", "onTimeUpdate"],
  ["enterFullscreen", "onEnterFullscreen"],
  ["exitFullscreen", "onExitFullscreen"],
  ["enterPip", "onEnterPip"],
  ["exitPip", "onExitPip"],
  ["volumeChange", "onVolumeChange"],
  ["controlsHidden", "onControlsHidden"],
  ["controlsShown", "onControlsShown"],
  ["captionsEnabled", "onCaptionsEnabled"],
  ["captionsDisabled", "onCaptionsDisabled"],
  ["subtitleChange", "onSubtitleChange"],
  ["audioTrackChange", "onAudioTrackChange"],
  ["qualityChange", "onQualityChange"],
  ["speedChange", "onSpeedChange"],
  ["error", "onError"],
] as const satisfies readonly (readonly [WPlayerEventName, keyof WPlayerOptions])[];

interface VideoPlayerContainerProps {
  className?: string;
  id?: string;
  style?: React.CSSProperties;
}

interface VideoPlayerSharedProps extends VideoPlayerContainerProps {
  onInstance?: (player: WPlayer | null) => void;
}

type FlatVideoPlayerProps = VideoPlayerSharedProps &
  WPlayerOptions & {
    options?: never;
  };

type NestedVideoPlayerProps = VideoPlayerSharedProps & {
  options: WPlayerOptions;
};

export type VideoPlayerProps = FlatVideoPlayerProps | NestedVideoPlayerProps;

function stripPlayerCallbacks(options: WPlayerOptions): WPlayerOptions {
  const {
    onReady,
    onPlay,
    onPause,
    onEnded,
    onSourceChange,
    onMetadataLoaded,
    onLoadedData,
    onSeeked,
    onRateChange,
    onTimeUpdate,
    onEnterFullscreen,
    onExitFullscreen,
    onEnterPip,
    onExitPip,
    onVolumeChange,
    onControlsHidden,
    onControlsShown,
    onCaptionsEnabled,
    onCaptionsDisabled,
    onSubtitleChange,
    onAudioTrackChange,
    onQualityChange,
    onSpeedChange,
    onError,
    ...playerOptions
  } = options;

  void onReady;
  void onPlay;
  void onPause;
  void onEnded;
  void onSourceChange;
  void onMetadataLoaded;
  void onLoadedData;
  void onSeeked;
  void onRateChange;
  void onTimeUpdate;
  void onEnterFullscreen;
  void onExitFullscreen;
  void onEnterPip;
  void onExitPip;
  void onVolumeChange;
  void onControlsHidden;
  void onControlsShown;
  void onCaptionsEnabled;
  void onCaptionsDisabled;
  void onSubtitleChange;
  void onAudioTrackChange;
  void onQualityChange;
  void onSpeedChange;
  void onError;

  return playerOptions;
}

function createOptionsSignature(options: WPlayerOptions): string {
  return JSON.stringify(stripPlayerCallbacks(options));
}

function resolvePlayerOptions(props: VideoPlayerProps): WPlayerOptions {
  if ("options" in props && props.options) {
    return props.options;
  }

  const { className, id, onInstance, style, ...playerOptions } = props;

  void className;
  void id;
  void onInstance;
  void style;

  return playerOptions;
}

function assignPlayerRef(ref: React.ForwardedRef<WPlayer | null>, value: WPlayer | null): void {
  if (typeof ref === "function") {
    ref(value);
    return;
  }

  if (ref) {
    ref.current = value;
  }
}

export const VideoPlayer = forwardRef<WPlayer | null, VideoPlayerProps>(function VideoPlayer(
  props,
  ref,
) {
  const { className, id, onInstance, style } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<WPlayer | null>(null);
  const resolvedOptions = resolvePlayerOptions(props);
  const optionsSignature = createOptionsSignature(resolvedOptions);
  const resolvedOptionsRef = useRef(resolvedOptions);
  const onInstanceRef = useRef(onInstance);

  resolvedOptionsRef.current = resolvedOptions;
  onInstanceRef.current = onInstance;

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const player = new WPlayer(containerRef.current, stripPlayerCallbacks(resolvedOptionsRef.current));
    playerRef.current = player;
    assignPlayerRef(ref, player);
    onInstanceRef.current?.(player);

    return () => {
      onInstanceRef.current?.(null);
      assignPlayerRef(ref, null);
      player.destroy();
      playerRef.current = null;
    };
  }, [optionsSignature, ref]);

  useEffect(() => {
    const player = playerRef.current;

    if (!player) {
      return;
    }

    const cleanups: Array<() => void> = [];
    const currentOptions = resolvedOptionsRef.current;

    for (const [eventName, callbackName] of CALLBACK_BINDINGS) {
      const handler = currentOptions[callbackName];

      if (typeof handler !== "function") {
        continue;
      }

      player.on(eventName, handler as WPlayerEventHandler<typeof eventName>);
      cleanups.push(() => {
        player.off(eventName, handler as WPlayerEventHandler<typeof eventName>);
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [
    resolvedOptions.onReady,
    resolvedOptions.onPlay,
    resolvedOptions.onPause,
    resolvedOptions.onEnded,
    resolvedOptions.onSourceChange,
    resolvedOptions.onMetadataLoaded,
    resolvedOptions.onLoadedData,
    resolvedOptions.onSeeked,
    resolvedOptions.onRateChange,
    resolvedOptions.onTimeUpdate,
    resolvedOptions.onEnterFullscreen,
    resolvedOptions.onExitFullscreen,
    resolvedOptions.onEnterPip,
    resolvedOptions.onExitPip,
    resolvedOptions.onVolumeChange,
    resolvedOptions.onControlsHidden,
    resolvedOptions.onControlsShown,
    resolvedOptions.onCaptionsEnabled,
    resolvedOptions.onCaptionsDisabled,
    resolvedOptions.onSubtitleChange,
    resolvedOptions.onAudioTrackChange,
    resolvedOptions.onQualityChange,
    resolvedOptions.onSpeedChange,
    resolvedOptions.onError,
    optionsSignature,
  ]);

  return <div ref={containerRef} className={className} id={id} style={style} />;
});
