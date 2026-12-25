import { pageMessages } from "../routes/routes.messages.ts";
import { t } from "../../lib/i18n/index.ts";
/** What the main area says while a vault is open but no note is. */
export const PickANote = () => (
  <div className="main-hint">
    <p>{t(pageMessages.pickANote)}</p>
  </div>
);
