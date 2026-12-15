import { useEffect } from "react";

/** Updates the browser document title for the active route. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} — KlishtAlasa`;
  }, [title]);
}
