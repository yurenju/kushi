/// <reference types="vite-plugin-pwa/vanillajs" />

interface ImportMetaEnv {
  /** Short hash of the commit this build came from; set by `define` in vite.config.ts. */
  readonly VITE_COMMIT_SHORT: string;
  /** The same commit, whole; set by `define` in vite.config.ts. */
  readonly VITE_COMMIT: string;
  /** Where this build is deployed: "production" or "preview"; set by `define` in vite.config.ts. */
  readonly VITE_ENVIRONMENT: "production" | "preview";
}

/** What the build writes into index.html and the service worker too (translations-plugin.ts). */
declare module "virtual:kushi-translations" {
  import type { Language } from "@kushi/core/lib/i18n/index.ts";
  /** Where each language's translations are served from; null for English, which is in the code. */
  export const translationFiles: Readonly<Record<Language, string | null>>;
  /** The cache they are kept in, for when the device is offline. */
  export const TRANSLATIONS_CACHE: string;
  /** The key in localStorage of the language chosen on this device. */
  export const LANGUAGE_KEY: string;
}

/** The translations index.html has asked for already, unless the language needs none (scripts/translations/boot-scripts.ts). */
declare var kushiTranslations:
  | { readonly file: string; readonly response: Promise<Response> }
  | undefined;
