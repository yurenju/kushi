import { createFileRoute } from "@tanstack/react-router";

/**
 * The folder at `/f/<folder path>`, the root at `/f`. The phone layout has
 * the folder page (目錄頁) here. On a wider window the shell opens the
 * sidebar's file tree down to the folder, and no note is open yet.
 */
export const Route = createFileRoute("/f/$")({});
