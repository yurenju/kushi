import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import { ThemeToggle } from "../theme/theme-toggle.tsx";

const NotFound = () => (
  <>
    <h1>找不到這個頁面</h1>
    <p>
      <Link to="/">回到首頁</Link>
    </p>
  </>
);

export const Route = createRootRoute({
  component: () => (
    <>
      <main>
        <Outlet />
      </main>
      <footer className="page-corner">
        <ThemeToggle />
        <code className="build-commit">{import.meta.env.VITE_COMMIT_SHORT}</code>
      </footer>
    </>
  ),
  notFoundComponent: NotFound,
});
