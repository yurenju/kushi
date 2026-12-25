import { flushSync } from "react-dom";
import type { Notices } from "../notice/notices.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * Says `text`, what was done to the task `title`, and offers 復原:
 * `bringBack`, false when the tasks cannot be changed, which is said then,
 * and `onUndone` after it.
 */
export const sayWithUndo = (
  notices: Notices,
  {
    key,
    text,
    title,
    bringBack,
    onUndone,
  }: {
    readonly key: string;
    readonly text: string;
    readonly title: string;
    readonly bringBack: () => boolean;
    readonly onUndone: () => void;
  },
): void => {
  const undo = () => {
    const restored = flushSync(() => {
      if (!bringBack()) return false;
      notices.dismiss(key);
      return true;
    });
    if (restored) {
      onUndone();
      return;
    }
    notices.show({
      key,
      tone: "warn",
      text: t(tasksMessages.notUndone, { title }),
      actions: [
        { label: t(commonMessages.tryAgain), run: undo },
        { label: t(commonMessages.close), run: () => notices.dismiss(key) },
      ],
    });
  };
  notices.show({ key, tone: "info", text, actions: [{ label: t(tasksMessages.undo), run: undo }] });
};
