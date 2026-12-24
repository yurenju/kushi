import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "../settings/settings-page.tsx";

/** The settings page (設定頁) of the app and the vault open, in the main area. */
export const Route = createFileRoute("/settings")({ component: SettingsPage });
