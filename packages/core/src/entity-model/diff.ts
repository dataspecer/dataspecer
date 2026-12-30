import { deepEqual } from "@dataspecer/utilities";
import type { Entity, EntityRecord } from "./entity.ts";
import type { EntityChange, EntityChangeCreated, EntityChangeUpdated } from "./observable.ts";
import { createRemoveEntityOperation, createSetEntityOperation, createUpdateEntityOperation, type RemoveEntityOperation, type SetEntityOperation, type UpdateEntityOperation } from "../operation/entity-operations.ts";

/**
 * Diffs two entity records and returns the changes between them.
 */
export function diffEntities(previous: EntityRecord, next: EntityRecord): EntityChange[] {
  const prevIds = new Set(Object.keys(previous));
  const nextIds = new Set(Object.keys(next));
  const changes: EntityChange[] = [];

  for (const newEntityId of [...nextIds.difference(prevIds)]) {
    changes.push({
      previous: null,
      next: next[newEntityId],
    });
  }

  for (const commonEntityId of [...prevIds.intersection(nextIds)]) {
    const prevEntity = previous[commonEntityId];
    const nextEntity = next[commonEntityId];
    if (!deepEqual(prevEntity, nextEntity)) {
      changes.push({
        previous: prevEntity,
        next: nextEntity,
      });
    }
  }

  for (const deletedEntityId of [...prevIds.difference(nextIds)]) {
    changes.push({
      previous: previous[deletedEntityId],
      next: null,
    });
  }

  return changes;
};

/**
 * Takes a list of entity changes and converts it to a list of base operations
 * that would perform the same change.
 */
export function changesToEntityOperations(
  changes: EntityChange[],
): (SetEntityOperation | UpdateEntityOperation | RemoveEntityOperation)[] {
  // We need to maintain correct order of operations: creations first, then
  // updates, then deletions. But even in this case, the creations should be
  // ordered in such a way that if an entity A references entity B, then B
  // should be created before A.

  const creations = changes.filter((change) => change.previous === null) as EntityChangeCreated[];
  const updates = changes.filter((change) => change.previous !== null && change.next !== null) as EntityChangeUpdated[];
  const deletions = changes.filter((change) => change.next === null);

  return [
    ...creations.map(change => createSetEntityOperation(change.next)),
    ...updates.map(change => {
      if (requiresEntityReplacement(change)) {
        return createSetEntityOperation(change.next);
      }
      return createUpdateEntityOperation(change.previous.id, createPatch(change.previous, change.next, true));
    }),
    ...deletions.map(change => createRemoveEntityOperation(change.previous.id)),
  ]
}

/**
 * Detects top-level deletions that a shallow update would lose on replay.
 * JSON omits undefined values, so a missing key and an undefined value both
 * remove the property from the snapshot. An explicit null survives as data.
 */
function hasRemovedProperties<T extends object>(previous: T, next: T): boolean {
  for (const key in previous) {
    if (Object.hasOwn(previous, key) && previous[key] !== undefined && (!Object.hasOwn(next, key) || next[key] === undefined)) {
      return true;
    }
  }
  return false;
}

/**
 * An update must replace the entity when it changes the immutable type or
 * removes a property that a serialized merge would leave in place.
 *
 * @todo This is a fix of a bad design decision. We should not use undefined as
 *  a valid value because there is no way to set the value to undefined via the
 *  API.
 */
export function requiresEntityReplacement({ previous, next }: EntityChange): boolean {
  return previous !== null && next !== null && (!deepEqual(previous.type, next.type) || hasRemovedProperties(previous, next));
}

/**
 * Creates shallow updates for individual array elements, such as relationship
 * ends. Returns null when the caller needs to replace the entire array.
 */
export function createArrayPatches<T extends object>(previous: readonly T[], next: readonly T[]): { index: number; patch: Partial<T> }[] | null {
  if (previous.length !== next.length) {
    return null;
  }
  const patches = [];
  for (const [index, item] of next.entries()) {
    const before = previous[index];
    if (before == null || item == null || hasRemovedProperties(before, item)) {
      return null;
    }
    const patch = createPatch(before, item, true);
    if (Object.keys(patch).length > 0) {
      patches.push({ index, patch });
    }
  }
  return patches;
}

/**
 * Creates a patch object so that `{...prev, ...patch}` would result in `next`.
 *
 * @param dangerouslySkipUndefined If set to true, the patch will not contain
 * properties that are undefined in `next`.
 */
export function createPatch<T extends object>(prev: T, next: T, dangerouslySkipUndefined?: boolean): Partial<T> {
  const patch: Partial<T> = {};

  for (const key in next) {
    if (!deepEqual(prev[key], next[key]) && (!dangerouslySkipUndefined || next[key] !== undefined)) {
      patch[key] = next[key];
    }
  }

  if (!dangerouslySkipUndefined) {
    for (const key in prev) {
      if (!(key in next)) {
        patch[key] = undefined as any;
      }
    }
  }

  return patch;
}
