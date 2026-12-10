import { createRootRoute, Link, Outlet } from "@tanstack/react-router";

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
    <main>
      <Outlet />
    </main>
  ),
  notFoundComponent: NotFound,
});
