import { type ReactNode, type Ref, useId } from "react";

/**
 * A box to type one line in, with its name above it and under it what it is
 * for, or what is wrong with what is in it (TextField in docs/design-system.md).
 */
export const LabelledField = (props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly about?: ReactNode;
  /** What is wrong; nothing is said of a box that waits to be filled in. */
  readonly problem?: string | undefined;
  readonly inputRef?: Ref<HTMLInputElement>;
  /** More rows than one, for a longer line. */
  readonly rows?: number;
  /** What is typed is not shown, nor kept by the browser. */
  readonly secret?: boolean;
  readonly placeholder?: string;
}) => {
  const ids = useId();
  const under = props.problem ?? props.about;
  const box = {
    id: `${ids}-box`,
    className: "text-field",
    value: props.value,
    spellCheck: false,
    autoComplete: "off",
    placeholder: props.placeholder,
    "aria-invalid": props.problem !== undefined,
    "aria-describedby": under === undefined ? undefined : `${ids}-under`,
  };
  return (
    <div className="labelled-field">
      <label htmlFor={`${ids}-box`}>{props.label}</label>
      {props.rows === undefined ? (
        <input
          {...box}
          ref={props.inputRef}
          type={props.secret === true ? "password" : "text"}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        />
      ) : (
        <textarea
          {...box}
          rows={props.rows}
          // One line, however it is drawn.
          onChange={(event) => props.onChange(event.currentTarget.value.replaceAll("\n", " "))}
        />
      )}
      {under !== undefined && (
        <p
          id={`${ids}-under`}
          className={
            props.problem === undefined ? "labelled-field-about" : "labelled-field-problem"
          }
        >
          {under}
        </p>
      )}
    </div>
  );
};

/** What of a few is chosen, joined on one ground: radio buttons underneath, so the arrows choose. */
export const SegmentedChoice = (props: {
  readonly label: string;
  readonly options: readonly string[];
  readonly chosen: string;
  readonly onChoose: (option: string) => void;
}) => {
  const name = useId();
  return (
    <div className="labelled-field">
      <span id={`${name}-label`}>{props.label}</span>
      <div className="settings-choices" role="radiogroup" aria-labelledby={`${name}-label`}>
        {props.options.map((option) => (
          <label key={option} className="settings-choice">
            <input
              type="radio"
              name={name}
              checked={option === props.chosen}
              onChange={() => props.onChoose(option)}
            />
            {option}
          </label>
        ))}
      </div>
    </div>
  );
};
