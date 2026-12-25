import { flushSync } from "react-dom";
import type { Notices } from "../notice/notices.ts";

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
      text: `「${title}」沒有復原，任務現在不能修改。`,
      actions: [
        { label: "再試一次", run: undo },
        { label: "關閉", run: () => notices.dismiss(key) },
      ],
    });
  };
  notices.show({ key, tone: "info", text, actions: [{ label: "復原", run: undo }] });
};
