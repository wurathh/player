import Hls from "hls.js";
import { configureHlsRuntime } from "./player/hls-runtime.js";

configureHlsRuntime(() => Hls);

export * from "./public-api.js";
