import { NoticeArea } from "../notice/notice-area.tsx";
import type { Notices } from "../notice/notices.ts";
import { useCommandShortcuts } from "./commands.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** Where no vault is open yet: the shortcuts of 新增任務 and 今天 say that one is needed, in `notices`, which it shows. */
export const CommandsNeedVault = (props: { readonly notices: Notices }) => {
  const { notices } = props;
  const needsVault = (message: Message) => () =>
    notices.show({ key: "command-needs-vault", tone: "info", text: t(message) });
  useCommandShortcuts({
    newTask: needsVault(pageMessages.newTaskNeedsVault),
    today: needsVault(pageMessages.todayNeedsVault),
  });
  return <NoticeArea notices={notices} immersed={false} />;
};
