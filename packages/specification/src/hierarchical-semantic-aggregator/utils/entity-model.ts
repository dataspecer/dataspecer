import type { Entity, EntityChange, EntityRecord } from "@dataspecer/core/entity-model";
import type { Operation } from "@dataspecer/core/operation";
import { getSemanticModelMainEntity, isMainSemanticModelEntity } from "@dataspecer/core-v2/semantic-model/concepts";

/**
 * Connection to a semantic model's entities, changes, and operations.
 * The aggregator uses this connection to follow the model as it evolves and
 * request the changes needed when a user selects concepts for a structure.
 */
export interface EntityModel {
  getEntities(): EntityRecord;
  subscribeToChanges(callback: (changes: EntityChange[]) => void): void;
  /** Editor selection requires the resulting entities and notifications before returning. */
  executeOperation(operation: Operation): void;
}

/**
 * Entities of a semantic model contain, besides the regular semantic entities,
 * exactly one special entity of type {@link LOCAL_SEMANTIC_MODEL} that
 * describes the model itself, for example its alias and base IRI. As this is a
 * regular entity, it can change like any other entity, therefore it must always
 * be read from the current entities instead of being cached somewhere.
 */
/**
 * Id of the model is the id of its main entity.
 */
export function getModelId(entities: EntityRecord): string | null {
  return getSemanticModelMainEntity(entities)?.id ?? null;
}

export function getModelBaseIri(entities: EntityRecord): string {
  const baseIri = getSemanticModelMainEntity(entities)?.baseIri;
  return typeof baseIri === "string" ? baseIri : "";
}

/**
 * Collapses an ordered batch to its final changes, ignoring model metadata.
 * An identifier appears in only one output, even if it was deleted and recreated.
 */
export function splitEntityChanges(changes: EntityChange[]): [updated: EntityRecord, removed: string[]] {
  const updated: EntityRecord = {};
  const removed = new Set<string>();
  for (const change of changes) {
    if (change.next) {
      if (!isMainSemanticModelEntity(change.next)) {
        updated[change.next.id] = change.next;
        removed.delete(change.next.id);
      }
    } else if (change.previous && !isMainSemanticModelEntity(change.previous)) {
      delete updated[change.previous.id];
      removed.add(change.previous.id);
    }
  }
  return [updated, [...removed]];
}
