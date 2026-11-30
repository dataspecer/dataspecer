import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import type { Operation } from "@dataspecer/core/operation";
import { applyOperationsToSemanticModel } from "@dataspecer/core-v2/semantic-model";
import { isSemanticModelClassProfile, isSemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";

export interface ApplicationProfileEditingOptions {
  /** Allows adding profiles of source entities. */
  canAddEntities?: boolean;
  /** Allows modifying the application profile. */
  canModify?: boolean;
  /** Allows multiple profiles of the same immediate source class or relationship. */
  canAddDuplicateProfiles?: boolean;
}

/**
 * Checks editor policy against raw model state, independently of its read projection.
 * Uses the semantic operation executor so validation follows the same transitions
 * as dispatch, including changes made earlier in the batch. Does not mutate the input.
 */
export function validateApplicationProfileOperations(
  entities: EntityRecord,
  operations: Operation[],
  options: ApplicationProfileEditingOptions,
): void {
  if (!operations.length) return;
  if (!(options.canModify ?? true)) {
    throw new Error("Modifying entities is not allowed to this application profile.");
  }

  const draft = { ...entities };
  for (const operation of operations) {
    const { changes } = applyOperationsToSemanticModel(draft, [operation]);
    for (const { previous, next } of changes) {
      if (!next) continue;
      const isProfile = isSemanticModelClassProfile(next) || isSemanticModelRelationshipProfile(next);
      if (isProfile && !previous && !(options.canAddEntities ?? true)) {
        throw new Error("Adding entities is not allowed to this application profile.");
      }
      const previousSources = getProfiledEntityIds(previous);
      for (const sourceId of getProfiledEntityIds(next)) {
        if (previousSources.includes(sourceId)) continue;
        if (draft[sourceId]) {
          throw new Error("Profiling an entity in the same application profile is not allowed.");
        }
        if (!(options.canAddDuplicateProfiles ?? true) && Object.values(draft).some(
          entity => entity.id !== next.id && getProfiledEntityIds(entity).includes(sourceId),
        )) {
          throw new Error("A profile of this source entity already exists in this application profile.");
        }
      }
    }
  }
}

export function getProfiledEntityIds(entity: Entity | null | undefined): string[] {
  if (!entity) return [];
  if (isSemanticModelClassProfile(entity)) return entity.profiling ?? [];
  if (isSemanticModelRelationshipProfile(entity)) return entity.ends?.flatMap(end => end.profiling ?? []) ?? [];
  return [];
}
