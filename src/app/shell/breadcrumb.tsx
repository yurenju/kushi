import { useParams } from "@tanstack/react-router";
import { Fragment } from "react";
import { parseNotePath } from "../../core/vault/index.ts";
import { match } from "../../lib/result/index.ts";
import { useVault } from "../vault/vault-context.ts";

/** `設計.md` → `設計` and `.md`; a name without an extension keeps it all. */
const splitExtension = (name: string): readonly [string, string] => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
};

/**
 * Where the open note is: its folders, then its name, none of them links
 * (AppShell in docs/design-system.md). Before a note is picked, the vault's
 * name.
 */
export const Breadcrumb = () => {
  const vault = useVault();
  const { _splat: raw } = useParams({ strict: false });
  const segments = match(parseNotePath(raw ?? ""), {
    Ok: ({ value }): readonly string[] | undefined => value.split("/"),
    Err: () => undefined,
  });
  if (segments === undefined) {
    return <p className="breadcrumb">{vault.name}</p>;
  }
  const folders = segments.slice(0, -1);
  const [stem, extension] = splitExtension(segments.at(-1) ?? "");
  return (
    <p className="breadcrumb">
      {folders.map((folder, index) => (
        <Fragment key={folders.slice(0, index + 1).join("/")}>
          <span className="breadcrumb-folder">{folder}</span>
          <span className="breadcrumb-folder"> / </span>
        </Fragment>
      ))}
      <span className="breadcrumb-name">{stem}</span>
      <span className="breadcrumb-extension">{extension}</span>
    </p>
  );
};
