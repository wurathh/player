export function normalizeLanguageTag(language: string): string {
  return language.trim().replaceAll("_", "-").toLowerCase();
}

export function getLanguageFallbackChain(language: string): string[] {
  const normalized = normalizeLanguageTag(language);
  if (!normalized) {
    return [];
  }

  const segments = normalized.split("-").filter(Boolean);
  const candidates: string[] = [];

  for (let index = segments.length; index > 0; index -= 1) {
    candidates.push(segments.slice(0, index).join("-"));
  }

  return candidates;
}

export function expandLanguagePreferences(
  languages: readonly (string | null | undefined)[],
): string[] {
  const candidates = new Set<string>();

  for (const language of languages) {
    if (!language) {
      continue;
    }

    for (const candidate of getLanguageFallbackChain(language)) {
      candidates.add(candidate);
    }
  }

  return [...candidates];
}

export function resolveSupportedLanguage<T extends string>(
  language: string | null | undefined,
  supported: readonly T[],
  fallback: T,
): T {
  const supportedLanguages = new Set<string>(supported);

  for (const candidate of getLanguageFallbackChain(language ?? "")) {
    if (supportedLanguages.has(candidate)) {
      return candidate as T;
    }
  }

  return fallback;
}

export function resolvePreferredSupportedLanguage<T extends string>(
  languages: readonly (string | null | undefined)[],
  supported: readonly T[],
  fallback: T,
): T {
  const supportedLanguages = new Set<string>(supported);

  for (const candidate of expandLanguagePreferences(languages)) {
    if (supportedLanguages.has(candidate)) {
      return candidate as T;
    }
  }

  return fallback;
}
