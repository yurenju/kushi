import { useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { NoticeArea } from "../notice/notice-area.tsx";
import { createNotices } from "../notice/notices.ts";
import { useCommandShortcuts } from "./commands.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** Where no vault is open yet: the shortcuts of 新增任務 and 今天 say that one is needed. */
export const CommandsNeedVault = (props: { readonly clock: Clock }) => {
  const [notices] = useState(() => createNotices(props.clock));
  const needsVault = (message: Message) => () =>
    notices.show({ key: "command-needs-vault", tone: "info", text: t(message) });
  useCommandShortcuts({
    newTask: needsVault(pageMessages.newTaskNeedsVault),
    today: needsVault(pageMessages.todayNeedsVault),
  });
  return <NoticeArea notices={notices} immersed={false} />;
};
