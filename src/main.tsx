import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createAppRouter } from "./app/router.tsx";
import "./app/styles/tokens.css";
import { panic } from "./lib/result/index.ts";

const root = document.querySelector("#root") ?? panic("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
