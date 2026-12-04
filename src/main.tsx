import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { App } from "./App";
import { appRoutes } from "./navigation";
import "./styles.css";
import "./plan-views.css";

const router = createBrowserRouter(appRoutes(<App />));
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
