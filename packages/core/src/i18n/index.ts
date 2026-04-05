import { DEFAULT_LOCALE, SUPPORTED_LOCALES, locales } from "./locales/index.js";
import type { LocaleInput } from "./locales/index.js";
import {
  normalizeLanguageTag,
  resolvePreferredSupportedLanguage,
  resolveSupportedLanguage,
} from "../utils/locale.js";

interface TranslationTree {
  [key: string]: string | TranslationTree;
}

const DEFAULT_DIGIT_MAP = {
  "0": "0",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
} as const;

function deepMerge(target: TranslationTree, source: Record<string, unknown>): TranslationTree {
  const output: TranslationTree = { ...target };

  for (const key of Object.keys(source)) {
    const sourceValue = source[key];
    const targetValue = output[key];

    if (
      sourceValue &&
      typeof sourceValue === "object" &&
      !Array.isArray(sourceValue) &&
      targetValue &&
      typeof targetValue === "object" &&
      !Array.isArray(targetValue)
    ) {
      output[key] = deepMerge(
        targetValue as TranslationTree,
        sourceValue as Record<string, unknown>,
      );
      continue;
    }

    if (typeof sourceValue === "string") {
      output[key] = sourceValue;
    } else if (sourceValue && typeof sourceValue === "object" && !Array.isArray(sourceValue)) {
      output[key] = sourceValue as TranslationTree;
    }
  }

  return output;
}

function getBrowserLanguages(): string[] {
  if (typeof navigator === "undefined") {
    return [];
  }

  return navigator.languages?.length ? [...navigator.languages] : [navigator.language];
}

function normalizeCustomLocales(
  customLocales?: Record<string, Record<string, unknown>>,
): Record<string, Record<string, unknown>> {
  const normalizedLocales: Record<string, Record<string, unknown>> = {};

  for (const [localeCode, translations] of Object.entries(customLocales ?? {})) {
    const normalizedCode = normalizeLanguageTag(localeCode);
    if (!normalizedCode) {
      continue;
    }

    normalizedLocales[normalizedCode] = translations;
  }

  return normalizedLocales;
}

function resolveConfiguredLocale(
  locale: string | null | undefined,
  customLocales: Record<string, Record<string, unknown>>,
): string {
  const supportedLocales = [
    ...new Set<string>([...SUPPORTED_LOCALES, ...Object.keys(customLocales)]),
  ];

  if (locale === "auto") {
    return resolvePreferredSupportedLanguage(getBrowserLanguages(), supportedLocales, DEFAULT_LOCALE);
  }

  return resolveSupportedLanguage(locale, supportedLocales, DEFAULT_LOCALE);
}

export function resolveI18nLocale(config?: {
  locale?: LocaleInput;
  customLocales?: Record<string, Record<string, unknown>>;
}): string {
  const customLocales = normalizeCustomLocales(config?.customLocales);
  return resolveConfiguredLocale(config?.locale, customLocales);
}

export function resolveI18nNumberingSystem(config?: {
  numberingSystem?: "auto" | string;
}): string | undefined {
  if (!config?.numberingSystem || config.numberingSystem === "auto") {
    return undefined;
  }

  return config.numberingSystem;
}

export function localizeDigits(
  value: string,
  digitMap: Record<string, string> = DEFAULT_DIGIT_MAP,
): string {
  return value.replace(/\d/g, (digit) => digitMap[digit] ?? digit);
}

function extractDigitMap(translations: TranslationTree): Record<string, string> {
  const candidate = translations.numbers;
  if (!candidate || typeof candidate !== "object") {
    return { ...DEFAULT_DIGIT_MAP };
  }

  return {
    ...DEFAULT_DIGIT_MAP,
    ...Object.fromEntries(
      Object.entries(candidate).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    ),
  };
}

function buildI18nTranslations(config?: {
  locale?: LocaleInput;
  numberingSystem?: "auto" | string;
  translations?: Record<string, unknown>;
  customLocales?: Record<string, Record<string, unknown>>;
}) {
  const customLocales = normalizeCustomLocales(config?.customLocales);
  const locale = resolveConfiguredLocale(config?.locale, customLocales);
  const builtInBaseLocale = resolveSupportedLanguage(locale, SUPPORTED_LOCALES, DEFAULT_LOCALE);
  const base = locales[builtInBaseLocale] as TranslationTree;
  const customLocaleTranslations = customLocales[locale] ?? {};
  const translations = deepMerge(
    deepMerge(base, customLocaleTranslations),
    config?.translations ?? {},
  );

  return {
    locale,
    translations,
    digitMap: extractDigitMap(translations),
  };
}

export function createI18n(config?: {
  locale?: LocaleInput;
  numberingSystem?: "auto" | string;
  translations?: Record<string, unknown>;
  customLocales?: Record<string, Record<string, unknown>>;
}) {
  const { locale, translations, digitMap } = buildI18nTranslations(config);
  const numberingSystem = resolveI18nNumberingSystem(config);
  const numberFormatter = new Intl.NumberFormat(
    locale,
    numberingSystem ? { numberingSystem } : undefined,
  );

  return (path: string, args?: Record<string, string | number>): string => {
    const segments = path.split(".");
    let value: string | TranslationTree | undefined = translations;

    for (const segment of segments) {
      if (!value || typeof value !== "object") {
        value = undefined;
        break;
      }

      value = value[segment];
    }

    if (value === undefined) {
      return path;
    }

    if (typeof value === "string" && args) {
      return value.replace(/\{(\w+)\}/g, (_, token: string) => {
        const replacement = args[token];
        if (replacement === undefined) {
          return `{${token}}`;
        }

        return typeof replacement === "number"
          ? localizeDigits(numberFormatter.format(replacement), digitMap)
          : String(replacement);
      });
    }

    return typeof value === "string" ? value : path;
  };
}

export function resolveI18nDigitMap(config?: {
  locale?: LocaleInput;
  translations?: Record<string, unknown>;
  customLocales?: Record<string, Record<string, unknown>>;
}): Record<string, string> {
  return buildI18nTranslations(config).digitMap;
}
