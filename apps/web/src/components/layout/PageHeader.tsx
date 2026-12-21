import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

export interface PageHeaderProps {
  title: string;
  description?: string;
  badge?: string;
  actions?: ReactNode;
}

/** Compact top header bar shared by top-level workspace pages. */
export function PageHeader({
  title,
  description,
  badge,
  actions,
}: PageHeaderProps) {
  return (
    <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-card px-4 py-2 sm:h-12 sm:flex-nowrap sm:py-0">
      <div className="flex min-w-0 items-center gap-2.5">
        <h1 className="truncate text-sm font-semibold tracking-tight">
          {title}
        </h1>
        {badge ? <Badge variant="outline">{badge}</Badge> : null}
        {description ? (
          <span className="hidden truncate text-xs text-muted-foreground lg:inline">
            {description}
          </span>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}
