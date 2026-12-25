// How a device (裝置) is written where it is kept and sent: in the grant the
// server stores, and in the activity log it answers. The words between the
// two names are part of that form, the same in every interface language, and
// grants stored long ago have them: who shows a device reads it with
// `browserIn` and writes it in the language of the interface.

// oxlint-disable-next-line kushi/no-untranslated-text -- part of the form it is kept in, never shown.
const ON = " 上的 ";
const BETWEEN = " · ";

/** A browser, such as Chrome, and the system it runs on, such as macOS. */
export type BrowserOnSystem = { readonly browser: string; readonly system: string };

/** The stored form of a browser on a system. */
export const browserOnSystem = ({ browser, system }: BrowserOnSystem): string =>
  `${system}${ON}${browser}`;

/** The stored form of a device: the app, and where it was authorized. */
export const deviceNameOf = (client: string, where: string | undefined): string =>
  where === undefined ? client : `${client}${BETWEEN}${where}`;

/** The browser in a stored device, and the app before it, if there is one; undefined when it has none. */
export const browserIn = (
  stored: string,
): (BrowserOnSystem & { readonly client: string | undefined }) | undefined => {
  const start = stored.lastIndexOf(BETWEEN);
  const [system = "", browser = "", ...rest] = stored
    .slice(start === -1 ? 0 : start + BETWEEN.length)
    .split(ON);
  return system === "" || browser === "" || rest.length > 0
    ? undefined
    : { client: start === -1 ? undefined : stored.slice(0, start), browser, system };
};
