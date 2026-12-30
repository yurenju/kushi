import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isArticleName, PUBLISHED, PUBLISHED_TO } from "@kushi/core/core/publishing/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import {
  type Obstacle,
  type Publication,
  publicationOf,
  type PublishedArticle,
  publishedAt,
} from "@kushi/core/editor/core/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { PublishBody } from "@kushi/core/sync/publishing-http.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow } from "../joining.ts";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { CheckIcon } from "../menu-icons.tsx";
import { sizeLabel } from "../size-text.ts";
import { useMainNoteTitles } from "../tasks/main-note-titles.ts";
import { DialogWarning } from "../shell/dialog.tsx";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { LabelledField, SegmentedChoice } from "../shell/form-parts.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { useSaving } from "../vault/saving-context.ts";
import { type ArticleImages, useArticleImages } from "./article-images.ts";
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
    MissingImages: ({ images }) =>
      t(publishingMessages.missingImages, { count: images.length, names: namesInRow(images) }),
    UnreadImages: () => undefined,
    LargeImages: ({ images, limit }) =>
      t(publishingMessages.largeImages, {
        count: images.length,
        names: namesInRow(images),
        limit: sizeLabel(limit),
      }),
    ImagesTogether: ({ size, limit }) =>
      t(publishingMessages.imagesTogether, { size: sizeLabel(size), limit: sizeLabel(limit) }),
    TooManyImages: ({ count, limit }) => t(publishingMessages.tooManyImages, { count, limit }),
    TitleImages: ({ images }) =>
      t(publishingMessages.titleImages, { count: images.length, names: namesInRow(images) }),
    Unconverted: ({ files }) =>
      t(publishingMessages.unconverted, {
        count: files.length,
        names: namesInRow(files),
        image: "![[…]]",
        link: "[[…]]",
      }),
    BadPlace: ({ place }) => t(publishingMessages.badPlace, { property: PUBLISHED_TO, place }),
    UnknownValue: ({ property }) => t(publishingMessages.unknownValue, { property }),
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

/** What there is to say of the images that go along: how many, once they are read. */
const ImagesFact = (props: {
  readonly of: Publication;
  readonly images: Pick<ArticleImages, "hasFailed">;
}) => {
  const { images, obstacles } = props.of;
  const failed = images.filter(({ path }) => props.images.hasFailed(path));
  if (failed.length > 0) {
    const names = namesInRow(failed.map(({ path }) => nameOf(path)));
    return (
      <p className="publish-obstacle" role="alert">
        {t(publishingMessages.failedImages, { count: failed.length, names })}
      </p>
    );
  }
  // Too many, none is read, and how many there are is said already.
  if (obstacles.some(({ _tag }) => _tag === "TooManyImages")) return null;
  const isReading = obstacles.some(({ _tag }) => _tag === "UnreadImages");
  if (images.length === 0 && !isReading) return null;
  return (
    <p className="publish-images" role="status">
      {!isReading && <CheckIcon />}
      {isReading
        ? t(publishingMessages.readingImages)
        : t(publishingMessages.withImages, { count: images.length })}
    </p>
  );
};

/**
 * The publish screen (發布畫面) for the note open at `path`: what is asked, and
 * all that will be public, as it is with every key typed; or for the `article`
 * it is already, to be updated (更新). It is open for as long as it is rendered.
 * Only its button publishes, never Enter.
 */
export const PublishDialog = (props: {
  readonly path: NotePath;
  readonly day: Day;
  readonly draft: Draft | undefined;
  /** The article to update, as the server knows it; undefined to publish the note for the first time. */
  readonly article: PublishedArticle | undefined;
  readonly onPublish: (body: PublishBody, draft: Draft, images: readonly NotePath[]) => void;
  /** The note is not there any more. */
  readonly onGone: () => void;
  readonly onEnd: () => void;
}) => {
  const { path, article, onEnd } = props;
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
  const { files: listed, subscribe } = useMainNoteTitles();
  const files = useSyncExternalStore(subscribe, listed);
  const images = useArticleImages();
  const nameBox = useRef<HTMLInputElement>(null);

  const at = text === undefined ? undefined : publishedAt(text);
  const [openedAt] = useState(at?.to);
  // Deleted, moved or published elsewhere, or not published any more: it is not what was opened.
  const isOver = text === undefined || at?.to !== openedAt;
  const over = useEffectEvent(() => {
    // One that was left, as by going back, is still there.
    if (openNotes.get(path)?.isGone() === true) props.onGone();
    onEnd();
  });
  useEffect(() => {
    if (isOver) over();
  }, [isOver]);
  if (isOver) return null;

  const { name, answers } = draft;
  const publicationFor = (called: string) =>
    publicationOf({
      ...{ path, text, settings, article, day, name: called, answers, files },
      content: images.content,
    });
  const it = publicationFor(name);
  const isNamed = isArticleName(name);
  // While there is no name yet, what stands for it is seen to be no part of the address.
  const withName = (made: string) =>
    name === "" ? made.replaceAll(MISSING, `<${t(publishingMessages.nameMissing)}>`) : made;
  const shown = name === "" && article === undefined ? publicationFor(MISSING) : it;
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
            {
              ...{ day, name, answers: Object.fromEntries(answers), hash: it.hash },
              ...(article === undefined ? {} : { update: {} }),
            },
            draft,
            it.images.map((image) => image.path),
          );
        })
      }
    >
      {t(publishingMessages[article === undefined ? "publish" : "update"])}
    </button>
  );

  return (
    <DialogOrSheet
      title={
        article === undefined
          ? t(publishingMessages.title, { site: hostOf(shown.url) })
          : t(publishingMessages.updateTitle)
      }
      className="publish-dialog"
      focusOn={() => nameBox.current}
      onClose={onEnd}
    >
      {(end) => (
        <div className="publish-screen">
          <div className="publish-form">
            {text !== openedWith && <DialogWarning>{t(publishingMessages.changed)}</DialogWarning>}
            {article === undefined && (
              <LabelledField
                inputRef={nameBox}
                label={t(publishingMessages.name)}
                value={name}
                about={t(publishingMessages.nameAbout)}
                problem={name === "" || isNamed ? undefined : t(publishingMessages.nameWrong)}
                onChange={(value) => setDraft({ name: value, answers })}
              />
            )}
            <dl className="publish-facts">
              {(article === undefined || at?.url !== undefined) && (
                <Fact name={t(publishingMessages.address)}>
                  <code>{withName(shown.url)}</code>
                </Fact>
              )}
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
            {it.otherTitle !== undefined && (
              <DialogWarning>{t(publishingMessages.otherTitle, it.otherTitle)}</DialogWarning>
            )}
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
            <ImagesFact of={it} images={images} />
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
              images={images}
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
            <p>
              {t(
                publishingMessages[
                  article !== undefined ? "updateAbout" : phone ? "publicBelow" : "public"
                ],
              )}
            </p>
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
