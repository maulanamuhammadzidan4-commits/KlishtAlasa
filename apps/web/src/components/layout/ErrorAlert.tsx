import { AlertCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface ErrorAlertProps {
  title?: string;
  error: Error | null | undefined;
  onRetry?: () => void;
  className?: string;
}

/**
 * Consistent alert banner for API, validation (422), and network errors.
 */
export function ErrorAlert({
  title,
  error,
  onRetry,
  className,
}: ErrorAlertProps) {
  if (!error) {
    return null;
  }

  const details =
    error instanceof ApiClientError && error.details?.length
      ? error.details
      : undefined;

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-start gap-2.5 rounded-md border border-danger-border bg-danger-surface p-3 text-xs text-danger-foreground",
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          {title ? <p className="font-medium">{title}</p> : null}
          <p className={cn(title ? "mt-0.5 text-[11px]" : "font-medium")}>
            {error.message || "Request failed."}
          </p>
          {details ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
              {details.map((detail, index) => (
                <li key={`${detail.field}-${index}`}>
                  {detail.field}: {detail.issue}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}
