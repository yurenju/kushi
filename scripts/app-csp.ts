// The app's Content-Security-Policy, which keeps a script injected into the
// page from running: the app holds the Kushi server's tokens in localStorage,
// where any script could read them. apps/web/vite.config.ts writes it to the
// build as `_headers`, which Cloudflare applies to the static files only; the
// server's own pages set theirs in apps/server/src/auth/pages.ts.
// scripts/verify-dist.ts checks the result.
//
// It also turns on Trusted Types: the browser then refuses a string given to
// `innerHTML`, `eval` and the like, and takes the address of a script only when
// the app's own policy does (apps/web/src/lib/trusted-types.ts).
//
// It is an allowlist: when the app loads a new kind of resource, or reaches a
// new kind of address, add it here, or the browser blocks it.
import { createHash } from "node:crypto";

const sha256Source = (script: string): string =>
  `'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`;

/** A comment, or a script with its attributes and text; a comment can mention `<script>`. */
const COMMENT_OR_SCRIPT = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

/** The scripts written in `html` itself, each as the CSP source that allows it. */
export const inlineScriptHashes = (html: string): readonly string[] =>
  // An HTML parser reads every line end as \n, and the browser hashes what it read.
  [...html.replace(/\r\n?/g, "\n").matchAll(COMMENT_OR_SCRIPT)].flatMap(([, attributes, script]) =>
    attributes === undefined || script === undefined || /\ssrc\s*=/i.test(attributes)
      ? []
      : [sha256Source(script)],
  );

type Directives = readonly (readonly string[])[];

const policyOf = (directives: Directives): string =>
  directives.map((directive) => directive.join(" ")).join("; ");

/** What a page may load, for the app whose built page is `indexHtml`. */
const sourcesOf = (indexHtml: string): Directives => [
  ["default-src", "'none'"],
  ["script-src", "'self'", ...inlineScriptHashes(indexHtml)],
  ["style-src", "'self'"],
  // Vite puts small font files into the CSS as data: URLs.
  ["font-src", "'self'", "data:"],
  // Attachments are blob: URLs; a note can embed any image on the web.
  // The app asks for one only once the person does (editor/view/embed-images.ts).
  // Safari does not turn http: images into https: ones, as the others do.
  ["img-src", "'self'", "blob:", "data:", "http:", "https:"],
  // Anyone's Kushi server. Not http:, so not one on localhost either.
  ["connect-src", "'self'", "https:", "wss:"],
  ["worker-src", "'self'"],
  ["manifest-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'none'"],
  ["form-action", "'none'"],
  ["frame-ancestors", "'none'"],
];

/** Only the policy named `default` can be made, and only once: by the app, as it starts. */
const TRUSTED_TYPES: Directives = [
  ["require-trusted-types-for", "'script'"],
  ["trusted-types", "default"],
];

/** The policy of the app's page, and of every other file but the service worker. */
export const appPolicy = (indexHtml: string): string =>
  policyOf([...sourcesOf(indexHtml), ...TRUSTED_TYPES]);

/**
 * The build's `_headers` file, for the app whose built page is `indexHtml`.
 *
 * The service worker goes without Trusted Types: Workbox writes it, and it
 * gives `importScripts` plain strings before any code of ours could make a
 * policy. Refused, no new version could ever install. It has no HTML to
 * write, and `script-src` still keeps it to the app's own files. The `!` line
 * takes the first rule's policy away; without it both would apply.
 */
export const cspHeaders = (indexHtml: string): string =>
  [
    `/*\n  Content-Security-Policy: ${appPolicy(indexHtml)}\n`,
    `/sw.js\n  ! Content-Security-Policy\n  Content-Security-Policy: ${policyOf(sourcesOf(indexHtml))}\n`,
  ].join("\n");
