import type { SubtitleCue, SubtitleTrack } from "../types/player.js";

function normalizeSubtitleContent(content: string): string {
  return content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

function parseTimestamp(timestamp: string): number {
  const normalized = timestamp.trim().replace(",", ".").split(/\s+/)[0] ?? "";
  const parts = normalized.split(":");

  if (parts.length === 3) {
    return (
      Number.parseFloat(parts[0] ?? "0") * 3600 +
      Number.parseFloat(parts[1] ?? "0") * 60 +
      Number.parseFloat(parts[2] ?? "0")
    );
  }

  if (parts.length === 2) {
    return Number.parseFloat(parts[0] ?? "0") * 60 + Number.parseFloat(parts[1] ?? "0");
  }

  return 0;
}

function parseTimingLine(line: string): { startTime: number; endTime: number } | null {
  if (!line.includes("-->")) {
    return null;
  }

  const [start, end] = line.split("-->").map((value) => value.trim());
  return {
    startTime: parseTimestamp(start ?? "0"),
    endTime: parseTimestamp(end ?? "0"),
  };
}

export function parseVtt(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const lines = normalizeSubtitleContent(content).split("\n");
  let index = 0;

  if ((lines[0] ?? "").trim().startsWith("WEBVTT")) {
    index += 1;
  }

  while (index < lines.length) {
    const line = (lines[index] ?? "").trim();
    if (!line) {
      index += 1;
      continue;
    }

    if (/^(NOTE|STYLE|REGION)\b/.test(line)) {
      index += 1;
      while (index < lines.length && (lines[index] ?? "").trim() !== "") {
        index += 1;
      }
      continue;
    }

    let timingLine = line;
    if (!timingLine.includes("-->")) {
      const nextLine = (lines[index + 1] ?? "").trim();
      if (!nextLine.includes("-->")) {
        index += 1;
        continue;
      }

      timingLine = nextLine;
      index += 1;
    }

    const timing = parseTimingLine(timingLine);
    if (!timing) {
      index += 1;
      continue;
    }

    const textLines: string[] = [];
    index += 1;
    while (index < lines.length && (lines[index] ?? "").trim() !== "") {
      textLines.push((lines[index] ?? "").trim());
      index += 1;
    }

    if (textLines.length > 0) {
      cues.push({
        startTime: timing.startTime,
        endTime: timing.endTime,
        text: textLines.join("\n"),
      });
    }
  }

  return cues;
}

export function parseSrt(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];

  for (const block of normalizeSubtitleContent(content).split(/\n\s*\n/)) {
    const lines = block.trim().split("\n");
    const timeLine = lines.find((line) => line.includes("-->"));

    if (!timeLine) {
      continue;
    }

    const timing = parseTimingLine(timeLine);
    const timeLineIndex = lines.indexOf(timeLine);
    const textLines = lines.slice(timeLineIndex + 1);

    if (timing && textLines.length > 0) {
      cues.push({
        startTime: timing.startTime,
        endTime: timing.endTime,
        text: textLines.join("\n"),
      });
    }
  }

  return cues;
}

async function parseInWorker(type: "vtt" | "srt", raw: string): Promise<SubtitleCue[]> {
  if (typeof Worker === "undefined") {
    return type === "vtt" ? parseVtt(raw) : parseSrt(raw);
  }

  const workerSource = `
self.onmessage = function(event) {
  const normalize = function(content) {
    return (content || "").replace(/^\\uFEFF/, "").replace(/\\r\\n?/g, "\\n");
  };
	const parse = function(timestamp) {
		const normalized = (timestamp || "").trim().replace(",", ".").split(/\\s+/)[0] || "";
		const parts = normalized.split(":");
		if (parts.length === 3) {
			return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
		}
		if (parts.length === 2) {
			return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
		}
		return 0;
	};
  const parseTiming = function(line) {
    if (!(line || "").includes("-->")) {
      return null;
    }
    const parts = line.split("-->").map(function(value) { return value.trim(); });
    return { startTime: parse(parts[0] || "0"), endTime: parse(parts[1] || "0") };
  };
	const parseVtt = function(content) {
		const cues = [];
		const lines = normalize(content).split("\\n");
		let index = 0;
    if ((lines[0] || "").trim().startsWith("WEBVTT")) {
      index += 1;
    }
		while (index < lines.length) {
			const line = (lines[index] || "").trim();
      if (!line) {
        index += 1;
        continue;
      }
      if (/^(NOTE|STYLE|REGION)\\b/.test(line)) {
        index += 1;
        while (index < lines.length && (lines[index] || "").trim() !== "") {
          index += 1;
        }
        continue;
      }
      let timingLine = line;
      if (!timingLine.includes("-->")) {
        const nextLine = (lines[index + 1] || "").trim();
        if (!nextLine.includes("-->")) {
          index += 1;
          continue;
        }
        timingLine = nextLine;
        index += 1;
      }
      const timing = parseTiming(timingLine);
      if (!timing) {
        index += 1;
        continue;
      }
      const textLines = [];
      index += 1;
      while (index < lines.length && (lines[index] || "").trim() !== "") {
        textLines.push((lines[index] || "").trim());
        index += 1;
      }
      if (textLines.length > 0) {
        cues.push({ startTime: timing.startTime, endTime: timing.endTime, text: textLines.join("\\n") });
      }
		}
		return cues;
	};
	const parseSrt = function(content) {
		const cues = [];
		for (const block of normalize(content).split(/\\n\\s*\\n/)) {
			const lines = block.trim().split("\\n");
			const timeLine = lines.find(function(line) { return line.includes("-->"); });
			if (!timeLine) {
				continue;
			}
			const timing = parseTiming(timeLine);
			const timeLineIndex = lines.indexOf(timeLine);
			const textLines = lines.slice(timeLineIndex + 1);
			if (timing && textLines.length > 0) {
				cues.push({ startTime: timing.startTime, endTime: timing.endTime, text: textLines.join("\\n") });
			}
		}
		return cues;
	};
	self.postMessage(event.data.type === "vtt" ? parseVtt(event.data.raw) : parseSrt(event.data.raw));
};`;

  let workerUrl: string | null = null;
  let worker: Worker;

  try {
    const blob = new Blob([workerSource], { type: "application/javascript" });
    workerUrl = URL.createObjectURL(blob);
    worker = new Worker(workerUrl);
  } catch {
    if (workerUrl) {
      URL.revokeObjectURL(workerUrl);
    }
    return type === "vtt" ? parseVtt(raw) : parseSrt(raw);
  }

  const resolvedWorkerUrl = workerUrl;

  return await new Promise<SubtitleCue[]>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<SubtitleCue[]>) => {
      resolve(event.data);
      worker.terminate();
      URL.revokeObjectURL(resolvedWorkerUrl);
    };
    worker.onerror = (event) => {
      reject(event.error ?? new Error("Subtitle parsing worker failed"));
      worker.terminate();
      URL.revokeObjectURL(resolvedWorkerUrl);
    };
    worker.postMessage({ type, raw });
  });
}

export async function loadSubtitleCues(
  track: SubtitleTrack,
  options: { signal?: AbortSignal } = {},
): Promise<SubtitleCue[]> {
  const response = await fetch(track.src, { signal: options.signal });
  if (!response.ok) {
    throw new Error(`Subtitle request failed with status ${response.status}`);
  }

  const raw = (await response.text()).trim();
  const isVtt =
    track.src.endsWith(".vtt") || raw.startsWith("WEBVTT") || track.src.startsWith("data:text/vtt");

  return parseInWorker(isVtt ? "vtt" : "srt", raw);
}
