/**
 * How wide the sidebar is (AppShell in docs/design-system.md): dragged at its
 * edge, kept in localStorage for this device, for every vault alike.
 */
import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  use,
  useState,
  useSyncExternalStore,
} from "react";
import { panic } from "@kushi/core/lib/result/index.ts";
import { readSetting, writeSetting } from "../storage/local-settings.ts";
import { sidebarMessages } from "./sidebar.messages.ts";
import { WidthEdge } from "./width-edge.tsx";
import { t } from "../../lib/i18n/index.ts";

const WIDTH_STORAGE_KEY = "kushi-sidebar-width";

/** All in px. */
const DEFAULT_WIDTH = 240;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

/** The stored width; the default when none is stored, it is not one, or storage is unavailable. */
const storedWidth = (): number => {
  const width = Number(readSetting(WIDTH_STORAGE_KEY));
  return width >= MIN_WIDTH && width <= MAX_WIDTH ? width : DEFAULT_WIDTH;
};

const subscribeToWindow = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

/** The widest the sidebar can be in the window now: at most half of it. */
const widestNow = (): number =>
  Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(window.innerWidth / 2)));

type SidebarWidth = {
  /** As shown: what is kept, or less while the window is too narrow for it. */
  readonly width: number;
  readonly max: number;
  /** Makes it `to` px wide, or as near as it can be, and keeps that. */
  readonly resize: (to: number) => void;
};

const SidebarWidthContext = createContext<SidebarWidth | undefined>(undefined);

/**
 * The element `.app-shell`, which has the sidebar's width in
 * `--sidebar-width`. The width is its state and not the vault shell's, so a
 * drag renders only it and the edge again, not the note list at every move.
 */
export const SidebarWidthShell = (props: ComponentProps<"div">) => {
  const [kept, setKept] = useState(storedWidth);
  const max = useSyncExternalStore(subscribeToWindow, widestNow);
  const width = Math.min(kept, max);
  const resize = (to: number) => {
    const next = Math.round(Math.min(max, Math.max(MIN_WIDTH, to)));
    setKept((was) => {
      // As wide as the window lets it be: more than that may be kept, and stays so.
      if (next === max && was > max) return was;
      writeSetting(WIDTH_STORAGE_KEY, String(next));
      return next;
    });
  };
  const style: CSSProperties & { readonly "--sidebar-width": string } = {
    "--sidebar-width": `${width}px`,
  };
  return (
    <SidebarWidthContext value={{ width, max, resize }}>
      <div {...props} style={style} />
    </SidebarWidthContext>
  );
};

/** The sidebar's edge: dragged, or moved with the keyboard, it changes the width. */
export const SidebarEdge = () => {
  const { width, max, resize } =
    use(SidebarWidthContext) ?? panic("SidebarEdge is outside SidebarWidthShell");
  return (
    <WidthEdge
      className="sidebar-edge"
      label={t(sidebarMessages.width)}
      width={width}
      min={MIN_WIDTH}
      max={max}
      onResize={resize}
      onReset={() => resize(DEFAULT_WIDTH)}
    />
  );
};
