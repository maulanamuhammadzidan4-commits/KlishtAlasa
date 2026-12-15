import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface EmptyPanelStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  endpointHint?: string;
  className?: string;
}

/** Honest placeholder container for panels awaiting future API integration. */
export function EmptyPanelState({
  icon,
  title,
  description,
  endpointHint,
  className,
}: EmptyPanelStateProps) {
  return (
    <div
      className={cn(
        "flex h-full min-h-[120px] flex-col items-center justify-center rounded-md border border-dashed bg-muted/20 px-4 py-6 text-center",
        className,
      )}
    >
      {icon ? (
        <div className="mb-2 text-muted-foreground">{icon}</div>
      ) : null}
      <p className="text-xs font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
        {description}
      </p>
      {endpointHint ? (
        <code className="mt-2 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {endpointHint}
        </code>
      ) : null}
    </div>
  );
}
