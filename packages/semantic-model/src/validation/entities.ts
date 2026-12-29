import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import { isSemanticModelClass, isSemanticModelRelationship, type SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelClassProfile, isSemanticModelRelationshipProfile, type SemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { isDataType } from "@dataspecer/core-v2/semantic-model/datatypes";
import { isApplicationProfileHierarchyEntity, isVocabularyHierarchyEntity, requireModelHierarchy } from "@dataspecer/model-hierarchy";

export function semanticModelIds(models: Record<ModelIdentifier, EntityRecord>) {
  const hierarchy = requireModelHierarchy(models);
  return Object.values(hierarchy)
    .filter(model => isVocabularyHierarchyEntity(model) || isApplicationProfileHierarchyEntity(model))
    .map(model => model.id);
}

/**
 * Resolve references against the raw vocabulary and profile entities in the hierarchy.
 */
export function indexSemanticEntities(models: Record<ModelIdentifier, EntityRecord>) {
  const entities = new Map<string, Entity>();
  for (const id of semanticModelIds(models)) {
    for (const entity of Object.values(models[id] ?? {})) {
      entities.set(entity.id, entity);
    }
  }
  return entities;
}

export function relationshipEnds(relationship: SemanticModelRelationship | SemanticModelRelationshipProfile) {
  if (!Array.isArray(relationship.ends) || relationship.ends.length !== 2) return null;
  const [first, second] = relationship.ends;
  if (!first || !second) return null;
  return first.iri != null ? { domain: second, range: first } : { domain: first, range: second };
}

export function semanticEntityKind(entity: Entity) {
  if (isSemanticModelClass(entity) || isSemanticModelClassProfile(entity)) return "class";
  if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
    const concept = relationshipEnds(entity)?.range.concept;
    if (concept) return isDataType(concept) ? "attribute" : "association";
  }
  return undefined;
}
