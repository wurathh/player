export const en = {
  controls: {
    play: "Play",
    pause: "Pause",
    restart: "Restart",
    rewind: "Rewind {seektime}s",
    forward: "Forward {seektime}s",
    mute: "Mute",
    unmute: "Unmute",
    enableCaptions: "Enable captions",
    disableCaptions: "Disable captions",
    enterFullscreen: "Enter fullscreen",
    exitFullscreen: "Exit fullscreen",
    enterPiP: "Enter Picture-in-Picture",
    exitPiP: "Exit Picture-in-Picture",
    pip: "Enter Picture in Picture",
    exitPip: "Exit Picture in Picture",
    settings: "Settings",
    videoPlayer: "Video Player",
    volume: "Volume",
    live: "Live",
    goLive: "Go live",
    showElapsed: "Show elapsed time",
    showRemaining: "Show remaining time",
  },
  settings: {
    audio: "Audio",
    quality: "Quality",
    speed: "Speed",
    subtitles: "Subtitles",
    qualityBadge: { 2160: "4K", 1440: "HD", 1080: "HD", 720: "HD", 576: "SD", 480: "SD" },
    speedValues: { normal: "Normal" },
    disabled: "Disabled",
    enabled: "Enabled",
    default: "Default",
    auto: "Auto",
    off: "Off",
    back: "Back",
    close: "Close",
    menu: "Player settings",
  },
  errors: {
    playbackError: "Playback Error",
    retry: "Retry",
    retryLabel: "Retry loading video",
    browserOnly: "WPlayer can only be created in a browser environment",
  },
  status: {
    loading: "Loading video",
    error: "Playback error",
    liveNow: "Live",
    liveBehind: "Behind live",
    speedChanged: "Playback speed changed to {speed}",
    subtitlesChanged: "Subtitles changed to {label}",
    subtitlesOff: "Subtitles turned off",
    audioChanged: "Audio track changed to {label}",
    captionsEnabled: "Captions enabled",
    captionsDisabled: "Captions disabled",
  },
  aria: {
    videoProgress: "Video progress",
    subtitles: "Subtitles",
    settings: "Settings",
    pip: "Picture in Picture",
    playerRegion: "Media player",
    settingsMenu: "Player settings menu",
    liveStatus: "Live playback status",
  },
  numbers: {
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
  },
} as const;

type WidenLocaleLeaves<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : { [K in keyof T]: WidenLocaleLeaves<T[K]> };

export type LocaleSchema = WidenLocaleLeaves<typeof en>;
