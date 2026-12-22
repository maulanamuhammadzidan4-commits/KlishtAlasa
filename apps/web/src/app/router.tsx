import { createBrowserRouter, type RouteObject } from "react-router-dom";

import { AppShellLayout } from "@/components/layout";
import {
  ActivitiesPage,
  ChatPage,
  DashboardPage,
  GoalsPage,
  NotFoundPage,
  SchedulePage,
} from "@/pages";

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
        path: "goals",
        element: <GoalsPage />,
      },
      {
        path: "activities",
        element: <ActivitiesPage />,
      },
      {
        path: "schedule",
        element: <SchedulePage />,
      },
      {
        path: "chat",
        element: <ChatPage />,
      },
      {
        path: "*",
        element: <NotFoundPage />,
      },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
