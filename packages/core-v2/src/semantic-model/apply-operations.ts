import type { EntityChange, EntityChangeDeleted, EntityRecord } from "@dataspecer/core/entity-model";
import {
  isRemoveEntityOperation,
  isSetEntityOperation,
  isUpdateEntityOperation,
  type Operation,
  type RemoveEntityOperation,
  type SetEntityOperation,
  type UpdateEntityOperation,
} from "@dataspecer/core/operation";
import type { Entity } from "../entity-model/entity.ts";
import type { SemanticModelClass, SemanticModelGeneralization, SemanticModelRelationship } from "./concepts/concepts.ts";
import { getSemanticModelMainEntity, isRdfsSnapshot } from "./concepts/index.ts";
import {
  type CreateClassOperation,
  type CreatedEntityOperationResult,
  type CreateGeneralizationOperation,
  type CreateRelationshipOperation,
  type DeleteEntityOperation,
  isCreateClassOperation,
  isChangeRdfsSourceUrlsOperation,
  isReloadOperation,
  isCreateGeneralizationOperation,
  isCreateRelationshipOperation,
  isDeleteEntityOperation,
  isModifyClassOperation,
  isModifyGeneralizationOperation,
  isModifyRelationEndOperation,
  isModifyRelationOperation,
  type ModifyClassOperation,
  type ModifyGeneralizationOperation,
  type ModifyRelationEndOperation,
  type ModifyRelationOperation,
  type OperationResult,
} from "./operations/operations.ts";
import { normalizeLegacyAssignment } from "./profile/concepts/index.ts";
import { createDefaultSemanticModelProfileOperationExecutor } from "./profile/operations/operations-executor.ts";
import { type ChangeCollector, type EntityGetter } from "./writable-semantic-model-adapter.ts";

/**
 * Applies semantic model operations to the given entities. The entities are
 * modified in place. Next to the semantic and profile operations, the generic
 * set/update/remove entity operations are supported as well.
 */
export function applyOperationsToSemanticModel(
  semanticModel: EntityRecord,
  operations: Operation[],
): {
  result: (OperationResult | CreatedEntityOperationResult)[];
  changes: EntityChange[];
  updated: Record<string, Entity>;
  removed: string[];
} {
  const updatedCollector: Record<string, Entity> = {};
  const removedCollector: string[] = [];
  const changes: EntityChange[] = [];

  const getEntity: EntityGetter = (identifier) => semanticModel[identifier];
  const change: ChangeCollector = (updated, removed) => {
    for (const [id, written] of Object.entries(updated)) {
      // Operations recorded before the qualifiers became lowercase carry the legacy ones
      const entity = normalizeLegacyAssignment(written);
      changes.push({
        previous: semanticModel[id] ?? null,
        next: entity,
      } as EntityChange);
      updatedCollector[id] = entity;
      semanticModel[id] = entity;
    }
    for (const id of removed) {
      changes.push({
        previous: semanticModel[id] ?? null,
        next: null,
      } as EntityChangeDeleted);
      removedCollector.push(id);
      delete semanticModel[id];
    }
  };

  const profileExecutor = createDefaultSemanticModelProfileOperationExecutor({ entity: (identifier) => getEntity(identifier) ?? null }, { change });

  const result: (OperationResult | CreatedEntityOperationResult)[] = [];

  for (const operation of operations) {
    if (isReloadOperation(operation)) {
      result.push({ success: true });
    } else if (isChangeRdfsSourceUrlsOperation(operation)) {
      const entity = getSemanticModelMainEntity(semanticModel);
      if (entity && isRdfsSnapshot(entity.source)) {
        const updated = { ...entity, source: { ...entity.source, urls: [...operation.urls] } };
        change({ [entity.id]: updated }, []);
        result.push({ success: true });
      } else {
        result.push({ success: false });
      }
    } else if (isSetEntityOperation(operation)) {
      result.push(handleSetEntityOperation(change, operation));
    } else if (isUpdateEntityOperation(operation)) {
      result.push(handleUpdateEntityOperation(getEntity, change, operation));
    } else if (isRemoveEntityOperation(operation)) {
      result.push(handleRemoveEntityOperation(getEntity, change, operation));
    } else if (isCreateClassOperation(operation)) {
      result.push(handleCreateClassOperation(getEntity, change, operation));
    } else if (isModifyClassOperation(operation)) {
      result.push(handleModifyClassOperation(getEntity, change, operation));
    } else if (isCreateRelationshipOperation(operation)) {
      result.push(handleCreateRelationshipOperation(getEntity, change, operation));
    } else if (isModifyRelationOperation(operation)) {
      result.push(handleModifyRelationOperation(getEntity, change, operation));
    } else if (isModifyRelationEndOperation(operation)) {
      result.push(handleModifyRelationEndOperation(getEntity, change, operation));
    } else if (isCreateGeneralizationOperation(operation)) {
      result.push(handleCreateGeneralizationOperation(getEntity, change, operation));
    } else if (isModifyGeneralizationOperation(operation)) {
      result.push(handleModifyGeneralizationOperation(getEntity, change, operation));
    } else if (isDeleteEntityOperation(operation)) {
      result.push(handleDeleteEntityOperation(getEntity, change, operation));
    } else {
      const operationResult = profileExecutor.executeOperation(operation);
      if (operationResult !== null) {
        result.push({
          success: true,
          id: operationResult.created[0],
        });
      } else {
        // Unknown operation.
        result.push({
          success: false,
        });
      }
    }
  }

  return {
    result,
    changes,
    updated: updatedCollector,
    removed: removedCollector,
  };
}

function handleSetEntityOperation(change: ChangeCollector, operation: SetEntityOperation): OperationResult {
  change({ [operation.entity.id]: operation.entity }, []);
  return {
    success: true,
  };
}

function handleUpdateEntityOperation(getEntity: EntityGetter, change: ChangeCollector, operation: UpdateEntityOperation): OperationResult {
  const entity = getEntity(operation.entityId);
  if (!entity) {
    return {
      success: false,
    };
  }
  change({ [operation.entityId]: { ...entity, ...operation.update } }, []);
  return {
    success: true,
  };
}

function handleRemoveEntityOperation(getEntity: EntityGetter, change: ChangeCollector, operation: RemoveEntityOperation): OperationResult {
  if (!getEntity(operation.entityId)) {
    return {
      success: false,
    };
  }
  change({}, [operation.entityId]);
  return {
    success: true,
  };
}

function handleModifyGeneralizationOperation(getEntity: EntityGetter, change: ChangeCollector, operation: ModifyGeneralizationOperation): OperationResult {
  if (!getEntity(operation.entityId)) {
    return {
      success: false,
    };
  }
  change({ [operation.entityId]: { ...getEntity(operation.entityId)!, ...operation.entity } }, []);
  return {
    success: true,
  };
}

function handleDeleteEntityOperation(getEntity: EntityGetter, change: ChangeCollector, operation: DeleteEntityOperation): OperationResult {
  if (!getEntity(operation.entityId)) {
    return {
      success: false,
    };
  }
  change({}, [operation.entityId]);
  return {
    success: true,
  };
}

function handleCreateClassOperation(getEntity: EntityGetter, change: ChangeCollector, operation: CreateClassOperation): OperationResult | CreatedEntityOperationResult {
  const id = operation.entity.id;

  if (getEntity(id)) {
    return {
      success: false,
    };
  }

  const newClass: SemanticModelClass = {
    // Store any other data
    ...operation.entity,
    id,
    iri: operation.entity.iri ?? null,
    type: ["class"],
    name: operation.entity.name ?? {},
    description: operation.entity.description ?? {},
    externalDocumentationUrl: operation.entity.externalDocumentationUrl ?? null,
  };

  change({ [id]: newClass }, []);
  return {
    success: true,
    id,
  };
}

function handleModifyClassOperation(getEntity: EntityGetter, change: ChangeCollector, operation: ModifyClassOperation): OperationResult {
  if (!getEntity(operation.entityId)) {
    return {
      success: false,
    };
  }
  change({ [operation.entityId]: { ...getEntity(operation.entityId)!, ...operation.entity } }, []);
  return {
    success: true,
  };
}

function handleCreateRelationshipOperation(
  getEntity: EntityGetter,
  change: ChangeCollector,
  operation: CreateRelationshipOperation,
): OperationResult | CreatedEntityOperationResult {
  const id = operation.entity.id;

  if (getEntity(id)) {
    return {
      success: false,
    };
  }

  const relationship: SemanticModelRelationship = {
    ...operation.entity,
    id,
    type: ["relationship"],
    iri: operation.entity.iri ?? null,
    name: operation.entity.name ?? {},
    description: operation.entity.description ?? {},
    ends: [
      {
        ...operation.entity.ends?.[0],
        name: operation.entity.ends?.[0]?.name ?? {},
        description: operation.entity.ends?.[0]?.description ?? {},
        cardinality: operation.entity.ends?.[0]?.cardinality,
        concept: operation.entity.ends?.[0]?.concept ?? null,
        iri: operation.entity.ends?.[0]?.iri ?? null,
        externalDocumentationUrl: operation.entity.ends?.[0]?.externalDocumentationUrl ?? null,
      },
      {
        ...operation.entity.ends?.[1],
        name: operation.entity.ends?.[1]?.name ?? {},
        description: operation.entity.ends?.[1]?.description ?? {},
        cardinality: operation.entity.ends?.[1]?.cardinality,
        concept: operation.entity.ends?.[1]?.concept ?? null,
        iri: operation.entity.ends?.[1]?.iri ?? null,
        externalDocumentationUrl: operation.entity.ends?.[1]?.externalDocumentationUrl ?? null,
      },
    ],
  };

  change({ [id]: relationship }, []);
  return {
    success: true,
    id,
  };
}

function handleModifyRelationOperation(getEntity: EntityGetter, change: ChangeCollector, operation: ModifyRelationOperation): OperationResult {
  const oldRelationship = getEntity(operation.entityId) as SemanticModelRelationship | undefined;

  if (!oldRelationship) {
    return {
      success: false,
    };
  }

  const updatedRelationship = {
    ...oldRelationship,
    ...operation.entity,
    ends: [
      {
        ...oldRelationship.ends[0],
        ...operation.entity.ends?.[0],
      },
      {
        ...oldRelationship.ends[1],
        ...operation.entity.ends?.[1],
      },
    ],
    name: operation.entity.name ?? oldRelationship.name,
    description: operation.entity.description ?? oldRelationship.description,
    iri: operation.entity.iri === undefined ? oldRelationship.iri : operation.entity.iri,
  } as SemanticModelRelationship;

  change({ [operation.entityId]: updatedRelationship }, []);
  return {
    success: true,
  };
}

function handleModifyRelationEndOperation(getEntity: EntityGetter, change: ChangeCollector, operation: ModifyRelationEndOperation): OperationResult {
  const oldRelationship = getEntity(operation.entityId) as SemanticModelRelationship | undefined;

  if (!oldRelationship) {
    return {
      success: false,
    };
  }

  const previousEnd = oldRelationship.ends[operation.endIndex];
  if (previousEnd === undefined) {
    return {
      success: false,
    };
  }

  const ends = [...oldRelationship.ends];
  ends[operation.endIndex] = { ...previousEnd, ...operation.end };

  change({ [operation.entityId]: { ...oldRelationship, ends } as SemanticModelRelationship }, []);
  return {
    success: true,
  };
}

function handleCreateGeneralizationOperation(
  getEntity: EntityGetter,
  change: ChangeCollector,
  operation: CreateGeneralizationOperation,
): OperationResult | CreatedEntityOperationResult {
  const id = operation.entity.id;

  if (getEntity(id)) {
    return {
      success: false,
    };
  }

  const generalization: SemanticModelGeneralization = {
    id,
    iri: operation.entity.iri ?? null,
    child: operation.entity.child ?? "",
    parent: operation.entity.parent ?? "",
    type: ["generalization"],
  };

  change({ [id]: generalization }, []);
  return {
    success: true,
    id,
  } satisfies CreatedEntityOperationResult;
}
