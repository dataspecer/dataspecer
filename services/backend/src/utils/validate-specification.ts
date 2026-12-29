import { V1, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import { isSemanticModelClass, isSemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelClassProfile, isSemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import type { LanguageString } from "@dataspecer/core/core/core-resource";
import { DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmContainer, DataPsmOr, DataPsmSchema } from "@dataspecer/core/data-psm/model";
import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import { isPackageEntity, PROJECT_MODEL_ID, type ProjectModelEntity } from "@dataspecer/core/project-model";
import { buildModelHierarchy, isSpecificationHierarchyEntity, MODEL_HIERARCHY_ID } from "@dataspecer/model-hierarchy";
import { validateProfileModels } from "@dataspecer/profile-model/validation";
import { semanticModelIds, validateSemanticModels } from "@dataspecer/semantic-model/validation";
import { validateStructureModels } from "@dataspecer/structure-model/validation";
import type { ValidationResult } from "@dataspecer/validation";
import { validateVisualModels } from "@dataspecer/visual-model/validation";

/**
 * Validate local definitions with imported and reused models available for resolution.
 */
export function validateSpecification(
  packageId: ModelIdentifier,
  models: Record<ModelIdentifier, EntityRecord>,
): EntityRecord<ValidationResult> {
  const hierarchy = buildModelHierarchy(packageId, models);
  const specification = hierarchy[packageId];
  const project = models[PROJECT_MODEL_ID] as EntityRecord<ProjectModelEntity>;
  const pkg = project[packageId];
  if (!isSpecificationHierarchyEntity(specification) || !isPackageEntity(pkg)) {
    throw new Error(`Missing specification '${packageId}'.`);
  }
  const current = { ...models, [MODEL_HIERARCHY_ID]: hierarchy };
  const profiles = specification.applicationProfile === null ? [] : [specification.applicationProfile];
  /**
   * Structure and visual models are currently listed only in the project model.
   */
  const structures = pkg.subModels.filter(id => project[id]?.modelType === V1.PSM);
  const diagrams = pkg.subModels.filter(id => project[id]?.modelType === VISUAL_MODEL);
  const results = {
    ...validateSemanticModels(current, [...specification.vocabularies, ...profiles]),
    ...validateProfileModels(current, profiles),
    ...validateStructureModels(current, structures),
    ...validateVisualModels(current, diagrams, semanticModelIds(current)),
  };
  for (const result of Object.values(results)) {
    if (result.modelIdentifier && result.entityIdentifier) {
      const entity = models[result.modelIdentifier]?.[result.entityIdentifier];
      if (entity) result.entityLabel = getEntityLabel(entity);
    }
  }
  return results;
}

function getEntityLabel(entity: Entity): LanguageString | undefined {
  if (isSemanticModelClass(entity) || isSemanticModelClassProfile(entity)) return entity.name ?? undefined;
  if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
    const end = entity.ends?.find(end => end?.name && Object.keys(end.name).length);
    return end?.name ?? (isSemanticModelRelationship(entity) ? entity.name : undefined);
  }
  const resource = { ...entity, types: entity.type };
  if (DataPsmClass.is(resource) || DataPsmAttribute.is(resource) || DataPsmAssociationEnd.is(resource)
    || DataPsmContainer.is(resource) || DataPsmOr.is(resource) || DataPsmSchema.is(resource)) {
    if (resource.dataPsmHumanLabel && Object.keys(resource.dataPsmHumanLabel).length) return resource.dataPsmHumanLabel;
    if (resource.dataPsmTechnicalLabel) return { en: resource.dataPsmTechnicalLabel };
  }
}
