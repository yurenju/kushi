import { createFileRoute } from "@tanstack/react-router";

/**
 * A vault is open but no note yet. For now it asks to pick one; later it
 * goes back to the note last open.
 */
const PickANote = () => <p className="main-hint">從左邊選一篇筆記。</p>;

export const Route = createFileRoute("/")({ component: PickANote });
