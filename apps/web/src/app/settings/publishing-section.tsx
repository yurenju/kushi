import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  type ArticleProperty,
  fillIn,
  isBranch,
  isRepo,
  isSameRepo,
  pathRuleProblem,
  urlRuleProblem,
  type Variables,
} from "@kushi/core/core/publishing/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow } from "../joining.ts";
import { type Publishing, usePublishing } from "../publishing/publishing-state.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useGoneTo } from "./go-to-publishing.ts";
import {
  Example,
  PropertyDialog,
  RepoDialog,
  RuleDialog,
  TokenDialog,
} from "./publishing-dialogs.tsx";
import { publishingSettingsMessages as messages } from "./publishing-settings.messages.ts";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { useSettingsShown } from "./vault-settings.ts";

/** Which dialog is open: that of a setting, or of the property with that name, a new one with none. */
type Asking = "repo" | "token" | "path" | "url" | { readonly property: string | undefined };

/** A setting as it stands, the whole box a button that opens its dialog. */
const Box = (props: {
  /** The id of the setting's name. */
  readonly nameId?: string;
  /** What is set; undefined while nothing is. */
  readonly value: ReactNode;
  /** A second line under it. */
  readonly under?: ReactNode;
  readonly action?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) => {
  const id = useId();
  return (
    <button
      type="button"
      className="settings-box"
      aria-haspopup="dialog"
      aria-labelledby={`${props.nameId ?? ""} ${id}-value ${id}-action`.trim()}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span id={`${id}-value`} className="settings-box-value">
        {props.value ?? t(messages.notSet)}
        {props.under !== undefined && <span className="settings-box-folder">{props.under}</span>}
      </span>
      <span id={`${id}-action`} className="settings-box-action">
        {props.action ?? t(props.value === undefined ? messages.setUp : commonMessages.change)}
      </span>
    </button>
  );
};

/** What a property gets, in the list. */
const sourceText = (property: ArticleProperty): string =>
  property.from === "auto"
    ? t(messages.autoIs, { value: property.value })
    : property.from === "typed"
      ? t(messages.typed)
      : t(messages.choiceIs, { options: namesInRow(property.options) });

/** What there is to say of the token stored, beside what the settings say. */
const useToken = ({ shown: { token } }: Publishing, repo: string) => {
  const { clock } = useSaving();
  if (token === undefined) return { value: undefined, problem: t(messages.tokenUnknown) };
  if (token === null) return { value: undefined, problem: undefined };
  const ends = token.expires === undefined ? undefined : new Date(token.expires);
  const date = ends === undefined ? "" : t.date(ends, { dateStyle: "medium" });
  const expired = ends !== undefined && ends <= clock.now();
  return {
    value: t(messages.tokenSet),
    under: ends === undefined || expired ? undefined : t(messages.tokenExpires, { date }),
    problem: !isSameRepo(token.repo, repo)
      ? t(messages.tokenElsewhere, { repo: token.repo })
      : expired
        ? t(messages.tokenExpired, { date })
        : undefined,
  };
};

const Fields = (props: { readonly publishing: Publishing }) => {
  const { publishing } = props;
  const { publishing: now, off } = useSettingsShown();
  const { clock } = useSaving();
  const [asking, setAsking] = useState<Asking>();
  const token = useToken(publishing, now.repo);
  const ids = useId();
  const onEnd = () => setAsking(undefined);
  const example: Variables = {
    date: localDay(clock.now()),
    name: "my-article",
    title: t(messages.exampleTitle),
  };
  const disabled = off !== undefined;
  const hasRepo = isRepo(now.repo) && isBranch(now.branch);
  return (
    <>
      <Row name={t(messages.where)} nameId={`${ids}-where`} description={t(messages.whereAbout)}>
        <Box
          nameId={`${ids}-where`}
          value={now.repo || undefined}
          under={now.branch === "" ? undefined : t(messages.onBranch, { branch: now.branch })}
          disabled={disabled}
          onClick={() => setAsking("repo")}
        />
      </Row>
      <Row name={t(messages.token)} nameId={`${ids}-token`} description={t(messages.tokenAbout)}>
        <Box
          nameId={`${ids}-token`}
          value={hasRepo ? token.value : t(messages.repoFirst)}
          under={token.under}
          {...(token.value === undefined
            ? { action: t(messages.setUp) }
            : { action: t(messages.replace) })}
          disabled={disabled || !hasRepo || publishing.shown.token === undefined}
          onClick={() => setAsking("token")}
        />
        {hasRepo && token.problem !== undefined && (
          <p className="settings-problem">{token.problem}</p>
        )}
      </Row>
      <Row name={t(messages.place)} nameId={`${ids}-path`} description={t(messages.placeAbout)}>
        <Box
          nameId={`${ids}-path`}
          value={now.path === "" ? undefined : <code>{now.path}</code>}
          disabled={disabled}
          onClick={() => setAsking("path")}
        />
        {pathRuleProblem(now.path) === undefined && <Example of={fillIn(now.path, example)} />}
      </Row>
      <Row name={t(messages.address)} nameId={`${ids}-url`} description={t(messages.addressAbout)}>
        <Box
          nameId={`${ids}-url`}
          value={now.url === "" ? undefined : <code>{now.url}</code>}
          disabled={disabled}
          onClick={() => setAsking("url")}
        />
        {urlRuleProblem(now.url) === undefined && <Example of={fillIn(now.url, example)} />}
      </Row>
      <Row name={t(messages.properties)} description={t(messages.propertiesAbout)}>
        <div className="settings-options">
          {now.properties.map((property) => (
            <Box
              key={property.name}
              value={<code>{property.name}</code>}
              under={sourceText(property)}
              disabled={disabled}
              onClick={() => setAsking({ property: property.name })}
            />
          ))}
          <button
            type="button"
            className="button publishing-add"
            aria-haspopup="dialog"
            disabled={disabled}
            onClick={() => setAsking({ property: undefined })}
          >
            {t(messages.addProperty)}
          </button>
        </div>
      </Row>
      {asking === "repo" && <RepoDialog now={now} onEnd={onEnd} />}
      {asking === "token" && (
        <TokenDialog
          source={publishing.source}
          repo={now.repo}
          branch={now.branch}
          isSet={token.value !== undefined}
          onEnd={onEnd}
        />
      )}
      {(asking === "path" || asking === "url") && (
        <RuleDialog key={asking} rule={asking} now={now[asking]} example={example} onEnd={onEnd} />
      )}
      {typeof asking === "object" && (
        <PropertyDialog
          now={now.properties.find(({ name }) => name === asking.property)}
          all={now.properties}
          example={example}
          onEnd={onEnd}
        />
      )}
    </>
  );
};

/**
 * 發布 on the settings page: where the notes of the vault are published, and
 * how. It goes with the vault, but for the token, which only the server has.
 * Not there where the server has no publishing.
 */
export const PublishingSection = () => {
  const publishing = usePublishing(useVault());
  const source = publishing?.source;
  const heading = useRef<HTMLHeadingElement>(null);
  useGoneTo(heading);
  // Set on another device meanwhile, say.
  useEffect(() => void source?.read(), [source]);
  return (
    publishing !== undefined && (
      <Section
        name={t(messages.heading)}
        headingRef={heading}
        description={t(settingsMessages.goesWithVault)}
      >
        <Fields publishing={publishing} />
      </Section>
    )
  );
};
