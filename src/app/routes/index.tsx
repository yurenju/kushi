import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { mountEditor } from "../../editor/view/index.ts";
import { SAMPLE_NOTE } from "../sample-note.ts";

/** The whole page is the editor, opened on the built-in sample note. */
const Home = () => {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (host.current === null) return undefined;
    const view = mountEditor(host.current, SAMPLE_NOTE);
    return view.destroy;
  }, []);
  return <div ref={host} />;
};

export const Route = createFileRoute("/")({ component: Home });
