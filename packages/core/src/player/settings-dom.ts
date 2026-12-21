import { getQualityLabel } from "../utils/player.js";
import type { renderSettingsTemplate } from "./templates.js";

export type SettingsRenderContext = Parameters<typeof renderSettingsTemplate>[0];

export function getSettingsFocusableItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(
    menu.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function getSettingsFocusRestoreSelector(element: HTMLElement | null): string | null {
  if (!element?.dataset.action) {
    return null;
  }

  switch (element.dataset.action) {
    case "closeSettings":
    case "settingsBack":
    case "setQualityAuto":
      return `[data-action="${element.dataset.action}"]`;
    case "settingsView":
      return `[data-action="settingsView"][data-view="${element.dataset.view ?? ""}"]`;
    case "setQuality":
      return `[data-action="setQuality"][data-quality="${element.dataset.quality ?? ""}"]`;
    case "setSpeed":
      return `[data-action="setSpeed"][data-speed="${element.dataset.speed ?? ""}"]`;
    case "setSubtitle":
      return `[data-action="setSubtitle"][data-lang="${element.dataset.lang ?? ""}"]`;
    case "setAudio":
      return `[data-action="setAudio"][data-track-id="${element.dataset.trackId ?? ""}"]`;
    default:
      return null;
  }
}

export function getSettingsStructureSignature(context: SettingsRenderContext): string {
  return [
    context.view,
    context.allowAutoQuality ? "auto" : "manual",
    context.availableQualities.join(","),
    context.speedOptions.join(","),
    context.subtitles.map((track) => `${track.srcLang}:${track.label}`).join("|"),
    context.audioTracks.map((track) => `${track.id}:${track.label}`).join("|"),
  ].join("::");
}

function setSettingsSummaryValue(
  menu: HTMLElement,
  key: "quality" | "speed" | "subtitles" | "audio",
  value: string,
): boolean {
  const element = menu.querySelector<HTMLElement>(`[data-setting-summary="${key}"]`);
  if (!element) {
    return false;
  }

  if (element.textContent !== value) {
    element.textContent = value;
  }

  return true;
}

function patchSettingsOptionGroup(
  menu: HTMLElement,
  group: "quality" | "speed" | "subtitles" | "audio",
  activeValue: string,
): boolean {
  const items = menu.querySelectorAll<HTMLElement>(`[data-setting-option-group="${group}"]`);
  if (items.length === 0) {
    return false;
  }

  for (const item of items) {
    const isActive = (item.dataset.settingOptionValue ?? "") === activeValue;
    item.classList.toggle("wplyr-active", isActive);
    item.setAttribute("aria-checked", String(isActive));
  }

  return true;
}

export function patchSettingsMenu(menu: HTMLElement, context: SettingsRenderContext): boolean {
  switch (context.view) {
    case "main": {
      const qualityPatched =
        context.availableQualities.length === 0 ||
        setSettingsSummaryValue(
          menu,
          "quality",
          context.state.currentQuality
            ? getQualityLabel(context.state.currentQuality, context.formatQualityValue)
            : context.t("settings.auto"),
        );
      const speedPatched = setSettingsSummaryValue(
        menu,
        "speed",
        context.formatPlaybackRate(context.state.playbackRate),
      );
      const subtitlePatched =
        context.subtitles.length === 0 ||
        setSettingsSummaryValue(
          menu,
          "subtitles",
          context.state.currentSubtitle
            ? (context.subtitles.find((track) => track.srcLang === context.state.currentSubtitle)
                ?.label ?? context.t("settings.enabled"))
            : context.t("settings.off"),
        );
      const audioPatched =
        context.audioTracks.length <= 1 ||
        setSettingsSummaryValue(
          menu,
          "audio",
          context.audioTracks.find((track) => track.id === context.state.currentAudioTrack)
            ?.label ?? context.t("settings.default"),
        );
      return qualityPatched && speedPatched && subtitlePatched && audioPatched;
    }
    case "quality":
      return patchSettingsOptionGroup(
        menu,
        "quality",
        context.state.currentQuality === null ? "auto" : String(context.state.currentQuality),
      );
    case "speed":
      return patchSettingsOptionGroup(menu, "speed", String(context.state.playbackRate));
    case "subtitles":
      return patchSettingsOptionGroup(menu, "subtitles", context.state.currentSubtitle ?? "off");
    case "audio":
      return patchSettingsOptionGroup(menu, "audio", context.state.currentAudioTrack ?? "");
    default:
      return false;
  }
}
