import { type MouseEvent, useId, useRef, useState } from "react";
import {
  isMaxEdge,
  LEAST_MAX_EDGE,
  type MaxEdge,
  MOST_WEBP_EDGE,
} from "@kushi/core/core/images/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

const SIZES: readonly { readonly maxEdge: number; readonly about: Message }[] = [
  { maxEdge: 1600, about: settingsMessages.edgeForWeb },
  { maxEdge: 2560, about: settingsMessages.edgeSuggested },
  { maxEdge: 3840, about: settingsMessages.edgeFor4K },
];

/** What a size of one's own begins with. */
const OWN_AT_FIRST = "2048";

/** What is typed as the size of one's own, and whether it is none as it was left. */
type Own = { readonly text: string; readonly isWrong: boolean };

/** One of the sizes, with what it is for. */
const Size = (props: {
  readonly group: string;
  readonly name: string;
  readonly about: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChoose: () => void;
}) => {
  const id = useId();
  return (
    <label className="settings-option">
      <input
        type="radio"
        name={props.group}
        checked={props.checked}
        disabled={props.disabled}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-about`}
        onChange={props.onChoose}
      />
      <span>
        <span id={`${id}-name`}>{props.name}</span>
        <span id={`${id}-about`} className="settings-option-example">
          {props.about}
        </span>
      </span>
    </label>
  );
};

/**
 * 圖片 on the settings page: how large an image converted to WebP (轉成
 * WebP) is at most. It goes with the vault. A choice applies at once, a size
 * typed as it is left or Enter is pressed.
 */
export const ImagesSection = () => {
  const settings = useVaultSettings();
  const { maxEdge, off } = useSettingsShown();
  /** The person is at a size of their own; it may also be one of those above. */
  const [own, setOwn] = useState<Own>();
  const box = useRef<HTMLInputElement>(null);
  const ids = useId();
  const disabled = off !== undefined;
  const isListed = maxEdge === "original" || SIZES.some((size) => size.maxEdge === maxEdge);
  const isOwn = own !== undefined || !isListed;
  const text = own?.text ?? (isListed ? OWN_AT_FIRST : String(maxEdge));

  const choose = (chosen: MaxEdge) => {
    setOwn(undefined);
    void settings.setMaxEdge(chosen);
  };
  const applyOwn = async (typed: string) => {
    const edge = /^\s*\d+\s*$/.test(typed) ? Number(typed) : undefined;
    const isRight = edge !== undefined && isMaxEdge(edge);
    setOwn({ text: typed, isWrong: !isRight });
    if (!isRight) return;
    await settings.setMaxEdge(edge);
    // Not written: what is shown is what the file has.
    if (settings.getSnapshot().maxEdge !== edge) setOwn(undefined);
  };

  /** On to the box, to type; not for the arrow keys, which go through the choices and make clicks too. */
  const toBox = (event: MouseEvent) => {
    if (event.detail === 0) return;
    box.current?.focus();
    box.current?.select();
  };

  return (
    <Section name={t(settingsMessages.images)} description={t(settingsMessages.goesWithVault)}>
      <Row
        name={t(settingsMessages.maxEdge)}
        nameId={`${ids}-name`}
        description={t(settingsMessages.maxEdgeAbout)}
      >
        <div className="settings-options" role="radiogroup" aria-labelledby={`${ids}-name`}>
          {SIZES.map((size) => (
            <Size
              key={size.maxEdge}
              group={ids}
              name={t(settingsMessages.edgePixels, { pixels: String(size.maxEdge) })}
              about={t(size.about)}
              checked={!isOwn && maxEdge === size.maxEdge}
              disabled={disabled}
              onChoose={() => choose(size.maxEdge)}
            />
          ))}
          <div className="settings-option">
            <input
              id={`${ids}-own`}
              type="radio"
              name={ids}
              checked={isOwn}
              disabled={disabled}
              onChange={() => {
                void applyOwn(text);
              }}
              onClick={toBox}
            />
            <span>
              <span className="settings-own">
                <label htmlFor={`${ids}-own`} onClick={toBox}>
                  {t(settingsMessages.edgeOwn)}
                </label>
                <input
                  ref={box}
                  className="text-field"
                  inputMode="numeric"
                  autoComplete="off"
                  data-1p-ignore
                  value={text}
                  disabled={disabled}
                  aria-label={t(settingsMessages.edgeOwnBox)}
                  aria-invalid={own?.isWrong === true}
                  aria-describedby={own?.isWrong === true ? `${ids}-wrong` : undefined}
                  onChange={({ currentTarget }) =>
                    setOwn({ text: currentTarget.value, isWrong: false })
                  }
                  onBlur={() => {
                    // Only passed through, it changes nothing.
                    if (own !== undefined) void applyOwn(text);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      void applyOwn(text);
                    }
                  }}
                />
                {t(settingsMessages.edgeUnit)}
              </span>
            </span>
          </div>
          <Size
            group={ids}
            name={t(settingsMessages.edgeOriginal)}
            about={t(settingsMessages.edgeOriginalAbout)}
            checked={!isOwn && maxEdge === "original"}
            disabled={disabled}
            onChoose={() => choose("original")}
          />
          {/* After them all: coming up as the box is left, it must not move what is being clicked. */}
          {own?.isWrong === true && (
            <span id={`${ids}-wrong`} role="alert" className="settings-own-wrong">
              {t(settingsMessages.edgeWrong, {
                least: String(LEAST_MAX_EDGE),
                most: String(MOST_WEBP_EDGE),
              })}
            </span>
          )}
        </div>
      </Row>
    </Section>
  );
};
