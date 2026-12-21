import { describe, expect, test } from "bun:test";
import { parseSrt, parseVtt } from "./subtitles.js";

describe("parseVtt", () => {
  test("parses basic cues with BOM and CRLF", () => {
    const input = "\uFEFFWEBVTT\r\n\r\n00:00:01.000 --> 00:00:03.500\r\nHello\r\nWorld\r\n";
    expect(parseVtt(input)).toEqual([
      {
        startTime: 1,
        endTime: 3.5,
        text: "Hello\nWorld",
      },
    ]);
  });

  test("ignores NOTE and STYLE blocks and supports cue identifiers", () => {
    const input = [
      "WEBVTT",
      "",
      "NOTE This is a comment",
      "spanning two lines",
      "",
      "STYLE",
      "::cue { color: white; }",
      "",
      "cue-1",
      "00:05.000 --> 00:07.250",
      "First line",
    ].join("\n");

    expect(parseVtt(input)).toEqual([
      {
        startTime: 5,
        endTime: 7.25,
        text: "First line",
      },
    ]);
  });
});

describe("parseSrt", () => {
  test("parses numbered multi-line SRT blocks", () => {
    const input = [
      "1",
      "00:00:02,000 --> 00:00:04,500",
      "Line 1",
      "Line 2",
      "",
      "2",
      "00:01:00,000 --> 00:01:02,000",
      "Second cue",
    ].join("\r\n");

    expect(parseSrt(input)).toEqual([
      { startTime: 2, endTime: 4.5, text: "Line 1\nLine 2" },
      { startTime: 60, endTime: 62, text: "Second cue" },
    ]);
  });
});
