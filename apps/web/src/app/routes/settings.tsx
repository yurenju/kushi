import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "../panes/pages.ts";

/** The settings page (設定頁) of the app and the vault open, which the pane in use shows. */
export const Route = createFileRoute("/settings")({ component: SettingsPage });
