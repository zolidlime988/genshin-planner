import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { appRoutes } from "../navigation";

export function renderRoute(element: ReactElement, path = "/") {
  const router = createMemoryRouter(appRoutes(element), { initialEntries: [path] });
  return { ...render(<RouterProvider router={router} />), router };
}
