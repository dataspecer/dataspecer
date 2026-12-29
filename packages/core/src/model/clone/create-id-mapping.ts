import { generateEntityId, type EntityRecord } from "../../entity-model/entity.ts";
import { isRemoveEntityOperation, isSetEntityOperation, isUpdateEntityOperation } from "../../operation/entity-operations.ts";
import type { Transaction } from "../../operation/operation.ts";
import { PROJECT_MODEL_ID } from "../../project-model/model.ts";
import { isCreateModelOperation, isCreateProjectOperation, isRemoveModelOperation } from "../../project-model/operations.ts";
import type { ModelIdentifier } from "../model.ts";

/**
 * Allocates fresh IDs for the supplied models and models in their project
 * history, including deleted ones. The virtual project model keeps its ID.
 * Pass the same map for several selections before remapping any of them to
 * preserve references between selections. Existing entries take precedence.
 */
export function createIdMapping(
  models: Record<ModelIdentifier, EntityRecord>,
  transactions?: Transaction[],
  mapping = new Map<string, string>(),
): Map<string, string> {
  const add = (id: string) => {
    if (id !== PROJECT_MODEL_ID && !mapping.has(id)) {
      mapping.set(id, generateEntityId());
    }
  };

  for (const [modelId, entities] of Object.entries(models)) {
    add(modelId);
    /**
     * Some clients still rely on entity IDs being globally unique. Give
     * current local entities fresh IDs too, preserving IRI-like identifiers
     * shared with external vocabularies. Discovering historical entities
     * would require interpreting each model's operations.
     */
    for (const entityId of Object.keys(entities)) {
      if (!entityId.includes("://")) {
        add(entityId);
      }
    }
  }

  for (const transaction of transactions ?? []) {
    for (const { modelId, operation } of transaction.operations) {
      if (modelId !== PROJECT_MODEL_ID) {
        continue;
      }
      if (isCreateProjectOperation(operation)) {
        add(operation.projectId);
      } else if (isCreateModelOperation(operation) || isRemoveModelOperation(operation)) {
        add(operation.modelId);
      } else if (isSetEntityOperation(operation)) {
        add(operation.entity.id);
      } else if (isUpdateEntityOperation(operation) || isRemoveEntityOperation(operation)) {
        add(operation.entityId);
      }
    }
  }
  return mapping;
}
