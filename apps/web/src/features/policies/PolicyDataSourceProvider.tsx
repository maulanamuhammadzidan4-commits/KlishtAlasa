import type { ReactNode } from "react";

import { PolicyDataSourceContext } from "@/features/policies/data-source-context";
import type { PolicyDataSource } from "@/features/policies/provisional-contract";

export interface PolicyDataSourceProviderProps {
  dataSource: PolicyDataSource;
  children: ReactNode;
}

export function PolicyDataSourceProvider({
  dataSource,
  children,
}: PolicyDataSourceProviderProps) {
  return (
    <PolicyDataSourceContext.Provider value={dataSource}>
      {children}
    </PolicyDataSourceContext.Provider>
  );
}
