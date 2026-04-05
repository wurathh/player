export interface HlsMediaPlaylistLike {
  id?: number | string;
  lang?: string;
  name?: string;
  default?: boolean;
}

export interface HlsLevelLike {
  height?: number;
}

export interface HlsInstanceLike {
  audioTrack: number;
  audioTracks: HlsMediaPlaylistLike[];
  currentLevel: number;
  levels: HlsLevelLike[];
  nextLevel: number;
  attachMedia(video: HTMLVideoElement): void;
  destroy(): void;
  loadSource(url: string): void;
  on(event: string, listener: (event: string, data: any) => void): void;
  recoverMediaError(): void;
  startLoad(): void;
}

export interface HlsRuntimeLike {
  ErrorTypes: {
    MEDIA_ERROR: string;
    NETWORK_ERROR: string;
  };
  Events: {
    AUDIO_TRACK_SWITCHED: string;
    AUDIO_TRACKS_UPDATED: string;
    ERROR: string;
    LEVEL_LOADED: string;
    LEVEL_SWITCHED: string;
    MANIFEST_PARSED: string;
    MEDIA_ATTACHED: string;
  };
  isSupported(): boolean;
  new (): HlsInstanceLike;
}

export type HlsRuntimeLoader = () => Promise<HlsRuntimeLike> | HlsRuntimeLike;

let hlsRuntimeLoader: HlsRuntimeLoader | null = null;

export function configureHlsRuntime(loader: HlsRuntimeLoader): void {
  hlsRuntimeLoader = loader;
}

export async function getHlsRuntime(): Promise<HlsRuntimeLike | null> {
  if (!hlsRuntimeLoader) {
    return null;
  }

  return hlsRuntimeLoader();
}
