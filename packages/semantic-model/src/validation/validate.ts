import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import {
  getSemanticModelMainEntity, isSemanticModelClass, isSemanticModelGeneralization, isSemanticModelRelationship,
} from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { createNullAwareIriResolver } from "@dataspecer/utilities";
import { createValidationReporter, type ModelValidator, type ValidationResult } from "@dataspecer/validation";
import { indexSemanticEntities } from "./entities.ts";
import { validateGeneralizations } from "./generalizations.ts";
import { validateRelationship } from "./relationships.ts";

function publicIris(entity: Entity) {
  if (isSemanticModelClass(entity) || isSemanticModelGeneralization(entity)) return [{ property: "iri", iri: entity.iri }];
  if (isSemanticModelRelationship(entity)) {
    const ends = Array.isArray(entity.ends) ? entity.ends : [];
    return [
      { property: "iri", iri: entity.iri },
      ...ends.map((end, index) => ({ property: `ends[${index}].iri`, iri: end?.iri })),
    ];
  }
  return [];
}

/**
 * Check the selected models together, including public IRIs shared between vocabularies.
 */
export const validateSemanticModels: ModelValidator = (models, modelIdentifiers) => {
  const entities = indexSemanticEntities(models);
  const selected = new Set(modelIdentifiers);
  const results: EntityRecord<ValidationResult> = {};
  const byIri = new Map<string, { modelIdentifier: string; entityIdentifier: string; property: string }[]>();
  for (const modelIdentifier of selected) {
    const model = models[modelIdentifier];
    const resolveIri = createNullAwareIriResolver(getSemanticModelMainEntity(model)?.baseIri ?? null);
    const report = createValidationReporter(results, modelIdentifier);
    for (const entity of Object.values(model)) {
      if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
        validateRelationship(entity, id => model[id] ?? entities.get(id), report);
      }
      const seen = new Set<string>();
      for (const { iri, property } of publicIris(entity)) {
        const resolved = resolveIri(iri ?? null);
        if (resolved === null || seen.has(resolved)) continue;
        seen.add(resolved);
        const matching = byIri.get(resolved) ?? [];
        matching.push({ modelIdentifier, entityIdentifier: entity.id, property });
        byIri.set(resolved, matching);
      }
    }
  }

  for (const [iri, matching] of byIri) {
    if (matching.length < 2) continue;
    for (const subject of matching) {
      const report = createValidationReporter(results, subject.modelIdentifier);
      report("semantic.duplicate-iri", subject.entityIdentifier, {
        en: `Multiple entities use the public IRI ${iri}.`,
        cs: `Veřejné IRI ${iri} používá více entit.`,
      }, {
        property: subject.property,
        relatedEntities: matching.filter(other => other !== subject).map(({ modelIdentifier, entityIdentifier }) =>
          ({ modelIdentifier, entityIdentifier })),
      });
    }
  }
  validateGeneralizations(models, selected, entities, results);
  return results;
};
