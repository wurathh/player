import type { PersistedPlayerState } from "../types/player.js";
import type { NavigatorWithConnection } from "./types.js";

export function isDataSaverEnabled(): boolean {
  const connectionNavigator = navigator as NavigatorWithConnection;
  const connection =
    connectionNavigator.connection ??
    connectionNavigator.mozConnection ??
    connectionNavigator.webkitConnection;

  return Boolean(
    connection &&
      (connection.saveData ||
        connection.effectiveType === "slow-2g" ||
        connection.effectiveType === "2g"),
  );
}

export function readPersistedState(key: string): PersistedPlayerState {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as PersistedPlayerState) : {};
  } catch {
    return {};
  }
}

export function writePersistedState(key: string, state: PersistedPlayerState): void {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage failures in private mode or restricted environments.
  }
}
