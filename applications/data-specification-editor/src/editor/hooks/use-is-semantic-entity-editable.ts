import { useContext } from "react";
import { ConfigurationContext } from "../components/App";

export function useIsSemanticEntityEditable(entityId: string | null | undefined): boolean {
  const configuration = useContext(ConfigurationContext);
  const aggregator = configuration?.semanticModelAggregator;
  return !!entityId && (aggregator?.canModifyEntity(entityId) ?? false);
}
