import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface WorkspacePanelProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

/**
 * Information-dense panel container used across Dashboard sections and
 * Schedule timeline columns.
 */
export function WorkspacePanel({
  title,
  subtitle,
  badge,
  icon,
  actions,
  children,
  className,
  contentClassName,
}: WorkspacePanelProps) {
  return (
    <Card className={cn("flex min-h-0 flex-col overflow-hidden", className)}>
      <CardHeader className="flex-row items-center justify-between gap-2 border-b bg-muted/30 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon ? (
            <span className="shrink-0 text-muted-foreground">{icon}</span>
          ) : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle className="truncate text-xs font-semibold uppercase tracking-wide">
                {title}
              </CardTitle>
              {badge ? <Badge variant="outline">{badge}</Badge> : null}
            </div>
            {subtitle ? (
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        ) : null}
      </CardHeader>
      <CardContent className={cn("flex-1 overflow-auto p-3.5", contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
