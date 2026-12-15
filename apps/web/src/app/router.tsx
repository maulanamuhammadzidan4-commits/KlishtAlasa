import { createBrowserRouter, type RouteObject } from "react-router-dom";

import { AppShellLayout } from "@/components/layout";
import { DashboardPage, NotFoundPage, SchedulePage } from "@/pages";

export const appRoutes: RouteObject[] = [
  {
    path: "/",
    element: <AppShellLayout />,
    children: [
      {
        index: true,
        element: <DashboardPage />,
      },
      {
        path: "schedule",
        element: <SchedulePage />,
      },
      {
        path: "*",
        element: <NotFoundPage />,
      },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
