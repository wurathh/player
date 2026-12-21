import type { MediaErrorInfo } from "../types/player.js";

export function createPlayerError(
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

export function getHlsFatalReason(details: string | undefined): MediaErrorInfo["reason"] {
  return details?.includes("MANIFEST") ? "hls_manifest_error" : "hls_error";
}

export function createHlsError(
  message: string,
  type: "network" | "decode" | "source" = "source",
  reason: MediaErrorInfo["reason"] = type === "network"
    ? "hls_network_retry_exhausted"
    : "hls_error",
  recoverable = type === "network",
): MediaErrorInfo {
  return createPlayerError(message, type, reason, recoverable);
}

export function createPlaybackExceptionError(error: DOMException): MediaErrorInfo {
  if (error.name === "NotAllowedError") {
    return createPlayerError(
      error.message || "Playback was blocked by browser policy",
      "source",
      "playback_not_allowed",
      true,
    );
  }

  if (error.name === "NotSupportedError") {
    return createPlayerError(
      error.message || "Video format not supported",
      "source",
      "source_not_supported",
      false,
    );
  }

  if (error.name === "InvalidStateError") {
    return createPlayerError(
      error.message || "Video is not ready to play",
      "source",
      "invalid_playback_state",
      true,
    );
  }

  return createPlayerError(error.message || "Playback failed", "unknown", "unknown", false);
}
