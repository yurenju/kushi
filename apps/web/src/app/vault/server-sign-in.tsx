import { useEffect, useId, useRef, useState } from "react";
import type { ServerSignIn, ServerTrouble, SignInFailed } from "../../adapters/vault-source.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import { vaultListMessages } from "./vault-list.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A server's address as people write it: its host, without the scheme. */
export const hostOf = (server: string): string =>
  URL.canParse(server) ? new URL(server).host : server;

/** What to say when a Kushi server cannot be used. */
export const troubleText = (server: string, trouble: ServerTrouble | "invalidAddress"): string => {
  switch (trouble) {
    case "outdatedServer":
      return t(vaultListMessages.outdatedServer, { server: hostOf(server) });
    case "outdatedApp":
      return t(vaultListMessages.outdatedApp, { server: hostOf(server) });
    case "unreachable":
      return t(vaultListMessages.unreachable, { server: hostOf(server) });
    case "signedOut":
      return t(vaultListMessages.signedOut, { server: hostOf(server) });
    case "invalidAddress":
      return t(vaultListMessages.invalidAddress);
    default:
      return unreachable(trouble);
  }
};

/** Moves focus into `form`'s first field as it shows: the person just asked for it. */
const useFocusFirstField = () => {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector("input")?.focus();
  }, []);
  return form;
};

/**
 * 連到 Kushi 伺服器 on the vault list: a form for the server's address.
 * Signing in leaves the app for the server's sign-in page; a server that
 * cannot be used says why, here, before that.
 */
export const ServerConnect = ({ server }: { readonly server: ServerSignIn }) => {
  const [address, setAddress] = useState(server.suggestedAddress);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const fieldId = useId();
  const form = useFocusFirstField();

  const signIn = async () => {
    setBusy(true);
    setProblem(undefined);
    const signedIn = await server.signIn(address);
    setBusy(false);
    match(signedIn, {
      // The browser is on its way to the server's sign-in page.
      Ok: () => undefined,
      Err: ({ error }: { error: SignInFailed }) => setProblem(troubleText(address, error.reason)),
    });
  };

  return (
    <form
      ref={form}
      className="server-connect"
      onSubmit={(event) => {
        event.preventDefault();
        void signIn();
      }}
    >
      <label htmlFor={fieldId}>{t(vaultListMessages.address)}</label>
      <input
        id={fieldId}
        className="text-field"
        type="text"
        inputMode="url"
        autoComplete="url"
        spellCheck={false}
        required
        value={address}
        onChange={(event) => setAddress(event.currentTarget.value)}
      />
      <button type="submit" className="button" disabled={busy}>
        {t(vaultListMessages.signIn)}
      </button>
      {problem !== undefined && (
        <p className="server-connect-problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
};

/** 在伺服器建立筆記庫… on the vault list: a form for the new vault's name. */
export const CreateServerVault = (props: {
  readonly onCreate: (name: string) => Promise<boolean>;
}) => {
  const [name, setName] = useState("");
  const [failed, setFailed] = useState(false);
  const fieldId = useId();
  const form = useFocusFirstField();
  return (
    <form
      ref={form}
      className="server-connect"
      onSubmit={(event) => {
        event.preventDefault();
        void props.onCreate(name.trim()).then((created) => setFailed(!created));
      }}
    >
      <label htmlFor={fieldId}>{t(vaultListMessages.vaultName)}</label>
      <input
        id={fieldId}
        className="text-field"
        required
        maxLength={64}
        data-1p-ignore
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      <button type="submit" className="button">
        {t(vaultListMessages.create)}
      </button>
      {failed && (
        <p className="server-connect-problem" role="alert">
          {t(vaultListMessages.notCreated)}
        </p>
      )}
    </form>
  );
};
