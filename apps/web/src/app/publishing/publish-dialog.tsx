import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isArticleName, PUBLISHED } from "@kushi/core/core/publishing/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { type Obstacle, publicationOf, publishedAt } from "@kushi/core/editor/core/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { PublishBody } from "@kushi/core/sync/publishing-http.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow } from "../joining.ts";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { DialogWarning } from "../shell/dialog.tsx";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { LabelledField, SegmentedChoice } from "../shell/form-parts.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { useSaving } from "../vault/saving-context.ts";
import { ArticlePreview } from "./article-preview.tsx";
import { publishingMessages } from "./publishing.messages.ts";
import "../styles/publishing.css";
import "../styles/settings.css";

/** What was filled in on the publish screen: the English name, and the properties typed or chosen. */
export type Draft = { readonly name: string; readonly answers: ReadonlyMap<string, string> };

const NO_DRAFT: Draft = { name: "", answers: new Map() };

/** Stands for the English name while there is none: nothing a rule or a day has. */
const MISSING = "\u{e000}";

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : url);

/** What keeps the note from being sent, in words; undefined for what is said at a box of its own. */
const obstacleText = (obstacle: Obstacle): string | undefined =>
  match(obstacle, {
    NotSetUp: () => t(publishingMessages.notSetUp),
    AlreadyPublished: () => undefined,
    BadName: () => undefined,
    Empty: () => undefined,
    Images: ({ images }) =>
      t(publishingMessages.images, { count: images.length, names: namesInRow(images) }),
    TitleImages: ({ images }) =>
      t(publishingMessages.titleImages, { count: images.length, names: namesInRow(images) }),
    Unconverted: ({ files }) =>
      t(publishingMessages.unconverted, {
        count: files.length,
        names: namesInRow(files),
        image: "![[…]]",
        link: "[[…]]",
      }),
    OwnPublished: () => t(publishingMessages.ownPublished, { property: PUBLISHED }),
    Unreadable: ({ property }) =>
      property === undefined
        ? t(publishingMessages.unreadableProperties)
        : t(publishingMessages.unreadableProperty, { property }),
  });

/** One thing said of the article: its address, say. */
const Fact = (props: { readonly name: string; readonly children: ReactNode }) => (
  <div className="publish-fact">
    <dt>{props.name}</dt>
    <dd>{props.children}</dd>
  </div>
);

/**
 * The publish screen (發布畫面) for the note open at `path`: what is asked, and
 * all that will be public, as it is with every key typed. It is
 * open for as long as it is rendered. Only its button publishes, never Enter.
 */
export const PublishDialog = (props: {
  readonly path: NotePath;
  readonly day: Day;
  readonly draft: Draft | undefined;
  readonly onPublish: (body: PublishBody, draft: Draft) => void;
  /** The note is not there any more. */
  readonly onGone: () => void;
  readonly onEnd: () => void;
}) => {
  const { path, onEnd } = props;
  const phone = usePhoneLayout();
  const { openNotes } = useSaving();
  const { publishing: settings } = useSettingsShown();
  const text = useSyncExternalStore(openNotes.subscribe, () => {
    const note = openNotes.get(path);
    return note?.isGone() === true ? undefined : note?.text();
  });
  const [openedWith] = useState(text);
  // Midnight does not change what the person looks at.
  const [day] = useState(props.day);
  const [draft, setDraft] = useState(props.draft ?? NO_DRAFT);
  const ids = useId();
  const nameBox = useRef<HTMLInputElement>(null);

  // Deleted, moved or published elsewhere: there is nothing to publish here any more.
  const isOver = text === undefined || publishedAt(text) !== undefined;
  const over = useEffectEvent(() => {
    if (text === undefined) props.onGone();
    onEnd();
  });
  useEffect(() => {
    if (isOver) over();
  }, [isOver]);
  if (isOver) return null;

  const { name, answers } = draft;
  const it = publicationOf({ path, text, settings, day, name, answers });
  const isNamed = isArticleName(name);
  // While there is no name yet, what stands for it is seen to be no part of the address.
  const withName = (made: string) =>
    name === "" ? made.replaceAll(MISSING, `<${t(publishingMessages.nameMissing)}>`) : made;
  const shown =
    name === "" ? publicationOf({ path, text, settings, day, name: MISSING, answers }) : it;
  const answer = (property: string) => (value: string) =>
    setDraft({ name, answers: new Map(answers).set(property, value) });
  const isEmpty = (property: string) =>
    it.obstacles.some((each) => each._tag === "Empty" && each.property === property);
  const publish = (end: (then: () => void) => void) => (
    <button
      type="button"
      className="button button-primary"
      disabled={it.obstacles.length > 0}
      onClick={() =>
        end(() => {
          onEnd();
          props.onPublish(
            { day, name, answers: Object.fromEntries(answers), hash: it.hash },
            draft,
          );
        })
      }
    >
      {t(publishingMessages.publish)}
    </button>
  );

  return (
    <DialogOrSheet
      title={t(publishingMessages.title, { site: hostOf(shown.url) })}
      className="publish-dialog"
      focusOn={() => nameBox.current}
      onClose={onEnd}
    >
      {(end) => (
        <div className="publish-screen">
          <div className="publish-form">
            {text !== openedWith && <DialogWarning>{t(publishingMessages.changed)}</DialogWarning>}
            <LabelledField
              inputRef={nameBox}
              label={t(publishingMessages.name)}
              value={name}
              about={t(publishingMessages.nameAbout)}
              problem={name === "" || isNamed ? undefined : t(publishingMessages.nameWrong)}
              onChange={(value) => setDraft({ name: value, answers })}
            />
            <dl className="publish-facts">
              <Fact name={t(publishingMessages.address)}>
                <code>{withName(shown.url)}</code>
              </Fact>
              <Fact name={t(publishingMessages.place, { repo: settings.repo })}>
                <code>{withName(shown.to)}</code>
              </Fact>
            </dl>
            {it.asked.map(({ name: property, value, options, optional }, index) =>
              options === undefined ? (
                <LabelledField
                  key={property}
                  label={optional ? t(publishingMessages.mayBeEmpty, { property }) : property}
                  value={value}
                  rows={2}
                  problem={isEmpty(property) ? t(publishingMessages.empty) : undefined}
                  onChange={answer(property)}
                />
              ) : (
                <div key={property} className="labelled-field">
                  <span id={`${ids}-${index}`}>{property}</span>
                  <SegmentedChoice
                    labelledBy={`${ids}-${index}`}
                    options={options.map((choice) => ({ choice, label: choice }))}
                    chosen={value}
                    onChoose={answer(property)}
                  />
                </div>
              ),
            )}
            {it.obstacles.map((obstacle) => {
              const said = obstacleText(obstacle);
              return (
                said !== undefined && (
                  <p key={said} className="publish-obstacle" role="alert">
                    {said}
                  </p>
                )
              );
            })}
            {it.links.length > 0 && (
              <DialogWarning>
                {t(publishingMessages.links, {
                  count: it.links.length,
                  names: namesInRow(it.links),
                })}
              </DialogWarning>
            )}
            {it.embeds.length > 0 && (
              <DialogWarning>
                {t(publishingMessages.embeds, {
                  count: it.embeds.length,
                  names: namesInRow(it.embeds),
                })}
              </DialogWarning>
            )}
            {it.notSent.length > 0 && (
              <p className="publish-aside">
                {t(publishingMessages.notSent, {
                  count: it.notSent.length,
                  names: namesInRow(it.notSent),
                })}
              </p>
            )}
          </div>
          <section
            className="publish-preview"
            aria-label={t(publishingMessages.preview)}
            // Long, it scrolls: with the keyboard too.
            tabIndex={0}
          >
            <h2>{t(publishingMessages.preview)}</h2>
            <ArticlePreview
              path={path}
              of={{
                ...it,
                properties: shown.properties.map((each) => ({
                  ...each,
                  values: each.values.map(withName),
                })),
              }}
            />
          </section>
          <div className="publish-foot">
            <p>{t(phone ? publishingMessages.publicBelow : publishingMessages.public)}</p>
            {!phone && (
              <button type="button" className="button" onClick={() => end(onEnd)}>
                {t(commonMessages.cancel)}
              </button>
            )}
            {publish(end)}
          </div>
        </div>
      )}
    </DialogOrSheet>
  );
};
