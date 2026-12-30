import { createArrayPatches, createPatch, requiresEntityReplacement, type EntityChange } from "@dataspecer/core/entity-model";
import type { Operation } from "@dataspecer/core/operation";
import type { SemanticModelClass, SemanticModelGeneralization, SemanticModelRelationship } from "../concepts/index.ts";
import { isSemanticModelClass, isSemanticModelGeneralization, isSemanticModelRelationship } from "../concepts/index.ts";
import { createClass, createGeneralization, createRelationship, deleteEntity, modifyClass, modifyGeneralization, modifyRelation, modifyRelationEnd } from "./operations.ts";

export interface SemanticModelOperationsResult {
  operations: Operation[];
  remainingChanges: EntityChange[];
}

/**
 * Converts entity changes into semantic model operations, filtering out changes
 * not relevant to the semantic model (classes, relationships, generalizations).
 * Remaining changes are returned so another layer can handle them.
 *
 * Removing properties requires a generic operation that replaces the entity
 * or its array of relationship ends. These changes stay in remainingChanges.
 *
 * Operations are ordered to avoid acting on non-existing entities: create
 * classes → create relationships/generalizations → modify all → delete
 * relationships/generalizations → delete classes. Class/relationship replacements
 * delete the old entities before any creations.
 */
export function changesToSemanticModelOperations(changes: EntityChange[]): SemanticModelOperationsResult {
  const remainingChanges: EntityChange[] = [];

  /* For entities that are being replaced, we need to delete the old entity and create the new one */
  const deleteReplacedEntityOps: Operation[] = [];
  const createClassOps: Operation[] = [];
  const createRelGenOps: Operation[] = [];
  const modifyOps: Operation[] = [];
  const deleteRelGenOps: Operation[] = [];
  const deleteClassOps: Operation[] = [];

  for (let change of changes) {
    if (
      change.previous && change.next &&
      (
        (isSemanticModelClass(change.next) && !isSemanticModelClass(change.previous)) ||
        (isSemanticModelRelationship(change.next) && !isSemanticModelRelationship(change.previous)) ||
        (isSemanticModelGeneralization(change.next) && !isSemanticModelGeneralization(change.previous))
      )
    ) {
      console.warn(
        `Semantic entity "${change.previous.id}" changed type from "${change.previous.type}" to "${change.next.type}"; deleting and recreating it.`,
      );
      deleteReplacedEntityOps.push(deleteEntity(change.previous.id));
      change = { previous: null, next: change.next };
    }

    if (requiresEntityReplacement(change)) {
      remainingChanges.push(change);
      continue;
    }

    const entity = change.next ?? change.previous;

    if (isSemanticModelClass(entity)) {
      if (change.previous === null) {
        const { type: _, ...rest } = change.next as SemanticModelClass;
        createClassOps.push(createClass(rest));
      } else if (change.next === null) {
        deleteClassOps.push(deleteEntity(change.previous.id));
      } else {
        const patch = createPatch(change.previous as SemanticModelClass, change.next as SemanticModelClass, true);
        const { type: _, id: __, ...rest } = patch as Partial<SemanticModelClass>;
        if (Object.keys(rest).length > 0) {
          modifyOps.push(modifyClass(change.next.id, rest));
        }
      }
    } else if (isSemanticModelRelationship(entity)) {
      if (change.previous === null) {
        const { type: _, ...rest } = change.next as SemanticModelRelationship;
        createRelGenOps.push(createRelationship(rest));
      } else if (change.next === null) {
        deleteRelGenOps.push(deleteEntity(change.previous.id));
      } else {
        const previousRelationship = change.previous as SemanticModelRelationship;
        const nextRelationship = change.next as SemanticModelRelationship;
        const { type: _, id: __, ends, ...rest } = createPatch(previousRelationship, nextRelationship, true);
        const endPatches = ends === undefined ? [] : createArrayPatches(previousRelationship.ends, ends);
        if (endPatches === null) {
          remainingChanges.push(change);
          continue;
        }

        if (Object.keys(rest).length > 0) {
          modifyOps.push(modifyRelation(nextRelationship.id, rest));
        }
        for (const { index, patch } of endPatches) {
          modifyOps.push(modifyRelationEnd(nextRelationship.id, index, patch));
        }
      }
    } else if (isSemanticModelGeneralization(entity)) {
      if (change.previous === null) {
        const { type: _, id, ...rest } = change.next as SemanticModelGeneralization;
        const op = createGeneralization(rest);
        op.entity.id = id;
        createRelGenOps.push(op);
      } else if (change.next === null) {
        deleteRelGenOps.push(deleteEntity(change.previous.id));
      } else {
        const patch = createPatch(change.previous as SemanticModelGeneralization, change.next as SemanticModelGeneralization, true);
        const { type: _, id: __, ...rest } = patch as Partial<SemanticModelGeneralization>;
        if (Object.keys(rest).length > 0) {
          modifyOps.push(modifyGeneralization(change.next.id, rest));
        }
      }
    } else {
      remainingChanges.push(change);
    }
  }

  return {
    operations: [...deleteReplacedEntityOps, ...createClassOps, ...createRelGenOps, ...modifyOps, ...deleteRelGenOps, ...deleteClassOps],
    remainingChanges,
  };
}
