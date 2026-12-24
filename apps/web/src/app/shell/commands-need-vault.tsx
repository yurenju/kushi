import { useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { NoticeArea } from "../notice/notice-area.tsx";
import { createNotices } from "../notice/notices.ts";
import { useCommandShortcuts } from "./commands.ts";

/** Where no vault is open yet: the shortcuts of 新增任務 and 今天 say that one is needed. */
export const CommandsNeedVault = (props: { readonly clock: Clock }) => {
  const [notices] = useState(() => createNotices(props.clock));
  const needsVault = (text: string) => () =>
    notices.show({ key: "command-needs-vault", tone: "info", text });
  useCommandShortcuts({
    newTask: needsVault("打開筆記庫之後才能新增任務。"),
    today: needsVault("打開筆記庫之後才能打開今天的筆記。"),
  });
  return <NoticeArea notices={notices} immersed={false} />;
};
