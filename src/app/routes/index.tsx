import { createFileRoute } from "@tanstack/react-router";

const Home = () => (
  <>
    <h1>Kushi</h1>
    <p>
      <code>{import.meta.env.VITE_COMMIT_SHORT}</code>
    </p>
  </>
);

export const Route = createFileRoute("/")({ component: Home });
