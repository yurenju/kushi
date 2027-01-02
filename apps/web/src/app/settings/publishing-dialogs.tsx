import { type ReactNode, useId, useRef, useState } from "react";
import {
  type ArticleProperty,
  autoValue,
  fillIn,
  isBranch,
  isRepo,
  pathRuleProblem,
  propertyLines,
  propertyProblem,
  type PropertySource,
  type PublishingSettings,
  type RuleProblem,
  textValue,
  urlRuleProblem,
  type Variables,
} from "@kushi/core/core/publishing/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { PublishingFailed } from "@kushi/core/sync/publisher.ts";
import type { PublishingSource } from "../../adapters/publishing-source.ts";
import { rich, t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { CloseIcon, OpenOutsideIcon } from "../icons.tsx";
import { sentences } from "../joining.ts";
import { REASONS } from "../publishing/publishing-notices.ts";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { LabelledField } from "../shell/form-parts.tsx";
import { publishingSettingsMessages as messages } from "./publishing-settings.messages.ts";
import { useVaultSettings } from "./vault-settings.ts";
import "../styles/publishing.css";

/** What a dialog here is given: it is open for as long as it is rendered. */
type Ends = { readonly onEnd: () => void };

/** Does what a button says; the dialog stays open when it says no. */
type Save = () => boolean | Promise<boolean>;

/** A dialog that is filled in and saved, or left; Enter in a box saves too. */
const FormDialog = (
  props: Ends & {
    readonly title: string;
    /** The button that saves; undefined for 「存起來」. */
    readonly action?: string;
    readonly canSave: boolean;
    readonly onSave: Save;
    /** Deleting what it is about, where there is something to delete. */
    readonly deleting?: { readonly label: string; readonly run: Save } | undefined;
    readonly children: ReactNode;
  },
) => (
  <DialogOrSheet title={props.title} className="form-dialog" onClose={props.onEnd}>
    {(end) => {
      const endAfter = (done: ReturnType<Save>) =>
        void Promise.resolve(done).then((isDone) => {
          if (isDone) end(props.onEnd);
        });
      const { deleting } = props;
      return (
        <form
          className="form-fields"
          onSubmit={(event) => {
            event.preventDefault();
            if (props.canSave) endAfter(props.onSave());
          }}
        >
          {props.children}
          <div className="dialog-actions">
            {deleting !== undefined && (
              <button
                type="button"
                className="button form-delete"
                onClick={() => endAfter(deleting.run())}
              >
                {deleting.label}
              </button>
            )}
            <button type="button" className="button" onClick={() => end(props.onEnd)}>
              {t(commonMessages.cancel)}
            </button>
            <button type="submit" className="button button-primary" disabled={!props.canSave}>
              {props.action ?? t(messages.save)}
            </button>
          </div>
        </form>
      );
    }}
  </DialogOrSheet>
);

/** 發布到哪裡: the repo and its branch. */
export const RepoDialog = (props: Ends & { readonly now: PublishingSettings }) => {
  const settings = useVaultSettings();
  const [repo, setRepo] = useState(props.now.repo);
  const [branch, setBranch] = useState(props.now.branch || "main");
  return (
    <FormDialog
      title={t(messages.where)}
      canSave={isRepo(repo) && isBranch(branch)}
      onSave={() => {
        void settings.setPublishing(() => ({ repo, branch }));
        return true;
      }}
      onEnd={props.onEnd}
    >
      <LabelledField
        label={t(messages.repo)}
        value={repo}
        about={t(messages.repoAbout)}
        problem={repo === "" || isRepo(repo) ? undefined : t(messages.repoWrong)}
        onChange={(value) => setRepo(value.trim())}
      />
      <LabelledField
        label={t(messages.branch)}
        value={branch}
        problem={branch === "" || isBranch(branch) ? undefined : t(messages.branchWrong)}
        onChange={(value) => setBranch(value.trim())}
      />
    </FormDialog>
  );
};

/** GitHub's page for a new token, with all filled in that its address can say. */
const newTokenAddress = (repo: string): string => {
  const address = new URL("https://github.com/settings/personal-access-tokens/new");
  address.search = new URLSearchParams({
    name: "Kushi",
    target_name: repo.split("/")[0] ?? "",
    contents: "write",
    expires_in: "365",
  }).toString();
  return address.href;
};

/** GitHub 金鑰: how to make one, and the box to paste it in, which nothing is kept of. */
export const TokenDialog = (
  props: Ends & {
    readonly source: PublishingSource;
    readonly repo: string;
    readonly branch: string;
    readonly isSet: boolean;
  },
) => {
  const { source, repo, branch } = props;
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(false);
  /** What was not done, in words. */
  const [problem, setProblem] = useState<string>();
  const giveUp = useRef(new AbortController());
  /** Whether the server did `asked`; else it is said why, and that it did not. */
  const did = async (asked: AsyncResult<void, PublishingFailed>, not: Message) => {
    const done = await asked;
    if (done._tag === "Err") {
      setProblem(sentences(t(REASONS[done.error.why] ?? messages.noAnswer), t(not)));
    }
    return done._tag === "Ok";
  };
  const link = (text: ReactNode) => (
    <a href={newTokenAddress(repo)} target="_blank" rel="noopener noreferrer">
      {text}
      <OpenOutsideIcon />
    </a>
  );
  return (
    <FormDialog
      title={t(messages.tokenTitle, { repo })}
      canSave={token !== "" && !checking}
      {...(checking ? { action: t(messages.checking) } : {})}
      onSave={async () => {
        setChecking(true);
        const isStored = await did(
          source.setToken({ repo, branch, token }, giveUp.current.signal),
          messages.notStored,
        );
        setChecking(false);
        return isStored;
      }}
      deleting={
        props.isSet
          ? {
              label: t(messages.deleteToken),
              run: () => did(source.deleteToken(), messages.notDeleted),
            }
          : undefined
      }
      onEnd={() => {
        // Closed while it is checked, it is not to be stored.
        giveUp.current.abort();
        props.onEnd();
      }}
    >
      <p className="form-text">{rich(messages.tokenHow, { link })}</p>
      <ul className="form-steps">
        <li>{rich(messages.tokenRepo, { repo: <code>{repo}</code> })}</li>
        <li>{t(messages.tokenPermission)}</li>
      </ul>
      <LabelledField
        label={t(messages.tokenBox)}
        value={token}
        secret
        about={t(messages.tokenChecked)}
        problem={checking ? undefined : problem}
        onChange={(value) => {
          setToken(value.trim());
          setProblem(undefined);
        }}
      />
    </FormDialog>
  );
};

/** As a rule has them; not to be filled in by `t`. */
export const BRACED = { title: "{title}", date: "{date}", year: "{year}", name: "{name}" } as const;

const RULE_PROBLEMS: Record<RuleProblem, () => string> = {
  empty: () => t(messages.ruleEmpty),
  nameNotInFolder: () => t(messages.ruleNoName, { name: BRACED.name }),
  unknownVariable: () =>
    t(messages.ruleVariable, { variables: t.list([BRACED.year, BRACED.date, BRACED.name]) }),
  notAPath: () => t(messages.rulePath),
  notAnAddress: () => t(messages.ruleAddress),
};

/** 文章的位置 or 網址: a rule, and what it gives for an article. */
export const RuleDialog = (
  props: Ends & {
    readonly rule: "path" | "url";
    readonly now: string;
    readonly example: Variables;
  },
) => {
  const settings = useVaultSettings();
  const [rule, setRule] = useState(props.now);
  const name = t(props.rule === "path" ? messages.place : messages.address);
  const problem = (props.rule === "path" ? pathRuleProblem : urlRuleProblem)(rule);
  const { date, year, name: articleName } = BRACED;
  return (
    <FormDialog
      title={name}
      canSave={problem === undefined}
      onSave={() => {
        void settings.setPublishing(() => ({ [props.rule]: rule }));
        return true;
      }}
      onEnd={props.onEnd}
    >
      <LabelledField
        label={name}
        value={rule}
        rows={2}
        about={t(messages.variables, { date, year, name: articleName })}
        problem={rule === "" || problem === undefined ? undefined : RULE_PROBLEMS[problem]()}
        onChange={(value) => setRule(value.trim())}
      />
      {problem === undefined && <Example of={fillIn(rule, props.example)} />}
    </FormDialog>
  );
};

/** What a rule gives for an article. */
export const Example = (props: { readonly of: string }) => (
  <p className="publishing-example">
    {rich(messages.example, { example: <code>{props.of}</code> })}
  </p>
);

/** The lines of `property` in a file, with what it starts with where the person is asked. */
const writtenAs = (property: ArticleProperty, example: Variables): string => {
  const value =
    property.from === "auto"
      ? autoValue(property.value, example)
      : textValue(
          (property.from === "typed" ? fillIn(property.value, example) : property.options[0]) ||
            "…",
        );
  return propertyLines(property.name, [value], property.list).join("\n");
};

const SOURCES = [
  { from: "auto", label: messages.auto, about: messages.autoAbout },
  { from: "typed", label: messages.typed, about: messages.typedAbout },
  { from: "choice", label: messages.choice, about: messages.choiceAbout },
] as const satisfies readonly {
  readonly from: PropertySource["from"];
  readonly label: Message;
  readonly about: Message;
}[];

/** A checkbox or a radio button, with what it means under its name. */
const Option = (props: {
  readonly type: "checkbox" | "radio";
  readonly name?: string;
  readonly label: Message;
  readonly about: Message;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) => {
  const id = useId();
  return (
    <label className="form-option">
      <input
        type={props.type}
        name={props.name}
        checked={props.checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-about`}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span>
        <span id={`${id}-label`}>{t(props.label)}</span>
        <span id={`${id}-about`} className="labelled-field-about">
          {t(props.about)}
        </span>
      </span>
    </label>
  );
};

/** The options of a property that is chosen: each to be removed, and a box for one more. */
const Options = (props: {
  readonly options: readonly string[];
  readonly onChange: (options: readonly string[]) => void;
}) => {
  const { options, onChange } = props;
  const [more, setMore] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const add = () => {
    const option = more.trim();
    if (option !== "" && !options.includes(option)) onChange([...options, option]);
    setMore("");
    box.current?.focus();
  };
  return (
    <div className="labelled-field">
      <span>{t(messages.options)}</span>
      {options.length > 0 && (
        <ul className="form-options">
          {options.map((option, index) => (
            <li key={option}>
              <span>{option}</span>
              {index === 0 && <small>{t(messages.first)}</small>}
              <button
                type="button"
                className="top-bar-button"
                aria-label={t(messages.remove, { option })}
                onClick={() => {
                  onChange(options.filter((each) => each !== option));
                  box.current?.focus();
                }}
              >
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="form-add">
        <input
          ref={box}
          className="text-field"
          aria-label={t(messages.newOption)}
          placeholder={t(messages.newOption)}
          autoComplete="off"
          data-1p-ignore
          value={more}
          onChange={(event) => setMore(event.currentTarget.value)}
          onKeyDown={(event) => {
            // An input method's Enter ends a word: only the person's own adds it, and saves nothing yet.
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <button type="button" className="button" disabled={more.trim() === ""} onClick={add}>
          {t(messages.add)}
        </button>
      </div>
    </div>
  );
};

/** 新增屬性… and 更改屬性: `now` is the property to change, among `all`. */
export const PropertyDialog = (
  props: Ends & {
    readonly now: ArticleProperty | undefined;
    readonly all: readonly ArticleProperty[];
    readonly example: Variables;
  },
) => {
  const { now, all, example } = props;
  const settings = useVaultSettings();
  const ids = useId();
  const [name, setName] = useState(now?.name ?? "");
  const [from, setFrom] = useState<PropertySource["from"]>(now?.from ?? "auto");
  const [value, setValue] = useState(now === undefined || now.from === "choice" ? "" : now.value);
  const [optional, setOptional] = useState(now?.from === "typed" && now.optional);
  const [options, setOptions] = useState(now?.from === "choice" ? now.options : []);
  const [list, setList] = useState(now?.list === true);
  const source: PropertySource =
    from === "auto"
      ? { from, value: value.trim() }
      : from === "typed"
        ? { from, value, optional }
        : { from, options };
  const property: ArticleProperty = {
    ...source,
    name: name.trim(),
    list,
    unknown: now?.unknown ?? {},
  };
  const problem = propertyProblem(
    property,
    all.filter((each) => each.name !== now?.name),
  );
  // What is only not filled in yet needs no words.
  const nameProblem =
    problem === "kushis" || problem === "nameTaken" ? t(messages[problem]) : undefined;
  const { title, date, year, name: articleName } = BRACED;
  return (
    <FormDialog
      title={t(now === undefined ? messages.addTitle : messages.changeTitle)}
      canSave={problem === undefined}
      onSave={() => {
        void settings.setPublishing(({ properties }) => {
          // Changed elsewhere meanwhile, the others stay as they are now.
          const at = properties.findIndex((each) => each.name === now?.name);
          const there =
            at === -1 ? properties.findIndex((each) => each.name === property.name) : at;
          return {
            properties: there === -1 ? [...properties, property] : properties.with(there, property),
          };
        });
        return true;
      }}
      deleting={
        now && {
          label: t(messages.deleteProperty),
          run: () => {
            void settings.setPublishing(({ properties }) => ({
              properties: properties.filter((each) => each.name !== now.name),
            }));
            return true;
          },
        }
      }
      onEnd={props.onEnd}
    >
      <LabelledField
        label={t(messages.name)}
        value={name}
        problem={nameProblem}
        onChange={setName}
      />
      <div className="labelled-field" role="radiogroup" aria-labelledby={`${ids}-source`}>
        <span id={`${ids}-source`}>{t(messages.source)}</span>
        {SOURCES.map(({ from: each, label, about }) => (
          <Option
            key={each}
            type="radio"
            name={`${ids}-from`}
            label={label}
            about={about}
            checked={each === from}
            onChange={() => setFrom(each)}
          />
        ))}
      </div>
      {from === "choice" ? (
        <Options options={options} onChange={setOptions} />
      ) : (
        <LabelledField
          label={t(from === "auto" ? messages.value : messages.start)}
          value={value}
          about={t(messages.valueAbout, { title, date, year, name: articleName })}
          onChange={setValue}
        />
      )}
      {from === "typed" && (
        <Option
          type="checkbox"
          label={messages.optional}
          about={messages.optionalAbout}
          checked={optional}
          onChange={setOptional}
        />
      )}
      <Option
        type="checkbox"
        label={messages.list}
        about={messages.listAbout}
        checked={list}
        onChange={setList}
      />
      {property.name !== "" && (
        <div className="labelled-field">
          <span>{t(messages.inFile)}</span>
          <pre className="form-file">{writtenAs(property, example)}</pre>
        </div>
      )}
    </FormDialog>
  );
};
