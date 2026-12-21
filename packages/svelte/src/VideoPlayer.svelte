<script lang="ts">
  import { createEventDispatcher, onMount } from "svelte";

  import { WPlayer } from "@wurathh/player-core";
  import type { WPlayerEventHandler, WPlayerEventMap, WPlayerEventName, WPlayerOptions } from "@wurathh/player-core";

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

  type VideoPlayerDispatchMap = {
    instance: WPlayer | null;
  } & {
    [K in WPlayerEventName]: WPlayerEventMap[K];
  };

  export let options: WPlayerOptions | undefined = undefined;
  export let id: string | undefined = undefined;
  export let className = "";
  export let style = "";
  export let src: WPlayerOptions["src"] | undefined = undefined;
  export let poster: WPlayerOptions["poster"] = undefined;
  export let aspectRatio: WPlayerOptions["aspectRatio"] = undefined;
  export let autoPlay: WPlayerOptions["autoPlay"] = undefined;
  export let loop: WPlayerOptions["loop"] = undefined;
  export let muted: WPlayerOptions["muted"] = undefined;
  export let subtitles: WPlayerOptions["subtitles"] = undefined;
  export let audioTracks: WPlayerOptions["audioTracks"] = undefined;
  export let chapters: WPlayerOptions["chapters"] = undefined;
  export let thumbnailPreview: WPlayerOptions["thumbnailPreview"] = undefined;
  export let showPosterDuringPlayback: WPlayerOptions["showPosterDuringPlayback"] = undefined;
  export let config: WPlayerOptions["config"] = undefined;
  export let onReady: WPlayerOptions["onReady"] = undefined;
  export let onPlay: WPlayerOptions["onPlay"] = undefined;
  export let onPause: WPlayerOptions["onPause"] = undefined;
  export let onEnded: WPlayerOptions["onEnded"] = undefined;
  export let onSourceChange: WPlayerOptions["onSourceChange"] = undefined;
  export let onMetadataLoaded: WPlayerOptions["onMetadataLoaded"] = undefined;
  export let onLoadedData: WPlayerOptions["onLoadedData"] = undefined;
  export let onSeeked: WPlayerOptions["onSeeked"] = undefined;
  export let onRateChange: WPlayerOptions["onRateChange"] = undefined;
  export let onTimeUpdate: WPlayerOptions["onTimeUpdate"] = undefined;
  export let onEnterFullscreen: WPlayerOptions["onEnterFullscreen"] = undefined;
  export let onExitFullscreen: WPlayerOptions["onExitFullscreen"] = undefined;
  export let onEnterPip: WPlayerOptions["onEnterPip"] = undefined;
  export let onExitPip: WPlayerOptions["onExitPip"] = undefined;
  export let onVolumeChange: WPlayerOptions["onVolumeChange"] = undefined;
  export let onControlsHidden: WPlayerOptions["onControlsHidden"] = undefined;
  export let onControlsShown: WPlayerOptions["onControlsShown"] = undefined;
  export let onCaptionsEnabled: WPlayerOptions["onCaptionsEnabled"] = undefined;
  export let onCaptionsDisabled: WPlayerOptions["onCaptionsDisabled"] = undefined;
  export let onSubtitleChange: WPlayerOptions["onSubtitleChange"] = undefined;
  export let onAudioTrackChange: WPlayerOptions["onAudioTrackChange"] = undefined;
  export let onQualityChange: WPlayerOptions["onQualityChange"] = undefined;
  export let onSpeedChange: WPlayerOptions["onSpeedChange"] = undefined;
  export let onError: WPlayerOptions["onError"] = undefined;

  const dispatch = createEventDispatcher<VideoPlayerDispatchMap>();

  let container: HTMLDivElement;
  let mounted = false;
  let player: WPlayer | null = null;
  let optionsSignature = "";
  let optionCallbackCleanups: Array<() => void> = [];
  let forwardedEventCleanups: Array<() => void> = [];

  function resolvePlayerOptions(): WPlayerOptions {
    if (options) {
      return options;
    }

    if (src === undefined) {
      throw new Error("VideoPlayer: `src` is required when `options` is not provided");
    }

    return {
      src,
      poster,
      aspectRatio,
      autoPlay,
      loop,
      muted,
      subtitles,
      audioTracks,
      chapters,
      thumbnailPreview,
      showPosterDuringPlayback,
      config,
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
    };
  }

  function stripPlayerCallbacks(currentOptions: WPlayerOptions): WPlayerOptions {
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
    } = currentOptions;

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

  function createOptionsSignature(currentOptions: WPlayerOptions): string {
    return JSON.stringify(stripPlayerCallbacks(currentOptions));
  }

  function clearCleanups(cleanups: Array<() => void>): void {
    for (const cleanup of cleanups) {
      cleanup();
    }

    cleanups.length = 0;
  }

  function bindOptionCallbacks(instance: WPlayer): void {
    clearCleanups(optionCallbackCleanups);

    for (const [eventName, callbackName] of CALLBACK_BINDINGS) {
      const currentOptions = resolvePlayerOptions();
      const handler = currentOptions[callbackName];

      if (typeof handler !== "function") {
        continue;
      }

      instance.on(eventName, handler as WPlayerEventHandler<typeof eventName>);
      optionCallbackCleanups.push(() => {
        instance.off(eventName, handler as WPlayerEventHandler<typeof eventName>);
      });
    }
  }

  function bindForwardedEvents(instance: WPlayer): void {
    clearCleanups(forwardedEventCleanups);

    for (const [eventName] of CALLBACK_BINDINGS) {
      const handler = (...args: WPlayerEventMap[typeof eventName]): void => {
        dispatch(eventName, args);
      };

      instance.on(eventName, handler);
      forwardedEventCleanups.push(() => {
        instance.off(eventName, handler);
      });
    }
  }

  function mountPlayer(): void {
    if (!container) {
      return;
    }

    const currentOptions = resolvePlayerOptions();
    const instance = new WPlayer(container, stripPlayerCallbacks(currentOptions));
    player = instance;
    bindForwardedEvents(instance);
    bindOptionCallbacks(instance);
    dispatch("instance", instance);
  }

  function destroyPlayer(): void {
    clearCleanups(optionCallbackCleanups);
    clearCleanups(forwardedEventCleanups);

    if (!player) {
      return;
    }

    const instance = player;
    player = null;
    instance.destroy();
    dispatch("instance", null);
  }

  function recreatePlayer(): void {
    destroyPlayer();
    mountPlayer();
  }

  onMount(() => {
    mounted = true;
    optionsSignature = createOptionsSignature(resolvePlayerOptions());
    mountPlayer();

    return () => {
      mounted = false;
      destroyPlayer();
    };
  });

  $: if (mounted) {
    if (!options && src === undefined) {
      optionsSignature = "";
      destroyPlayer();
    } else {
      const nextSignature = createOptionsSignature(resolvePlayerOptions());

      if (nextSignature !== optionsSignature) {
        optionsSignature = nextSignature;
        recreatePlayer();
      } else if (player) {
        bindOptionCallbacks(player);
      }
    }
  }
</script>

<div bind:this={container} {id} class={className} {style}></div>
