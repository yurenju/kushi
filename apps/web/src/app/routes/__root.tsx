import { createRootRouteWithContext, useNavigate, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/scrollbars.css";
import "../styles/vault.css";
import "../styles/notice.css";
import "../styles/shell.css";
import "../styles/panes.css";
import "../styles/bottom-sheet.css";
import "../styles/phone.css";
import "../styles/enlarged-image.css";
import "../styles/repeated-words.css";
import "../styles/keyboard.css";
import "../styles/touch.css";
import "../styles/motion.css";
import {
  type LastingTrouble,
  type OfflineAccess,
  placeOf,
  remoteOf,
} from "../../adapters/remote-vault.ts";
import type {
  GoneVault,
  VaultDeletedElsewhere,
  VaultList,
  VaultStart,
} from "../../adapters/vault-source.ts";
import { type AutosaveGroup, createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { inUse, shownIn } from "@kushi/core/core/panes/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import type { Capabilities } from "@kushi/core/sync/capabilities.ts";
import { planMoveElsewhere } from "@kushi/core/sync/index.ts";
import type { AppRouterContext } from "../router.tsx";
import { NoteOrDay } from "../panes/pages.ts";
import { panesAtStart } from "../panes/panes-store.ts";
import { PanesProvider } from "../panes/panes.tsx";
import { createWindowLayouts, type WindowLayouts } from "../panes/window-layouts.ts";
import { useBackCloses } from "../shell/back-closes.ts";
import { useFloatingMotion } from "../shell/floating-motion.ts";
import { inPhoneLayout, usePhoneLayout } from "../shell/phone-layout.ts";
import { forgetInWindow, vaultOpened } from "../storage/local-settings.ts";
import { useScrollingMarks } from "../shell/scrolling.ts";
import { useTouchSizes } from "../shell/touch-screen.ts";
import { useVisibleArea } from "../shell/visible-area.ts";
import { VaultShell } from "../shell/vault-shell.tsx";
import type { Startup } from "../startup.ts";
import {
  createVaultSettings,
  type VaultSettings,
  VaultSettingsContext,
} from "../settings/vault-settings.ts";
import { CommandsNeedVault } from "../shell/commands-need-vault.tsx";
import {
  createMatchedRecords,
  type MatchedRecords,
  MatchedRecordsContext,
} from "../tasks/matched-records.ts";
import { createNoteTitles, type NoteTitles, NoteTitlesContext } from "../vault/note-titles.ts";
import { createTaskStore, type TaskStore, TaskStoreContext } from "../tasks/task-store.ts";
import { followOtherTabs } from "../theme/theme.ts";
import { ThemeToggle } from "../theme/theme-toggle.tsx";
import { runningBuild } from "../update/running-build.ts";
import { UpdateBar } from "../update/update-bar.tsx";
import { UpdaterContext } from "../update/update-context.ts";
import { VersionPanel } from "../update/version-panel.tsx";
import {
  closing,
  createNotices,
  type Notices,
  NoticesContext,
  showClosableWarning,
} from "../notice/notices.ts";
import {
  type ComingBack,
  ComingBackContext,
  createComingBack,
  useReadOnComingBack,
} from "../vault/coming-back.ts";
import { CapabilitiesContext } from "../vault/vault-context.ts";
import {
  createNotePreviews,
  type NotePreviews,
  NotePreviewsContext,
} from "../vault/note-previews.ts";
import { createLeftNotes, type LeftNotes } from "../vault/left-notes.ts";
import { isListed } from "../vault/expanded-folders.ts";
import { createMoves, type Moves, MovesContext } from "../vault/moves.ts";
import { createOpenNotes, type OpenNotes } from "../vault/open-notes.ts";
import {
  createRecentNotes,
  RecentNotesContext,
  type RecentNotesStore,
} from "../vault/recent-notes.ts";
import { SavingContext } from "../vault/saving-context.ts";
import { deletedVaultsMessages } from "../vault/deleted-vaults.messages.ts";
import { listChanges } from "../vault/list-changes.ts";
import { VaultDeletedScreen } from "../vault/vault-deleted-screen.tsx";
import { VaultListScreen } from "../vault/vault-list.tsx";
import {
  createVaultListing,
  type VaultListing,
  VaultListingContext,
} from "../vault/vault-listing.ts";
import { hostOf, troubleText } from "../vault/server-sign-in.tsx";
import { sentences } from "../joining.ts";
import { syncStatusMessages } from "../shell/sync-status.messages.ts";
import { vaultListMessages } from "../vault/vault-list.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** An open vault, with the autosaves of its open notes and the notices about them. */
type OpenVault = {
  readonly _tag: "Ready";
  readonly vault: Vault;
  readonly capabilities: Capabilities;
  readonly autosaves: AutosaveGroup;
  readonly notices: Notices;
  readonly listing: VaultListing;
  readonly previews: NotePreviews;
  readonly comingBack: ComingBack;
  readonly openNotes: OpenNotes;
  readonly leftNotes: LeftNotes;
  readonly recentNotes: RecentNotesStore;
  readonly layouts: WindowLayouts;
  readonly moves: Moves;
  readonly tasks: TaskStore;
  readonly noteTitles: NoteTitles;
  readonly matchedRecords: MatchedRecords;
  readonly settings: VaultSettings;
  /** 離線存取 chosen in the vault list, applied once the vault is open. */
  readonly applying?: OfflineAccess;
};

/** The vault list, and what went wrong opening a vault from it, if anything. */
type ListShown = {
  readonly _tag: "List";
  readonly list: VaultList;
  readonly problem?: string | undefined;
  /** The vault open before, from 切換筆記庫…; undefined when the app started here. */
  readonly before?: OpenVault | undefined;
};

/** A vault that was deleted from its server, and can be restored; `open` where it was open here until then. */
type VaultDeleted = {
  readonly _tag: "Deleted";
  readonly deleted: VaultDeletedElsewhere;
  readonly open?: OpenVault;
};

/** A vault open as this device has it, which the server turned out not to have. */
type VaultGone = { readonly open: OpenVault; readonly gone: GoneVault };

/** `Starting`: until the source has answered. */
type VaultState = ListShown | OpenVault | VaultDeleted | { readonly _tag: "Starting" };

/** What an open vault takes from the router's context. */
type VaultContext = Pick<AppRouterContext, "clock" | "thumbnailCache" | "diagnostics">;

const openVault = (
  vault: Vault,
  { clock, thumbnailCache, diagnostics }: VaultContext,
  capabilities: Capabilities = {},
  applying?: OfflineAccess,
): OpenVault => {
  diagnostics.openVault(placeOf(vault));
  vaultOpened(vault.name);
  const listing = createVaultListing(vault);
  const moves = createMoves();
  listing.subscribe(() => {
    const tree = listing.tree();
    if (tree !== undefined && !listing.provisional()) moves.listed((path) => isListed(tree, path));
  });
  const autosaves = createAutosaveGroup();
  const notices = createNotices(clock);
  const tasks = createTaskStore({ vault, clock, autosaves, notices });
  const openNotes = createOpenNotes();
  const settings = createVaultSettings({ vault, clock, notices });
  const noteTitles = createNoteTitles({ store: tasks, listing, openNotes, settings });
  return {
    _tag: "Ready",
    ...(applying === undefined ? {} : { applying }),
    vault,
    capabilities,
    autosaves,
    notices,
    listing,
    previews: createNotePreviews(vault, listing, capabilities, {
      clock,
      thumbnailCache,
      noteRead: noteTitles.noteRead,
    }),
    comingBack: createComingBack(),
    openNotes,
    leftNotes: createLeftNotes(vault.name),
    recentNotes: createRecentNotes(vault.name),
    layouts: createWindowLayouts(vault.name, () => localDay(clock.now())),
    moves,
    tasks,
    noteTitles,
    matchedRecords: createMatchedRecords({ vaultName: vault.name, store: tasks, listing }),
    settings,
  };
};

/**
 * Whether `vault`, open before the vault list, has gone from it: a vault on
 * the server deleted, or a folder taken off `last`, which `list` is in place
 * of. A folder goes by its name, as the vault has nothing else to go by.
 */
const isGoneFrom = (vault: Vault, list: VaultList, last: VaultList | undefined): boolean => {
  const remote = remoteOf(vault);
  if (remote !== undefined) return remote.deleted?.() !== undefined;
  const isIn = (each: VaultList | undefined) =>
    each?.folders.some(({ name }) => name === vault.name) ?? false;
  return isIn(last) && !isIn(list);
};

/** Where the source starts: the vault opened last time, or the list. */
const shown = (start: VaultStart, context: VaultContext): VaultState =>
  start._tag === "Ready" ? openVault(start.vault, context, start.capabilities) : start;

/**
 * Writes the open vault's notes at once when the page is hidden, and has
 * the browser confirm leaving while a change is not written.
 */
const useSaveOnLeaving = (autosaves: AutosaveGroup | undefined) => {
  useEffect(() => {
    if (autosaves === undefined) return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void autosaves.flush();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (autosaves.pending()) event.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [autosaves]);
};

/**
 * Brings the file tree and the open notes up to date with the vault when
 * the window gets focus back or the tab shows again.
 */
const useCheckOnComingBack = (comingBack: ComingBack | undefined) => {
  useEffect(() => {
    if (comingBack === undefined) return undefined;
    const check = () => void comingBack.run();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [comingBack]);
};

/**
 * Lists the open vault as it opens, and again whenever the person comes
 * back to Kushi, before the open notes are checked. Its files count as
 * listed, for how long starting took, once there are any to show.
 */
const useListing = (
  listing: VaultListing | undefined,
  comingBack: ComingBack | undefined,
  startup: Startup,
) => {
  useEffect(() => {
    if (listing === undefined || comingBack === undefined) return undefined;
    const unsubscribe = listing.subscribe(() => startup.listed(true));
    void listing.list().then(() => startup.listed(!listing.failed()));
    const stopChecking = comingBack.checkTree(listing.list);
    return () => {
      unsubscribe();
      stopChecking();
    };
  }, [listing, comingBack, startup]);
};

/**
 * Brings the file tree and the open notes up to date as the vault's adapter
 * tells of changes made elsewhere (即時推送), as coming back does. A change
 * told while a check runs has the check run again after it.
 */
const useLiveChanges = (
  watch: Capabilities["watch"] | undefined,
  comingBack: ComingBack | undefined,
) => {
  useEffect(() => {
    if (watch === undefined || comingBack === undefined) return undefined;
    let checking = false;
    let again = false;
    const check = async () => {
      if (checking) {
        again = true;
        return;
      }
      checking = true;
      do {
        again = false;
        await comingBack.run();
      } while (again);
      checking = false;
    };
    return watch(() => void check());
  }, [watch, comingBack]);
};

/** Each time the vault is listed, the recent notes it no longer holds go; not before it is, one may be new. */
const useRecentListed = (
  listing: VaultListing | undefined,
  recentNotes: RecentNotesStore | undefined,
) => {
  useEffect(() => {
    if (listing === undefined || recentNotes === undefined) return undefined;
    return listing.subscribe(() => {
      const files = listing.files();
      if (files !== undefined && !listing.provisional()) recentNotes.listed(files);
    });
  }, [listing, recentNotes]);
};

/**
 * Reads the tasks of the open vault as it opens: wherever its files are
 * listed, main notes (主筆記) have their tasks' titles. Out of reach then,
 * they are read as the person comes back; `useReadOnComingBack` goes on
 * once they are.
 */
const useTasksRead = (tasks: TaskStore | undefined, comingBack: ComingBack | undefined) => {
  useEffect(() => {
    if (tasks === undefined || comingBack === undefined) return undefined;
    void tasks.read({ quiet: true });
    return comingBack.checkNote(async () => {
      if (tasks.getSnapshot().off?._tag === "NotRead") await tasks.read({ quiet: true });
    });
  }, [tasks, comingBack]);
};

/** Has what is written of tasks here, and not saved yet, follow a file or a folder moved elsewhere. */
const useTasksFollow = (
  open:
    | { readonly vault: Vault; readonly tasks: TaskStore; readonly listing: VaultListing }
    | undefined,
) => {
  const { vault, tasks, listing } = open ?? {};
  useEffect(() => {
    if (vault === undefined || tasks === undefined || listing === undefined) return undefined;
    return remoteOf(vault)?.watchMoves?.((from, to) => {
      const files = listing.files()?.targets.map(({ path }) => path);
      if (files !== undefined) tasks.movedElsewhere(planMoveElsewhere(files, from, to));
    });
  }, [vault, tasks, listing]);
};

const TROUBLE_KEY = "server-trouble";

/**
 * Says so when the server takes no request of this device any more, with the
 * way on, over the vault as this device has it; until it does again, or the
 * notice is closed: the sync status goes on saying it.
 */
const useTroubleTold = (
  open: { readonly vault: Vault; readonly notices: Notices } | undefined,
  signInAgain: () => void,
) => {
  const { vault, notices } = open ?? {};
  const signIn = useEffectEvent(signInAgain);
  useEffect(() => {
    const remote = vault && remoteOf(vault);
    if (remote === undefined || notices === undefined) return undefined;
    let told: LastingTrouble | undefined;
    const tell = () => {
      const trouble = remote.trouble?.();
      if (trouble === told) return;
      told = trouble;
      if (trouble === undefined) notices.dismiss(TROUBLE_KEY);
      else if (trouble === "signedOut") {
        showClosableWarning(
          notices,
          TROUBLE_KEY,
          sentences(t(syncStatusMessages.signInEnded), t(syncStatusMessages.signInToSync)),
          [{ label: t(syncStatusMessages.signInAgain), run: () => signIn() }],
        );
      } else {
        showClosableWarning(notices, TROUBLE_KEY, troubleText(remote.server ?? "", trouble));
      }
    };
    const unsubscribe = remote.subscribe(tell);
    tell();
    return () => {
      unsubscribe();
      notices.dismiss(TROUBLE_KEY);
    };
  }, [vault, notices]);
};

/** The bottom-right corner until a vault is open; from then on the settings page has both. */
const PageCorner = () => {
  const updater = useContext(UpdaterContext);
  return (
    <footer className="page-corner">
      <ThemeToggle />
      <VersionPanel {...runningBuild} updater={updater} />
    </footer>
  );
};

/** How long starting takes before it counts as stuck. */
const STUCK_AFTER_MS = 3000;

/**
 * Nothing while the app starts, which is mostly over at once; the corner when
 * it takes long, as 強制重設 there is the way out of an app that is stuck.
 */
const Starting = () => {
  const { clock } = Route.useRouteContext();
  const [stuck, setStuck] = useState(false);
  useEffect(() => clock.after(STUCK_AFTER_MS, () => setStuck(true)), [clock]);
  return stuck ? <PageCorner /> : null;
};

/** The writing screen once a vault is open, or the vault list until then. */
const Workspace = () => {
  // Taken apart: the context is a new object after each navigation, what is in it is not.
  const { vaultSource, clock, thumbnailCache, diagnostics, startup } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const [state, setState] = useState<VaultState>({ _tag: "Starting" });
  // Bumped on each switch, so nothing shown for the last vault carries over.
  const [generation, setGeneration] = useState(0);
  const ready = state._tag === "Ready" ? state : undefined;
  const autosaves = ready?.autosaves;
  useVisibleArea();
  useTouchSizes();
  useScrollingMarks();
  useFloatingMotion();
  useSaveOnLeaving(autosaves);
  useCheckOnComingBack(ready?.comingBack);
  useRecentListed(ready?.listing, ready?.recentNotes);
  useListing(ready?.listing, ready?.comingBack, startup);
  useTasksRead(ready?.tasks, ready?.comingBack);
  useTasksFollow(ready);
  useReadOnComingBack(ready?.tasks, ready?.comingBack);
  useReadOnComingBack(ready?.settings, ready?.comingBack);
  useLiveChanges(ready?.capabilities.watch, ready?.comingBack);

  /** 重新登入: to the server's sign-in page, once what was typed is kept; back from it, the vault opens again. */
  const signInAgain = async () => {
    const at = ready && remoteOf(ready.vault)?.server;
    if (ready === undefined || at === undefined) return;
    await ready.autosaves.flush();
    // What cannot be written keeps the page, with the notice that says so.
    if (ready.autosaves.pending()) return;
    const signedIn = await vaultSource.server?.signIn(at);
    if (signedIn?._tag !== "Err") return;
    ready.notices.show({
      key: "sign-in-failed",
      tone: "danger",
      text: troubleText(at, signedIn.error.reason),
      actions: [closing(ready.notices, "sign-in-failed")],
    });
  };
  useTroubleTold(ready, () => void signInAgain());

  /**
   * The server no longer has the vault open, or keeps it from this sign-in:
   * gives the list that takes its place. What cannot be written there keeps it open, to be
   * copied, as does what waits to be sent.
   */
  const vaultGone = useEffectEvent(async ({ open, gone }: VaultGone, stillOpen: () => boolean) => {
    await open.autosaves.flush();
    const remote = remoteOf(open.vault);
    const problem = t(vaultListMessages.vaultGone, {
      vault: open.vault.name,
      server: hostOf(remote?.server ?? ""),
    });
    const unsent = remote?.localFolder === undefined && (remote?.pending() ?? 0) > 0;
    if (open.autosaves.pending() || unsent) {
      showClosableWarning(
        open.notices,
        "vault-gone",
        sentences(problem, t(vaultListMessages.vaultGoneUnsent)),
      );
      return undefined;
    }
    // Another vault was opened meanwhile.
    if (!stillOpen()) return undefined;
    open.layouts.pause();
    await navigate({ to: "/" });
    gone.left();
    return { _tag: "List", list: gone.list, problem } as const;
  });
  // Once the vault is on screen: the server may answer before it is.
  const openedVault = ready?.vault;
  const [gone, setGone] = useState<VaultGone>();
  useEffect(() => {
    if (gone === undefined || gone.open.vault !== openedVault) return undefined;
    let isOpen = true;
    void vaultGone(gone, () => isOpen).then((next) => {
      if (next !== undefined) setState(next);
    });
    return () => {
      isOpen = false;
    };
  }, [gone, openedVault]);

  /**
   * The vault open was deleted from the server, on another device or in
   * another tab: gives the screen that takes its place. What cannot be
   * written here keeps it open, to be copied.
   */
  const vaultDeleted = useEffectEvent(
    async (open: OpenVault, id: string, stillOpen: () => boolean, warn: () => void) => {
      await open.autosaves.flush();
      if (!open.autosaves.pending()) {
        if (!stillOpen()) return undefined;
        open.layouts.pause();
        // Closes what is open: what was typed meanwhile is written then, and counted below.
        await navigate({ to: "/" });
        await open.autosaves.flush();
      }
      if (open.autosaves.pending()) {
        warn();
        return undefined;
      }
      const deleted = await vaultSource.server?.deletedElsewhere({ id, name: open.vault.name });
      if (deleted === undefined) return undefined;
      return { _tag: "Deleted", deleted, open } as const;
    },
  );
  useEffect(() => {
    const remote = ready && remoteOf(ready.vault);
    const id = remote?.vaultId;
    if (ready === undefined || id === undefined) return undefined;
    let isOpen = true;
    let leaving = false;
    let warned = false;
    /** Once: it is tried again whenever the server answers, and the person may have closed it. */
    const warn = () => {
      if (warned) return;
      warned = true;
      showClosableWarning(
        ready.notices,
        "vault-deleted",
        t(deletedVaultsMessages.goneNotWritten, { vault: ready.vault.name }),
      );
    };
    const look = async () => {
      if (leaving || remote?.deleted?.() === undefined) return;
      leaving = true;
      const next = await vaultDeleted(ready, id, () => isOpen, warn);
      leaving = false;
      if (next !== undefined && isOpen) setState(next);
    };
    const unsubscribe = remote?.subscribe(() => void look());
    void look();
    return () => {
      isOpen = false;
      unsubscribe?.();
    };
  }, [ready]);

  useEffect(() => {
    let live = true;
    forgetInWindow();
    // The panes there were are not in the address: a note's page is most likely wanted, and its code would come late.
    if (!inPhoneLayout()) void NoteOrDay.preload?.();
    void vaultSource.start().then((start) => {
      if (!live) return;
      const next = shown(start, { clock, thumbnailCache, diagnostics });
      if (next._tag === "Ready") {
        const item = shownIn(
          inUse(panesAtStart(router, next.layouts, () => localDay(clock.now())).layout),
        );
        startup.vaultOpened(item.kind === "file" ? item.path : undefined);
      } else startup.listShown();
      setState(next);
      if (next._tag !== "Ready" || start._tag !== "Ready") return;
      void start.gone?.then((found) => {
        if (live) setGone({ open: next, gone: found });
      });
    });
    return () => {
      live = false;
    };
  }, [vaultSource, clock, thumbnailCache, diagnostics, startup, router]);
  const server = vaultSource.server;

  /** Shows the list again, as it stands now, saying `problem` if anything went wrong. */
  const showList = async (problem?: string, when: "now" | "ifShown" = "now") => {
    const list = await vaultSource.list();
    setState((last) => {
      if (when === "ifShown" && last._tag !== "List") return last;
      const lastList = last._tag === "List" ? last.list : undefined;
      const open = last._tag === "Ready" ? last : last._tag === "List" ? last.before : undefined;
      return {
        _tag: "List",
        list,
        problem,
        // Nothing to go back to once it was deleted from the list, or taken off it.
        before: open && isGoneFrom(open.vault, list, lastList) ? undefined : open,
      };
    });
  };
  const [listNotices] = useState(() => createNotices(clock));
  // A vault opened while the server was asked stays.
  const changes = listChanges(vaultSource, listNotices, () => showList(undefined, "ifShown"));

  // In the phone layout the list is over the vault open before, which back
  // returns to; a computer's back leaves the page, as it always has.
  const before = state._tag === "List" ? state.before : undefined;
  const phone = usePhoneLayout();
  useBackCloses(() => {
    if (before === undefined) return;
    // Applied already, when it was opened.
    const { applying: _applied, ...vault } = before;
    setState(vault);
  }, before !== undefined);

  /**
   * Switches to `vault`, once every change in the vault open now is written;
   * `beforeSwitch` runs between the two, e.g. to leave the last vault's note.
   * A change that cannot be written keeps the vault open now, with the
   * change and the notice that says it was not written. `applying` is
   * 離線存取 chosen in the list, applied once the vault is open.
   */
  const switchTo = async (
    vault: Vault,
    capabilities?: Capabilities,
    beforeSwitch?: () => Promise<void>,
    applying?: OfflineAccess,
  ) => {
    await autosaves?.flush();
    if (autosaves?.pending() === true) return;
    await beforeSwitch?.();
    // The same vault read from elsewhere begins with them, before the ones there go.
    ready?.layouts.pause();
    setState(openVault(vault, { clock, thumbnailCache, diagnostics }, capabilities, applying));
    setGeneration((count) => count + 1);
  };

  /** 開啟電腦上的目錄 on the vault list: the folder picked opens as the vault. */
  const open = async () => {
    const opened = await vaultSource.open();
    await match(opened, {
      Ok: async ({ value }) => {
        if (value._tag === "Opened") await switchTo(value.vault);
      },
      // The picker could not open; the screen stays as it was, to try again.
      Err: async () => undefined,
    });
  };

  /**
   * 切換筆記庫…: the list, once every change in the vault open now is
   * written, at `/`, since the next vault's notes are not this one's.
   */
  const switchVault = async () => {
    await autosaves?.flush();
    if (autosaves?.pending() === true) return;
    // What is chosen in no pane then is not the person's choice.
    ready?.layouts.pause();
    await navigate({ to: "/" });
    await showList();
  };

  const openFolder = async (list: VaultList, id: string) => {
    const opened = await vaultSource.openFolder(id);
    switch (opened._tag) {
      case "Resumed":
        await switchTo(opened.vault);
        return;
      // Refused: the screen stays as it was, to ask again.
      case "Denied":
        return;
      case "Gone": {
        const name = list.folders.find((folder) => folder.id === id)?.name ?? "";
        await showList(t(vaultListMessages.folderGone, { folder: name }));
        return;
      }
      default:
        unreachable(opened);
    }
  };

  switch (state._tag) {
    case "Starting":
      return <Starting />;
    case "List":
      return (
        <>
          <VaultListScreen
            list={state.list}
            problem={state.problem}
            onOpenFolder={(id) => void openFolder(state.list, id)}
            onRemoveFolder={changes.removeFolder}
            onPickFolder={() => void open()}
            {...(server === undefined
              ? {}
              : {
                  server: {
                    signIn: server,
                    onChoose: (summary) =>
                      void server
                        .choose(summary)
                        .then(({ vault, capabilities }) => switchTo(vault, capabilities)),
                    onCreate: async (name) => {
                      const created = await server.create(name);
                      if (created._tag === "Err") return false;
                      await switchTo(created.value.vault, created.value.capabilities);
                      return true;
                    },
                    onSetOfflineAccess: (vault, access) => {
                      // A folder to pick, or 停止同步 to confirm: the vault opens and asks there.
                      if (access === "folder" || vault.offlineAccess === "folder") {
                        void server
                          .choose(vault)
                          .then((opened) =>
                            switchTo(opened.vault, opened.capabilities, undefined, access),
                          );
                        return;
                      }
                      server.setOfflineAccess(vault, access);
                      // Back goes to the vault as it was opened: it hears of it too.
                      const wasOpen = before === undefined ? undefined : remoteOf(before.vault);
                      if (phone && wasOpen?.vaultId === vault.id) wasOpen.setOfflineAccess(access);
                      void showList();
                    },
                    onDelete: changes.remove,
                    onRestore: changes.restore,
                    onRetry: () => void showList(),
                  },
                })}
          />
          <PageCorner />
          <CommandsNeedVault notices={listNotices} />
        </>
      );
    case "Deleted":
      return server === undefined ? null : (
        <>
          <VaultDeletedScreen
            deleted={state.deleted}
            now={new Date(clock.now())}
            server={server}
            list={vaultSource.list}
            remote={state.open && remoteOf(state.open.vault)}
            onOpen={(summary) =>
              void server
                .choose(summary)
                .then(({ vault, capabilities }) => switchTo(vault, capabilities))
            }
            onList={() => {
              server.leave(state.deleted.vault.id);
              void showList();
            }}
          />
          <PageCorner />
          <CommandsNeedVault notices={listNotices} />
        </>
      );
    case "Ready":
      return (
        <SavingContext
          value={{
            autosaves: state.autosaves,
            clock,
            openNotes: state.openNotes,
            leftNotes: state.leftNotes,
          }}
        >
          <NoticesContext value={state.notices}>
            <VaultListingContext value={state.listing}>
              <NotePreviewsContext value={state.previews}>
                <ComingBackContext value={state.comingBack}>
                  <RecentNotesContext value={state.recentNotes}>
                    <MovesContext value={state.moves}>
                      <TaskStoreContext value={state.tasks}>
                        <NoteTitlesContext value={state.noteTitles}>
                          <MatchedRecordsContext value={state.matchedRecords}>
                            <VaultSettingsContext value={state.settings}>
                              <CapabilitiesContext value={state.capabilities}>
                                <PanesProvider
                                  key={generation}
                                  layouts={state.layouts}
                                  clock={clock}
                                >
                                  <VaultShell
                                    vault={state.vault}
                                    onSwitch={(adapter) =>
                                      void switchTo(adapter.vault, adapter.capabilities)
                                    }
                                    onSwitchVault={() => void switchVault()}
                                    onSignInAgain={() => void signInAgain()}
                                    {...(state.applying === undefined
                                      ? {}
                                      : { applying: state.applying })}
                                  />
                                </PanesProvider>
                              </CapabilitiesContext>
                            </VaultSettingsContext>
                          </MatchedRecordsContext>
                        </NoteTitlesContext>
                      </TaskStoreContext>
                    </MovesContext>
                  </RecentNotesContext>
                </ComingBackContext>
              </NotePreviewsContext>
            </VaultListingContext>
          </NoticesContext>
        </SavingContext>
      );
    default:
      return unreachable(state);
  }
};

const AppShell = () => {
  const updater = useContext(UpdaterContext);
  useEffect(followOtherTabs, []);
  return (
    <>
      <Workspace />
      {updater !== undefined && <UpdateBar updater={updater} />}
    </>
  );
};

export const Route = createRootRouteWithContext<AppRouterContext>()({
  component: AppShell,
});
