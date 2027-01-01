/**
 * Trusted Types: under the app's Content-Security-Policy (scripts/app-csp.ts)
 * the browser refuses a plain string wherever it would become HTML, code or
 * the address of a script, unless the policy named `default` turns it into
 * something it trusts. The app's takes addresses on its own site, for its
 * workers and its service worker, and has nothing for HTML and code, so those
 * strings are always refused.
 *
 * As the default policy it also covers what libraries load, such as the
 * service worker's registration in `virtual:pwa-register`.
 */

/** TypeScript's DOM types do not have Trusted Types yet; this is what the app uses. */
type PolicyFactory = {
  readonly createPolicy: (
    name: string,
    rules: { readonly createScriptURL: (url: string) => string | null },
  ) => unknown;
};

declare global {
  var trustedTypes: PolicyFactory | undefined;
}

/** The whole address of the script at `url`, when the site of `page` has it; otherwise null. */
export const appScriptUrl = (url: string, page: string): string | null => {
  const whole = URL.parse(url, page);
  // Not `origin`: that of a blob: URL is the page's, whatever is in the blob.
  return whole?.href.startsWith(`${new URL(page).origin}/`) === true ? whole.href : null;
};

/**
 * Lets the app's own scripts load. Once, before anything starts a worker. A
 * browser without Trusted Types refuses nothing, so there it does nothing.
 */
export const allowAppScripts = ({
  trustedTypes,
  location,
}: {
  readonly trustedTypes?: PolicyFactory | undefined;
  readonly location: { readonly href: string };
}): void => {
  trustedTypes?.createPolicy("default", {
    createScriptURL: (url) => appScriptUrl(url, location.href),
  });
};
