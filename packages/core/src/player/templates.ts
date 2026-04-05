import { Icons } from "../icons/index.js";
import { getQualityLabel } from "../utils/player.js";
import type {
  AudioTrack,
  Chapter,
  PlayerState,
  SettingsView,
  SubtitleTrack,
  ThumbnailPreview,
} from "../types/player.js";

type Translator = (path: string, args?: Record<string, string | number>) => string;

const escapeAttribute = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

interface PlayerTemplateContext {
  poster?: string;
  subtitles: SubtitleTrack[];
  chapters: Chapter[];
  thumbnailPreview?: ThumbnailPreview;
  skipTime: number;
  formatNumber: (value: number) => string;
  formatTime: (value: number) => string;
  pipEnabled: boolean;
  playsinline: boolean;
  aspectRatio: string;
  t: Translator;
}

interface SettingsTemplateContext {
  view: SettingsView;
  availableQualities: number[];
  allowAutoQuality: boolean;
  speedOptions: number[];
  state: PlayerState;
  subtitles: SubtitleTrack[];
  audioTracks: AudioTrack[];
  t: Translator;
  formatNumber: (value: number) => string;
  formatPlaybackRate: (value: number) => string;
  formatQualityValue: (value: number) => string;
}

export function renderPlayerTemplate({
  poster,
  subtitles,
  chapters,
  thumbnailPreview,
  skipTime,
  formatNumber,
  formatTime,
  pipEnabled,
  playsinline,
  aspectRatio,
  t,
}: PlayerTemplateContext): string {
  const safePoster = poster ? escapeAttribute(poster) : "";
  const safeAspectRatio = escapeAttribute(aspectRatio);

  return `
<img class="wplyr-poster" src="${safePoster}" alt="" data-ref="poster"${poster ? "" : ' style="display:none"'}>
<video class="wplyr-video"${playsinline ? " playsinline" : ""} preload="metadata" data-ref="video" style="aspect-ratio:${safeAspectRatio}">
	<track kind="captions" src="data:text/vtt;base64,V0VCVlRUCg==" label="Captions">
	${subtitles.map((track) => `<track kind="subtitles" src="${escapeAttribute(track.src)}" srclang="${escapeAttribute(track.srcLang)}" label="${escapeAttribute(track.label)}" data-generated-subtitle="true">`).join("")}
</video>
<div class="wplyr-double-tap-overlay" style="left:0;justify-content:flex-end;padding-right:40px" data-ref="tapLeft"><span>&laquo; ${formatNumber(skipTime)}s</span></div>
<div class="wplyr-double-tap-overlay" style="right:0;justify-content:flex-start;padding-left:40px" data-ref="tapRight"><span>${formatNumber(skipTime)}s &raquo;</span></div>
<div class="wplyr-subtitles" aria-live="polite" data-ref="subtitleDisplay" style="display:none"></div>
<div class="wplyr-status-announcer" aria-live="polite" aria-atomic="true" data-ref="statusAnnouncer" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"></div>
<output class="wplyr-loading-overlay" aria-label="${t("status.loading")}" data-ref="loader">
	<div class="wplyr-spinner"><div class="wplyr-spinner-circle"></div></div>
</output>
<div class="wplyr-error-overlay" role="alertdialog" aria-modal="false" tabindex="-1" data-ref="errorOverlay" style="display:none">
	<div class="wplyr-error-content">
		${Icons.error.replace("<svg", '<svg class="wplyr-error-icon"')}
		<h3 class="wplyr-error-title">${t("errors.playbackError")}</h3>
		<p class="wplyr-error-message" data-ref="errorMsg"></p>
		<button type="button" class="wplyr-retry-button" data-ref="retryBtn" aria-label="${t("errors.retryLabel")}">${Icons.retry}${t("errors.retry")}</button>
	</div>
</div>
<button type="button" class="wplyr-big-play-button" data-ref="bigPlay" aria-label="${t("controls.play")}">${Icons.play}</button>
<div class="wplyr-controls wplyr-visible" data-ref="controls">
	<div class="wplyr-progress-container">
		<div class="wplyr-chapter-title" data-ref="chapterTitle" style="display:none"></div>
		<div class="wplyr-progress-bar" role="slider" aria-label="${t("aria.videoProgress")}" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" tabindex="0" data-ref="progressBar">
			<div class="wplyr-progress-track" data-ref="progressTrack">
				<div class="wplyr-progress-track-inner">
					<div class="wplyr-progress-fill" data-ref="progressFill"></div>
					<div class="wplyr-progress-buffered" data-ref="progressBuffered"></div>
				</div>
				${chapters.map((chapter) => `<div class="wplyr-chapter-marker" style="left:0%" title="${escapeAttribute(chapter.title)}" data-chapter-id="${escapeAttribute(chapter.id)}"></div>`).join("")}
				<div class="wplyr-progress-thumb" data-ref="progressThumb"></div>
			</div>
			<div class="wplyr-hover-preview" data-ref="hoverPreview" style="display:none">
				<div class="wplyr-thumbnail-preview" data-ref="thumbPreview"${thumbnailPreview ? "" : ' style="display:none"'}></div>
				<div class="wplyr-hover-time" data-ref="hoverTime"></div>
			</div>
		</div>
	</div>
	<div class="wplyr-controls-row">
		<div class="wplyr-controls-left">
			<button type="button" class="wplyr-control-button wplyr-skip-button" data-ref="skipBack" aria-label="${t("controls.rewind", { seektime: skipTime })}">${Icons.skipBack}</button>
			<button type="button" class="wplyr-control-button wplyr-play-pause-button" data-ref="playPause" aria-label="${t("controls.play")}">${Icons.play}</button>
			<button type="button" class="wplyr-control-button wplyr-skip-button" data-ref="skipFwd" aria-label="${t("controls.forward", { seektime: skipTime })}">${Icons.skipForward}</button>
			<fieldset class="wplyr-volume-control" role="toolbar" style="border:none;padding:0;margin:0" data-ref="volumeControl">
				<button type="button" class="wplyr-control-button wplyr-mute-button" data-ref="muteBtn" aria-label="${t("controls.mute")}">${Icons.volumeHigh}</button>
				<div class="wplyr-volume-slider-container" data-ref="volContainer">
					<div class="wplyr-volume-slider" role="slider" aria-label="${t("controls.volume")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" tabindex="0" data-ref="volSlider">
						<div class="wplyr-volume-track" data-ref="volTrack">
							<div class="wplyr-volume-track-inner">
								<div class="wplyr-volume-fill" data-ref="volFill"></div>
							</div>
							<div class="wplyr-volume-thumb" data-ref="volThumb"></div>
						</div>
					</div>
				</div>
			</fieldset>
			<button type="button" class="wplyr-time-display" data-ref="timeDisplay">
				<span class="wplyr-current-time" data-ref="currentTimeEl">${formatTime(0)}</span>
				<span class="wplyr-time-separator" data-ref="timeSeparator">/</span>
				<span class="wplyr-duration" data-ref="durationEl">${formatTime(0)}</span>
			</button>
			<button type="button" class="wplyr-live-badge" data-ref="liveBadge" style="display:none">${t("controls.live")}</button>
		</div>
		<div class="wplyr-controls-right">
			${pipEnabled ? `<button class="wplyr-control-button wplyr-pip-btn" type="button" aria-label="${t("aria.pip")}" data-ref="pipBtn">${Icons.pip}</button>` : ""}
			<button type="button" class="wplyr-control-button wplyr-settings-button" data-ref="settingsBtn" aria-label="${t("controls.settings")}" aria-expanded="false">${Icons.settings}</button>
			<button type="button" class="wplyr-control-button wplyr-fullscreen-button" data-ref="fsBtn" aria-label="${t("controls.enterFullscreen")}">${Icons.fullscreen}</button>
		</div>
	</div>
</div>
<div class="wplyr-settings-menu" role="dialog" aria-label="${t("aria.settings")}" data-ref="settingsMenu" style="display:none"></div>`;
}

export function renderSettingsTemplate({
  view,
  availableQualities,
  allowAutoQuality,
  speedOptions,
  state,
  subtitles,
  audioTracks,
  t,
  formatNumber,
  formatPlaybackRate,
  formatQualityValue,
}: SettingsTemplateContext): string {
  const header = (title: string) =>
    `<div class="wplyr-settings-header"><span class="wplyr-settings-item-label">${title}</span><button type="button" class="wplyr-control-button" data-action="closeSettings" aria-label="${t("settings.close")}">${Icons.close}</button></div>`;
  const backButton = (label: string) =>
    `<button type="button" class="wplyr-settings-item wplyr-settings-back-item" data-action="settingsBack">${Icons.chevronLeft}<span class="wplyr-settings-item-label">${label}</span></button>`;

  if (view === "quality") {
    const autoItem = allowAutoQuality
      ? `<button type="button" class="wplyr-settings-item${state.currentQuality === null ? " wplyr-active" : ""}" data-action="setQualityAuto" data-setting-option-group="quality" data-setting-option-value="auto" role="menuitemradio" aria-checked="${state.currentQuality === null}">${t("settings.auto")}</button>`
      : "";

    return `${header(t("settings.quality"))}<div class="wplyr-settings-list" role="menu">${backButton(t("settings.quality"))}${autoItem}${availableQualities
      .map((quality) => {
        const active = state.currentQuality === quality ? " wplyr-active" : "";
        return `<button type="button" class="wplyr-settings-item${active}" data-action="setQuality" data-quality="${quality}" data-setting-option-group="quality" data-setting-option-value="${quality}" role="menuitemradio" aria-checked="${state.currentQuality === quality}"><span class="wplyr-quality-label">${formatQualityValue(quality)}</span>${quality >= 480 ? `<span class="wplyr-quality-badge">${getQualityLabel(quality, formatQualityValue)}</span>` : ""}</button>`;
      })
      .join("")}</div>`;
  }

  if (view === "speed") {
    return `${header(t("settings.speed"))}<div class="wplyr-settings-list" role="menu">${backButton(t("settings.speed"))}${speedOptions
      .map((speed) => {
        const active = state.playbackRate === speed ? " wplyr-active" : "";
        return `<button type="button" class="wplyr-settings-item${active}" data-action="setSpeed" data-speed="${speed}" data-setting-option-group="speed" data-setting-option-value="${speed}" role="menuitemradio" aria-checked="${state.playbackRate === speed}">${speed === 1 ? t("settings.speedValues.normal") : formatPlaybackRate(speed)}</button>`;
      })
      .join("")}</div>`;
  }

  if (view === "subtitles") {
    const offActive = state.currentSubtitle === null ? " wplyr-active" : "";
    const items = subtitles
      .map((track) => {
        const active = state.currentSubtitle === track.srcLang ? " wplyr-active" : "";
        return `<button type="button" class="wplyr-settings-item${active}" data-action="setSubtitle" data-lang="${escapeAttribute(track.srcLang)}" data-setting-option-group="subtitles" data-setting-option-value="${escapeAttribute(track.srcLang)}" role="menuitemradio" aria-checked="${state.currentSubtitle === track.srcLang}">${track.label}</button>`;
      })
      .join("");

    return `${header(t("settings.subtitles"))}<div class="wplyr-settings-list" role="menu">${backButton(t("settings.subtitles"))}<button type="button" class="wplyr-settings-item${offActive}" data-action="setSubtitle" data-lang="" data-setting-option-group="subtitles" data-setting-option-value="off" role="menuitemradio" aria-checked="${state.currentSubtitle === null}">${t("settings.off")}</button>${items}</div>`;
  }

  if (view === "audio") {
    return `${header(t("settings.audio"))}<div class="wplyr-settings-list" role="menu">${backButton(t("settings.audio"))}${audioTracks
      .map((track) => {
        const active = state.currentAudioTrack === track.id ? " wplyr-active" : "";
        return `<button type="button" class="wplyr-settings-item${active}" data-action="setAudio" data-track-id="${escapeAttribute(track.id)}" data-setting-option-group="audio" data-setting-option-value="${escapeAttribute(track.id)}" role="menuitemradio" aria-checked="${state.currentAudioTrack === track.id}">${track.label}</button>`;
      })
      .join("")}</div>`;
  }

  const audioItem =
    audioTracks.length > 1
      ? `<button type="button" class="wplyr-settings-item" data-action="settingsView" data-view="audio" role="menuitem"><span class="wplyr-settings-item-label">${t("settings.audio")}</span><span class="wplyr-settings-item-value" data-setting-summary="audio">${audioTracks.find((track) => track.id === state.currentAudioTrack)?.label ?? t("settings.default")}</span>${Icons.chevronRight.replace("<svg", '<svg class="wplyr-settings-arrow"')}</button>`
      : "";

  const qualityItem =
    availableQualities.length > 0
      ? `<button type="button" class="wplyr-settings-item" data-action="settingsView" data-view="quality" role="menuitem"><span class="wplyr-settings-item-label">${t("settings.quality")}</span><span class="wplyr-settings-item-value" data-setting-summary="quality">${state.currentQuality ? getQualityLabel(state.currentQuality, formatQualityValue) : t("settings.auto")}</span>${Icons.chevronRight.replace("<svg", '<svg class="wplyr-settings-arrow"')}</button>`
      : "";

  const subtitleItem =
    subtitles.length > 0
      ? `<button type="button" class="wplyr-settings-item" data-action="settingsView" data-view="subtitles" role="menuitem"><span class="wplyr-settings-item-label">${t("settings.subtitles")}</span><span class="wplyr-settings-item-value" data-setting-summary="subtitles">${state.currentSubtitle ? (subtitles.find((track) => track.srcLang === state.currentSubtitle)?.label ?? t("settings.enabled")) : t("settings.off")}</span>${Icons.chevronRight.replace("<svg", '<svg class="wplyr-settings-arrow"')}</button>`
      : "";

  return `${header(t("controls.settings"))}<div class="wplyr-settings-list" role="menu">${qualityItem}<button type="button" class="wplyr-settings-item" data-action="settingsView" data-view="speed" role="menuitem"><span class="wplyr-settings-item-label">${t("settings.speed")}</span><span class="wplyr-settings-item-value" data-setting-summary="speed">${formatPlaybackRate(state.playbackRate)}</span>${Icons.chevronRight.replace("<svg", '<svg class="wplyr-settings-arrow"')}</button>${subtitleItem}${audioItem}</div>`;
}
