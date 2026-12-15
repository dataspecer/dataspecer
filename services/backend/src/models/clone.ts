import { generateEntityId, type EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import { createIdMapping } from "@dataspecer/core/model/clone";
import { generateOperationId, isUndoOperation, isVersionOperation, type Transaction } from "@dataspecer/core/operation";
import { composeModelId, PROJECT_MODEL_ID, splitModelId } from "./model-id.ts";
import type { TransactionWithEvents } from "./transaction-model.ts";

/**
 * Named stores such as a diagram's SVG are addressed by their owner and
 * store name. Keep that relationship in the snapshot and in historical
 * events, including stores that disappeared with a deleted resource.
 */
export function createStoredModelIdMapping(
  models: Record<ModelIdentifier, EntityRecord>,
  transactions: TransactionWithEvents[],
): Map<string, string> {
  const mapping = createIdMapping(models, transactions);
  const modelIds = new Set(Object.keys(models));
  for (const transaction of transactions) {
    for (const { modelId } of transaction.operations) {
      modelIds.add(modelId);
    }
    for (const events of [transaction.upEvents, transaction.downEvents]) {
      for (const modelId of Object.keys(events ?? {})) {
        modelIds.add(modelId);
      }
      for (const resourceId of Object.keys(events?.[PROJECT_MODEL_ID] ?? {})) {
        modelIds.add(resourceId);
      }
    }
  }
  modelIds.delete(PROJECT_MODEL_ID);
  for (const modelId of modelIds) {
    const { iri, storeName } = splitModelId(modelId);
    if (!mapping.has(iri)) {
      mapping.set(iri, generateEntityId());
    }
    if (storeName !== "model") {
      mapping.set(modelId, composeModelId(mapping.get(iri)!, storeName));
    }
  }
  return mapping;
}

/**
 * Undo and version operations are routed to every project sharing a client
 * transaction ID. Give the copied history its own IDs, preserving the IDs
 * of the individual operations.
 */
export function renewTransactionIds(transactions: Transaction[]): void {
  const ids = new Map(transactions.map(transaction => [transaction.id, generateOperationId()]));
  for (const transaction of transactions) {
    transaction.id = ids.get(transaction.id)!;
    for (const { operation } of transaction.operations) {
      if (isUndoOperation(operation)) {
        operation.cancelTransactionId = ids.get(operation.cancelTransactionId) ?? operation.cancelTransactionId;
      } else if (isVersionOperation(operation)) {
        operation.versionedTransactionId = ids.get(operation.versionedTransactionId) ?? operation.versionedTransactionId;
      }
    }
  }
}
