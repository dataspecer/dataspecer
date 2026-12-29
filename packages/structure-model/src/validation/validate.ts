import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import {
  DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmClassReference, DataPsmContainer,
  DataPsmExternalRoot, DataPsmInclude, DataPsmOr, DataPsmSchema,
} from "@dataspecer/core/data-psm/model";
import { indexSemanticEntities, semanticEntityKind } from "@dataspecer/semantic-model/validation";
import { createValidationReporter, isValidCardinality, type ModelValidator, type ValidationResultForModel } from "@dataspecer/validation";
import { buildStructureParentMap } from "./structure-parent-map.ts";
import { STRUCTURE_VALIDATION_RESULT, type StructureModelValidationResult } from "./validation-result.ts";

function getParentPath(model: EntityRecord, parents: ReadonlyMap<string, string | null>, entityId?: string) {
  const path: string[] = [];
  let parent = entityId === undefined ? null : parents.get(entityId);
  while (parent != null) {
    const entity = model[parent]!;
    const label = "dataPsmTechnicalLabel" in entity ? entity.dataPsmTechnicalLabel : null;
    if (typeof label === "string" && label) path.push(label);
    parent = parents.get(parent);
  }
  return path.reverse();
}

function isSchemaRoot(model: EntityRecord | undefined, target: string) {
  return model?.[target] && Object.values(model).some(entity => {
    const resource = { ...entity, types: entity.type };
    return DataPsmSchema.is(resource) && resource.dataPsmRoots.includes(target);
  });
}

function validateInterpretation(
  entity: Entity, id: string, property: string, semanticEntities: Map<string, Entity>,
  report: ReturnType<typeof createValidationReporter>,
) {
  const target = semanticEntities.get(id);
  const link = { property, reference: { entityIdentifier: id } };
  if (!target) {
    report("structure.missing-interpretation", entity.id, {
      en: `The interpretation refers to missing semantic entity ${id}.`,
      cs: `Interpretace odkazuje na chybějící sémantickou entitu ${id}.`,
    }, link);
    return;
  }
  const resource = { ...entity, types: entity.type };
  const kind = semanticEntityKind(target);
  if (!kind || ((DataPsmClass.is(resource) || DataPsmExternalRoot.is(resource)) && kind !== "class") ||
      ((DataPsmAssociationEnd.is(resource) || DataPsmAttribute.is(resource)) && kind === "class")) {
    report("structure.invalid-interpretation", entity.id, {
      en: `The type of semantic entity ${id} is incompatible with this structure element.`,
      cs: `Typ sémantické entity ${id} není kompatibilní s tímto prvkem struktury.`,
    }, link);
  }
}

export const validateStructureModels: ModelValidator<StructureModelValidationResult> = (models, modelIdentifiers) => {
  const semanticEntities = indexSemanticEntities(models);
  const results: EntityRecord<StructureModelValidationResult> = {};
  for (const modelId of modelIdentifiers) {
    const findings: EntityRecord<ValidationResultForModel> = {};
    const report = createValidationReporter(findings, modelId);
    const model = models[modelId]!;
    const { parents, brokenReferences } = buildStructureParentMap(model);
    for (const { kind, source, property, target } of brokenReferences) {
      const link = { property, reference: { modelIdentifier: modelId, entityIdentifier: target } };
      if (kind === "missing") {
        report("structure.missing-reference", source, {
          en: `The structure refers to missing element ${target}.`,
          cs: `Struktura odkazuje na chybějící prvek ${target}.`,
        }, link);
      } else {
        report("structure.unsupported-reference", source, {
          en: `The referenced element ${target} has an unsupported type.`,
          cs: `Odkazovaný prvek ${target} má nepodporovaný typ.`,
        }, link);
      }
    }
    if (!parents.size) {
      report("structure.missing-schema", undefined, {
        en: "The structure model has no schema.",
        cs: "Strukturní model nemá schéma.",
      });
    }
    for (const id of parents.keys()) {
      const entity = model[id]!;
      const resource = { ...entity, types: entity.type };
      if ("dataPsmInterpretation" in entity && typeof entity.dataPsmInterpretation === "string") {
        validateInterpretation(entity, entity.dataPsmInterpretation, "dataPsmInterpretation", semanticEntities, report);
      }
      if (DataPsmExternalRoot.is(resource)) {
        for (const target of resource.dataPsmTypes) {
          validateInterpretation(entity, target, "dataPsmTypes", semanticEntities, report);
        }
      }
      if (DataPsmClassReference.is(resource)) {
        const { dataPsmSpecification: schema, dataPsmClass: target } = resource;
        if (!schema || !target || !isSchemaRoot(models[schema], target)) {
          report("structure.invalid-class-reference", entity.id, {
            en: `The class reference must point to an existing root of the referenced schema.`,
            cs: `Odkaz na třídu musí ukazovat na existující kořen odkazovaného schématu.`,
          }, schema && target ? { property: "dataPsmClass", reference: { modelIdentifier: schema, entityIdentifier: target } } : {});
        }
      }
      if (DataPsmAssociationEnd.is(resource) && !resource.dataPsmPart) {
        report("structure.missing-association-target", entity.id, {
          en: "The association has no target.",
          cs: "Asociaci chybí cíl.",
        });
      }
      if (DataPsmInclude.is(resource) && !resource.dataPsmIncludes) {
        report("structure.missing-include", entity.id, {
          en: "Select a class to include.",
          cs: "Vyberte třídu k zahrnutí.",
        });
      }
      if (DataPsmOr.is(resource) && !resource.dataPsmChoices.length) {
        report("structure.empty-choice", entity.id, {
          en: "The choice has no alternatives.",
          cs: "Výběr nemá žádné možnosti.",
        });
      }
      if (DataPsmSchema.is(resource) || DataPsmAssociationEnd.is(resource) || DataPsmAttribute.is(resource) || DataPsmContainer.is(resource)) {
        const bounds = resource.dataPsmCardinality;
        if (bounds != null && !isValidCardinality(bounds)) {
          report("structure.invalid-cardinality", entity.id, {
            en: "Cardinality bounds must be non-negative integers. The maximum must be unbounded or at least the minimum.",
            cs: "Meze kardinality musí být nezáporná celá čísla. Minimum nesmí překročit maximum, které může být neomezené.",
          }, { property: "dataPsmCardinality" });
        }
      }
    }
    for (const finding of Object.values(findings)) {
      results[finding.id] = {
        ...finding,
        type: ["validation-result", STRUCTURE_VALIDATION_RESULT],
        entityPath: getParentPath(model, parents, finding.entityIdentifier),
      };
    }
  }
  return results;
};
