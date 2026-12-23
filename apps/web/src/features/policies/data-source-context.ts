import { createContext, useContext } from "react";

import {
  createContractPendingPolicyDataSource,
  type PolicyDataSource,
} from "@/features/policies/provisional-contract";

export const defaultPolicyDataSource = createContractPendingPolicyDataSource();

export const PolicyDataSourceContext = createContext<PolicyDataSource>(
  defaultPolicyDataSource,
);

export function usePolicyDataSource(): PolicyDataSource {
  return useContext(PolicyDataSourceContext);
}
