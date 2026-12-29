import { DataPsmClass, DataPsmContainer } from "@dataspecer/core/data-psm/model";
import type { FederatedObservableStore } from "@dataspecer/federated-observable-store/federated-observable-store";

export function canMoveProperty(
  store: FederatedObservableStore,
  sourceId: string,
  propertyId: string,
  targetId: string | null | undefined,
): boolean {
  if (!targetId || sourceId === targetId || propertyId === targetId) return false;
  if (![sourceId, propertyId, targetId].every(id => store.isResourceEditable(id))) return false;
  const modelId = store.getSchemaForResource(sourceId);
  if ([propertyId, targetId].some(id => store.getSchemaForResource(id) !== modelId)) return false;
  const source = store.readResource(sourceId);
  const target = store.readResource(targetId);
  return (DataPsmClass.is(source) || DataPsmContainer.is(source)) && source.dataPsmParts.includes(propertyId)
    && (DataPsmClass.is(target) || DataPsmContainer.is(target));
}
