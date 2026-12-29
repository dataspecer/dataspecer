import type { Entity } from "@dataspecer/core/entity-model";
import { useNewFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import { useEffect } from "react";

/**
 * This hook creates a new federated observable store from the given semantic entities.
 */
export function useNewFederatedObservableStoreFromSemanticEntities(entities: Entity[] | null | undefined) {
  const store = useNewFederatedObservableStore();
  useEffect(() => {
    store.addModel("_temporaryModel", Object.fromEntries((entities ?? []).map((e) => [e.id, e])));
    return () => store.removeModel("_temporaryModel");
  }, [store, entities]);
  return store;
}
