import { type ReactNode, type Ref, useId } from "react";

/** Settings that go together: its name, whom they concern, and a row for each. */
export const Section = (props: {
  readonly name: string;
  readonly description?: string;
  /** The heading, for what goes to the section. */
  readonly headingRef?: Ref<HTMLHeadingElement>;
  readonly children: ReactNode;
}) => {
  const name = useId();
  return (
    <section className="settings-section" aria-labelledby={name}>
      <header>
        <h2
          id={name}
          ref={props.headingRef}
          {...(props.headingRef === undefined ? {} : { tabIndex: -1 })}
        >
          {props.name}
        </h2>
        {props.description !== undefined && <p>{props.description}</p>}
      </header>
      {props.children}
    </section>
  );
};

/** One setting: its name and what it does, and beside them, or under them, what changes it. */
export const Row = (props: {
  readonly name: string;
  /** The name's id, for what changes it to be called by. */
  readonly nameId?: string;
  readonly description?: string;
  readonly children: ReactNode;
}) => (
  <div className="settings-row">
    <div>
      <h3 id={props.nameId}>{props.name}</h3>
      {props.description !== undefined && <p>{props.description}</p>}
    </div>
    <div>{props.children}</div>
  </div>
);
