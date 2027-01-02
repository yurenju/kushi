import { useRouteContext, useRouter } from "@tanstack/react-router";
import { addressOf } from "../panes/pane-address.ts";
import { useOpening } from "../panes/panes.tsx";
import { trashPageAt } from "../panes/trash-item.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";

/** From a deleted file back to the list of the trash (垃圾桶): on a phone, where Back in the browser goes too. */
export const useTrashBack = (): (() => void) => {
  const router = useRouter();
  const opening = useOpening();
  const { listEntry } = useRouteContext({ from: "__root__" });
  return () => {
    const list = trashPageAt(undefined);
    if (inPhoneLayout()) listEntry.goBackOr(router.buildLocation(addressOf(list)).href);
    else opening.turnInto(list);
  };
};
