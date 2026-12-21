import { describe, expect, test } from "bun:test";
import {
  formatRemainingTime,
  formatTime,
  getAvailableQualities,
  getNextSpeed,
  getThumbnailPosition,
  getVideoSourceUrl,
  mergeConfig,
} from "./player.js";

describe("formatTime", () => {
  test("formats seconds and minutes", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(5)).toBe("0:05");
    expect(formatTime(65)).toBe("1:05");
  });

  test("formats hours when duration >= 3600s", () => {
    expect(formatTime(3661)).toBe("1:01:01");
  });

  test("handles invalid or negative values", () => {
    expect(formatTime(-10)).toBe("0:00");
    expect(formatTime(Number.NaN)).toBe("0:00");
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe("0:00");
  });

  test("formats remaining time", () => {
    expect(formatRemainingTime(30, 120)).toBe("-1:30");
  });
});

describe("getThumbnailPosition", () => {
  const preview = {
    url: "https://example.com/sprites.jpg",
    width: 160,
    height: 90,
    columns: 4,
    rows: 2,
  };

  test("returns origin for invalid duration or grid", () => {
    expect(getThumbnailPosition(10, 0, preview)).toEqual({ x: 0, y: 0 });
    expect(getThumbnailPosition(10, Number.NaN, preview)).toEqual({ x: 0, y: 0 });
    expect(getThumbnailPosition(10, 100, { ...preview, columns: 0 })).toEqual({ x: 0, y: 0 });
  });

  test("calculates sprite offset and clamps bounds", () => {
    expect(getThumbnailPosition(0, 80, preview)).toEqual({ x: 0, y: 0 });
    expect(getThumbnailPosition(10, 80, preview)).toEqual({ x: 160, y: 0 });
    expect(getThumbnailPosition(40, 80, preview)).toEqual({ x: 0, y: 90 });
    expect(getThumbnailPosition(100, 80, preview)).toEqual({ x: 480, y: 90 });
    expect(getThumbnailPosition(-5, 80, preview)).toEqual({ x: 0, y: 0 });
  });
});

describe("quality helpers", () => {
  const sources = [
    { src: "https://example.com/480.mp4", quality: 480 },
    { src: "https://example.com/1080.mp4", quality: 1080 },
    { src: "https://example.com/720.mp4", quality: 720 },
  ];

  test("sorts available qualities descending", () => {
    expect(getAvailableQualities("https://example.com/video.mp4")).toEqual([]);
    expect(getAvailableQualities(sources)).toEqual([1080, 720, 480]);
  });

  test("resolves matching or highest quality source url", () => {
    expect(getVideoSourceUrl(sources, 720)).toBe("https://example.com/720.mp4");
    expect(getVideoSourceUrl(sources)).toBe("https://example.com/1080.mp4");
    expect(getVideoSourceUrl("https://example.com/video.mp4")).toBe("https://example.com/video.mp4");
  });
});

describe("getNextSpeed", () => {
  test("steps playback speed up and down within bounds", () => {
    expect(getNextSpeed(1, "up")).toBe(1.25);
    expect(getNextSpeed(1, "down")).toBe(0.75);
    expect(getNextSpeed(2, "up")).toBe(2);
    expect(getNextSpeed(0.25, "down")).toBe(0.25);
  });
});

describe("mergeConfig", () => {
  test("deeply merges nested config objects without mutating defaults", () => {
    const config = mergeConfig({
      controls: {
        seekTime: 15,
        visibility: { pip: { mobile: false } },
      },
    });

    expect(config.controls.seekTime).toBe(15);
    expect(config.controls.autohide).toBe(true);
    expect(config.controls.visibility.pip).toEqual({ mobile: false });
  });
});
