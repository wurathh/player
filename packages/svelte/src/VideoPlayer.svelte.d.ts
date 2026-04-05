import type { SvelteComponentTyped } from "svelte";

import type { WPlayer, WPlayerEventMap, WPlayerOptions } from "@wurathh/player-core";

type SharedComponentProps = {
  id?: string;
  className?: string;
  style?: string;
};

type FlatVideoPlayerProps = SharedComponentProps &
  WPlayerOptions & {
    options?: undefined;
  };

type NestedVideoPlayerProps = SharedComponentProps & {
  options: WPlayerOptions;
};

export type VideoPlayerProps = FlatVideoPlayerProps | NestedVideoPlayerProps;

export type VideoPlayerEvents = {
  instance: CustomEvent<WPlayer | null>;
} & {
  [K in keyof WPlayerEventMap]: CustomEvent<WPlayerEventMap[K]>;
};

export default class VideoPlayer extends SvelteComponentTyped<
  VideoPlayerProps,
  VideoPlayerEvents,
  {}
> {}
