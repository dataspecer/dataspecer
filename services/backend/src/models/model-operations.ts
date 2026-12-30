import { changesToEntityOperations, diffEntities, type Entity, type EntityChange, type EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import {
  isRemoveEntityOperation,
  isSetEntityOperation,
  isUndoOperation,
  isUpdateEntityOperation,
  isVersionOperation,
  resolveCancelledTransactions,
  type Operation,
  type OperationInModel,
  type Transaction,
  type UndoOperation,
} from "@dataspecer/core/operation";
import {
  applyOperationsToVirtualProjectModel,
  createCreateModelOperation,
  createCreateProjectOperation,
  createRemoveModelOperation,
  isCreateModelOperation,
  isCreateProjectOperation,
  isPackageEntity,
  isRemoveModelOperation,
  type ProjectModelEntity,
} from "@dataspecer/core/project-model";
import { PROJECT_MODEL_ID, splitModelId } from "./model-id.ts";
import { applyModelTypeOperation, modelTypeChangesToOperations, NAMED_BLOB_STORE_TYPE } from "./model-types.ts";
import type { TransactionEvents } from "./transaction-model.ts";

/**
 * Converts entity changes of one model to its up/down transaction events: the
 * state of each changed entity after the change (up, null = removed) and
 * before the change (down, null = did not exist yet), keyed by entity id.
 */
export function entityChangesToEvents(changes: EntityChange[]): { up: Record<string, Entity | null>; down: Record<string, Entity | null> } {
  const up: Record<string, Entity | null> = {};
  const down: Record<string, Entity | null> = {};
  for (const change of changes) {
    const id = (change.next ?? change.previous)!.id;
    up[id] = change.next;
    down[id] = change.previous;
  }
  return { up, down };
}

/**
 * Diffs two states of a model of the given type and returns operations that
 * would transform the previous state into the next one, tagged with the id of
 * the model they belong to. Changes the model type has no richer operations
 * for are expressed as generic entity operations.
 */
export function diffModelEntitiesToOperations(modelId: string, modelType: string, previous: EntityRecord, next: EntityRecord): OperationInModel[] {
  const changes = diffEntities(previous, next);
  const { operations, remainingChanges } = modelTypeChangesToOperations(modelType, changes);
  return [...operations, ...changesToEntityOperations(remainingChanges)].map((operation) => ({ modelId, operation }));
}

/**
 * Diffs two snapshots of model states (model id to entities) and converts the
 * differences into operations, tagged with the id of the model they belong to.
 * The type of each model is resolved from its project model entity so that the
 * diff can generate model type specific operations; models without one (the
 * virtual project model itself, named blob stores) fall back to the generic
 * entity operations. New resources are created before their content is
 * populated, with parent packages preceding their children. Removed resources
 * are deleted after the surviving models have been updated. Use generic
 * entity operations when exact entity IDs must survive replay, as some
 * model-specific operations allocate their own IDs (e.g. visual views).
 */
export function diffModelStates(
  previous: Record<string, EntityRecord>,
  next: Record<string, EntityRecord>,
  options: { useGenericOperations?: boolean } = {},
): OperationInModel[] {
  const modelIds = new Set([...Object.keys(previous), ...Object.keys(next)]);
  const operations: OperationInModel[] = [];
  let projectEntities = previous[PROJECT_MODEL_ID] ?? {};
  const nextProjectEntities = next[PROJECT_MODEL_ID] ?? {};
  const parentIds = new Map<string, string>();
  for (const entity of Object.values(nextProjectEntities)) {
    if (isPackageEntity(entity)) {
      for (const childId of entity.subModels) {
        if (!entity.reusedProjects.includes(childId)) {
          parentIds.set(childId, entity.id);
        }
      }
    }
  }

  const pending = new Set(Object.keys(nextProjectEntities).filter((id) => !projectEntities[id]));
  while (pending.size > 0) {
    const pendingCount = pending.size;
    for (const modelId of pending) {
      const entity = nextProjectEntities[modelId] as ProjectModelEntity;
      const parentId = parentIds.get(modelId);
      if (parentId !== undefined && !projectEntities[parentId]) {
        continue;
      }
      if (parentId === undefined && !(isPackageEntity(entity) && entity.projectId === modelId)) {
        throw new Error(`Cannot create model "${modelId}" without its parent package.`);
      }
      const operation = parentId === undefined
        ? createCreateProjectOperation(modelId)
        : createCreateModelOperation(parentId, entity.modelType, modelId);
      operation.label = entity.label;
      operation.description = entity.description;
      operations.push({ modelId: PROJECT_MODEL_ID, operation });
      projectEntities = applyOperationsToModelEntities(PROJECT_MODEL_ID, "", projectEntities, [operation]);
      pending.delete(modelId);
    }
    if (pending.size === pendingCount) {
      throw new Error("Cannot create models with missing or cyclic parent packages.");
    }
  }

  const removedModelIds = new Set(Object.keys(previous[PROJECT_MODEL_ID] ?? {}).filter((id) => !nextProjectEntities[id]));
  const removedChildren = new Set<string>();
  for (const modelId of removedModelIds) {
    const entity = projectEntities[modelId];
    if (isPackageEntity(entity)) {
      for (const childId of entity.subModels) {
        if (!entity.reusedProjects.includes(childId)) {
          removedChildren.add(childId);
        }
      }
    }
  }
  const removals: OperationInModel[] = [];
  for (const modelId of removedModelIds) {
    // Removing a package already removes all of its owned descendants.
    if (removedChildren.has(modelId)) {
      continue;
    }
    const operation = createRemoveModelOperation(modelId);
    removals.push({ modelId: PROJECT_MODEL_ID, operation });
    projectEntities = applyOperationsToModelEntities(PROJECT_MODEL_ID, "", projectEntities, [operation]);
  }

  for (const modelId of modelIds) {
    if (removedModelIds.has(splitModelId(modelId).iri)) {
      continue;
    }
    // Structural operations account for model creation/removal and parent
    // links. Only the remaining project metadata needs entity operations.
    const projectEntity = (next[PROJECT_MODEL_ID]?.[modelId] ?? previous[PROJECT_MODEL_ID]?.[modelId]) as ProjectModelEntity | undefined;
    const previousEntities = modelId === PROJECT_MODEL_ID ? projectEntities : previous[modelId] ?? {};
    const nextEntities = next[modelId] ?? {};
    if (options.useGenericOperations) {
      operations.push(...changesToEntityOperations(diffEntities(previousEntities, nextEntities)).map(operation => ({ modelId, operation })));
    } else {
      operations.push(...diffModelEntitiesToOperations(modelId, projectEntity?.modelType ?? NAMED_BLOB_STORE_TYPE, previousEntities, nextEntities));
    }
  }

  return [...operations, ...removals];
}

/**
 * Applies operations to entities of a model of the given type and returns the
 * new state. The input entities are not modified.
 *
 * The generic set/update/remove entity operations are accepted by all model
 * types; other operations are dispatched to the executor of the given model
 * type. The virtual project model has no stored type and is recognized by its
 * id instead. Operations that cannot be executed are ignored, as required by
 * the {@link Operation} contract.
 *
 * For the project model this only updates the projection of the project
 * structure; creating and removing the backing resources is the caller's
 * responsibility.
 */
export function applyOperationsToModelEntities(modelId: string, modelType: string, entities: EntityRecord, operations: Operation[]): EntityRecord {
  const working = { ...entities };

  for (const operation of operations) {
    if (isSetEntityOperation(operation)) {
      working[operation.entity.id] = operation.entity;
    } else if (isUpdateEntityOperation(operation)) {
      const entity = working[operation.entityId];
      // If entity does not exist, do nothing
      if (entity) {
        working[operation.entityId] = { ...entity, ...operation.update };
      }
    } else if (isRemoveEntityOperation(operation)) {
      delete working[operation.entityId];
    } else if (modelId === PROJECT_MODEL_ID) {
      applyOperationsToVirtualProjectModel(working as EntityRecord<ProjectModelEntity>, [operation]);
    } else {
      applyModelTypeOperation(modelId, modelType, working, operation);
    }
  }

  return working;
}

/**
 * Splits the operations of a transaction into the groups they are applied in:
 * the project model creates its models first, then every other model's
 * operations follow in the order the models appear, and the project model
 * removes its models last.
 *
 * Undo operations are returned separately, as they cancel a whole transaction
 * and are therefore interpreted against the history rather than against a
 * single model, see {@link applyUndoOperationsToModels}.
 */
export function groupTransactionOperations(operations: OperationInModel[]): { undoOperations: UndoOperation[]; groups: [ModelIdentifier, Operation[]][] } {
  const undoOperations: UndoOperation[] = [];
  const creations: Operation[] = [];
  const removals: Operation[] = [];
  const operationsByModel = new Map<ModelIdentifier, Operation[]>();

  for (const { modelId, operation } of operations) {
    if (isVersionOperation(operation)) {
      // The marker is recorded in history without loading or rewriting a model.
      continue;
    }
    if (isUndoOperation(operation)) {
      undoOperations.push(operation);
      continue;
    }
    if (modelId === PROJECT_MODEL_ID) {
      if (isCreateProjectOperation(operation) || isCreateModelOperation(operation)) {
        creations.push(operation);
        continue;
      }
      if (isRemoveModelOperation(operation)) {
        removals.push(operation);
        continue;
      }
    }
    if (!operationsByModel.has(modelId)) {
      operationsByModel.set(modelId, []);
    }
    operationsByModel.get(modelId)!.push(operation);
  }

  const groups: [ModelIdentifier, Operation[]][] = [[PROJECT_MODEL_ID, creations], ...operationsByModel, [PROJECT_MODEL_ID, removals]];
  return { undoOperations, groups: groups.filter(([, group]) => group.length > 0) };
}

/**
 * One transaction of the history, as needed to interpret an undo operation.
 * See {@link applyUndoOperationsToModels}.
 */
export interface UndoHistoryTransaction {
  /** Client-generated transaction id. */
  clientId: string;
  /** Operations of the transaction, in order. */
  operations: OperationInModel[];
  /**
   * Entity states before the transaction, per model. Null when the
   * transaction's events were not recorded at all.
   */
  downEvents: TransactionEvents | null;
}

/**
 * Resolves all undo operations of a transaction together. Each cancellation
 * affects every model the target transaction touched, including the project
 * model. Replaying separately would let one undo reapply another's target.
 *
 * Supply history oldest first, up to the transaction reflected in the current
 * state. Applying down events in reverse order restores the state before the
 * earliest affected transaction. Replay then skips cancelled transactions
 * and undo operations, whose effect {@link resolveCancelledTransactions}
 * already accounts for. The project structure at each step of the replay
 * determines the type of each model, including newly restored models.
 *
 * `loadModelEntities` provides the current state of a model, an empty record
 * for models that do not exist (anymore). It is called for every model the
 * undo may change, including the project model.
 *
 * Returns the new state of all those models. The project model state is the
 * new structure of the project, which the caller is expected to reconcile with
 * the actual resources. Targets outside the history that can be rewound are
 * ignored. Returns null if none of the targets can be reached.
 */
export async function applyUndoOperationsToModels(
  undoOperations: readonly UndoOperation[],
  history: UndoHistoryTransaction[],
  loadModelEntities: (modelId: ModelIdentifier) => Promise<EntityRecord>,
): Promise<Record<ModelIdentifier, EntityRecord> | null> {
  // Missing events prevent rewinding past that transaction. Later edits
  // still have their full history, even after an unsuccessful undo.
  const start = history.findLastIndex(transaction => transaction.downEvents === null && transaction.operations.length > 0) + 1;
  const indexByClientId = new Map<string, number>();
  for (let index = start; index < history.length; index++) {
    indexByClientId.set(history[index]!.clientId, index);
  }

  const targets = undoOperations.map(operation => operation.cancelTransactionId);
  let earliestIndex = history.length;
  for (const id of targets) {
    earliestIndex = Math.min(earliestIndex, indexByClientId.get(id) ?? history.length);
  }
  if (earliestIndex === history.length) {
    return null;
  }

  // Rewinding an undo also rewinds its effect. Include its target in the
  // replay, following chains of undo and redo as the interval expands.
  for (let index = history.length - 1; index >= earliestIndex; index--) {
    for (const { operation } of history[index]!.operations) {
      if (isUndoOperation(operation)) {
        earliestIndex = Math.min(earliestIndex, indexByClientId.get(operation.cancelTransactionId) ?? history.length);
      }
    }
  }

  const cancelled = resolveCancelledTransactions(
    history.slice(earliestIndex).map((transaction): Transaction => ({ id: transaction.clientId, operations: transaction.operations })),
    targets,
  );

  // Models the rewind and the replay touch. The project model is always
  // included, as it resolves the type of all the others.
  const modelIds = new Set<ModelIdentifier>([PROJECT_MODEL_ID]);
  for (let index = earliestIndex; index < history.length; index++) {
    Object.keys(history[index]!.downEvents ?? {}).forEach((modelId) => modelIds.add(modelId));
    history[index]!.operations.forEach(({ modelId }) => modelIds.add(modelId));
  }

  const states: Record<ModelIdentifier, EntityRecord> = {};
  for (const modelId of modelIds) {
    states[modelId] = { ...(await loadModelEntities(modelId)) };
  }

  // Rewind to the state before the earliest affected transaction.
  for (let index = history.length - 1; index >= earliestIndex; index--) {
    for (const [modelId, events] of Object.entries(history[index]!.downEvents ?? {})) {
      const working = (states[modelId] ??= {});
      for (const [entityId, entity] of Object.entries(events)) {
        if (entity === null) {
          delete working[entityId];
        } else {
          working[entityId] = entity;
        }
      }
    }
  }

  // Replay the effective operations on top of it.
  for (let index = earliestIndex; index < history.length; index++) {
    if (cancelled.has(history[index]!.clientId)) {
      continue;
    }
    for (const [modelId, operations] of groupTransactionOperations(history[index]!.operations).groups) {
      const modelType = (states[PROJECT_MODEL_ID]?.[modelId] as ProjectModelEntity | undefined)?.modelType ?? NAMED_BLOB_STORE_TYPE;
      const previousProjectEntities = states[PROJECT_MODEL_ID];
      states[modelId] = applyOperationsToModelEntities(modelId, modelType, states[modelId] ?? {}, operations);
      if (modelId === PROJECT_MODEL_ID) {
        clearRemovedModels(states, previousProjectEntities ?? {}, states[PROJECT_MODEL_ID]!);
      }
    }
  }

  return states;
}

/**
 * Empties the state of every model that the project structure no longer
 * contains, mirroring that the content of a model is deleted together with it.
 * Covers the named stores of the model as well.
 */
function clearRemovedModels(states: Record<ModelIdentifier, EntityRecord>, previousProjectEntities: EntityRecord, nextProjectEntities: EntityRecord): void {
  for (const modelId of Object.keys(previousProjectEntities)) {
    if (nextProjectEntities[modelId] !== undefined) {
      continue;
    }
    for (const stateModelId of Object.keys(states)) {
      if (splitModelId(stateModelId).iri === modelId) {
        states[stateModelId] = {};
      }
    }
  }
}
