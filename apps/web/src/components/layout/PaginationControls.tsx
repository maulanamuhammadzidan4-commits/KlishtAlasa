import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";

export interface PaginationControlsProps {
  offset: number;
  limit: number;
  itemCount: number;
  total: number;
  onOffsetChange: (nextOffset: number) => void;
}

/** Shared range summary and Previous/Next controls for paginated lists. */
export function PaginationControls({
  offset,
  limit,
  itemCount,
  total,
  onOffsetChange,
}: PaginationControlsProps) {
  const canPrevious = offset > 0;
  const canNext = offset + itemCount < total;
  const rangeStart = itemCount > 0 ? offset + 1 : 0;
  const rangeEnd = offset + itemCount;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
      <span>
        Showing {rangeStart}–{rangeEnd} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canPrevious}
          onClick={() => onOffsetChange(Math.max(0, offset - limit))}
        >
          <ChevronLeft />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canNext}
          onClick={() => onOffsetChange(offset + limit)}
        >
          Next
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
