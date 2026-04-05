import { ar } from "./ar.js";
import { de } from "./de.js";
import { en } from "./en.js";
import { es } from "./es.js";
import { fr } from "./fr.js";
import { hi } from "./hi.js";
import { it } from "./it.js";
import { ja } from "./ja.js";
import { ko } from "./ko.js";
import { nl } from "./nl.js";
import { pt } from "./pt.js";
import { ru } from "./ru.js";
import { tr } from "./tr.js";
import { zh } from "./zh.js";
import { resolvePreferredSupportedLanguage, resolveSupportedLanguage } from "../../utils/locale.js";

export const locales = {
  ar,
  de,
  en,
  es,
  fr,
  hi,
  it,
  ja,
  ko,
  nl,
  pt,
  ru,
  tr,
  zh,
} as const;

export type LocaleCode = keyof typeof locales;
export type LocaleInput = "auto" | LocaleCode | `${string}-${string}` | (string & {});

export const DEFAULT_LOCALE: LocaleCode = "en";
export const SUPPORTED_LOCALES = Object.keys(locales) as LocaleCode[];

function getBrowserLanguages(): string[] {
  if (typeof navigator === "undefined") {
    return [];
  }

  return navigator.languages?.length ? [...navigator.languages] : [navigator.language];
}

export function resolveLocale(locale?: string | null): LocaleCode {
  if (locale === "auto") {
    return resolvePreferredSupportedLanguage(
      getBrowserLanguages(),
      SUPPORTED_LOCALES,
      DEFAULT_LOCALE,
    );
  }

  return resolveSupportedLanguage(locale, SUPPORTED_LOCALES, DEFAULT_LOCALE);
}
