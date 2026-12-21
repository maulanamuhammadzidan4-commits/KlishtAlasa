import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";

import { ThemeProvider } from "@/app/theme-provider";
import { queryClient } from "@/lib/query-client";

export interface AppProvidersProps {
  children: ReactNode;
}

/** Root application providers (Theme and TanStack Query). */
export function AppProviders({ children }: AppProvidersProps) {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ThemeProvider>
  );
}
