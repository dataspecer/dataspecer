import type { Entity } from "@dataspecer/core/entity-model";
import { type SemanticModelRelationship, isSemanticModelClass } from "@dataspecer/core-v2/semantic-model/concepts";
import { isDataType } from "@dataspecer/core-v2/semantic-model/datatypes";
import { isSemanticModelClassProfile, type SemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { isValidCardinality, type createValidationReporter } from "@dataspecer/validation";
import { relationshipEnds } from "./entities.ts";

export function validateRelationship(
  entity: SemanticModelRelationship | SemanticModelRelationshipProfile,
  resolve: (id: string) => Entity | undefined,
  report: ReturnType<typeof createValidationReporter>,
) {
  const ends = relationshipEnds(entity);
  if (!ends) {
    report("semantic.relationship-end-count", entity.id, {
      en: "A relationship must have exactly two ends.",
      cs: "Vztah musí mít právě dva konce.",
    });
    return;
  }
  for (const property of ["domain", "range"] as const) {
    const { concept, cardinality } = ends[property];
    if (cardinality != null && !isValidCardinality(cardinality)) {
      report("semantic.invalid-cardinality", entity.id, {
        en: `The ${property} has invalid cardinality bounds.`,
        cs: `${property === "domain" ? "Definiční obor" : "Obor hodnot"} má neplatné meze kardinality.`,
      }, { property });
    }
    if (!concept) {
      report(`semantic.missing-${property}`, entity.id, {
        en: `The relationship has no ${property}.`,
        cs: `Vztahu chybí ${property === "domain" ? "definiční obor" : "obor hodnot"}.`,
      }, { property });
      continue;
    }
    const reference = { entityIdentifier: concept };
    if (isDataType(concept)) {
      if (property === "domain") {
        report("semantic.datatype-domain", entity.id, {
          en: `The domain is the datatype ${concept}. Choose a class.`,
          cs: `Definičním oborem je datový typ ${concept}. Vyberte třídu.`,
        }, { property, reference });
      }
      continue;
    }
    if (concept === "http://www.w3.org/2002/07/owl#Thing" || concept === "https://www.w3.org/2002/07/owl#Thing") continue;
    const target = resolve(concept);
    if (!target || !(isSemanticModelClass(target) || isSemanticModelClassProfile(target))) {
      report(`semantic.invalid-${property}`, entity.id, {
        en: `The ${property} refers to ${concept}, which is missing or is not a class.`,
        cs: `${property === "domain" ? "Definiční obor" : "Obor hodnot"} odkazuje na ${concept}, což není existující třída.`,
      }, { property, reference });
    }
  }
}
