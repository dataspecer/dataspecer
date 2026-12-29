import type { EntityRecord } from "@dataspecer/core/entity-model";
import { createValidationReporter, type ModelValidator, type ValidationResult } from "@dataspecer/validation";
import { isVisualDiagramNode, isVisualGroup, isVisualNode, isVisualProfileRelationship, isVisualRelationship } from "../concepts/index.ts";

/**
 * Supply semantic model IDs to scope property lookups in a mixed snapshot.
 */
export const validateVisualModels = ((models, modelIdentifiers, semanticModelIds = Object.keys(models)) => {
  const sources = new Set(semanticModelIds);
  const results: EntityRecord<ValidationResult> = {};
  for (const modelId of modelIdentifiers) {
    const diagram = models[modelId];
    const report = createValidationReporter(results, modelId);
    for (const entity of Object.values(diagram)) {
      if (isVisualNode(entity) || isVisualRelationship(entity) || isVisualProfileRelationship(entity)) {
        const [property, target] = isVisualNode(entity) ? ["representedEntity", entity.representedEntity]
          : isVisualRelationship(entity) ? ["representedRelationship", entity.representedRelationship]
          : ["entity", entity.entity];
        if (!sources.has(entity.model) || !models[entity.model]?.[target]) {
          report("visual.missing-representation", entity.id, {
            en: `The represented entity ${target} is missing from model ${entity.model}.`,
            cs: `Zobrazená entita ${target} v modelu ${entity.model} chybí.`,
          }, { property, reference: { modelIdentifier: entity.model, entityIdentifier: target } });
        }
      }
      if (isVisualNode(entity)) {
        for (const id of entity.content ?? []) {
          if (!semanticModelIds.some(modelId => models[modelId]?.[id])) {
            report("visual.missing-content", entity.id, {
              en: `The node displays a missing property ${id}.`,
              cs: `Uzel zobrazuje chybějící vlastnost ${id}.`,
            }, { property: "content", reference: { entityIdentifier: id } });
          }
        }
      }
      if (isVisualRelationship(entity) || isVisualProfileRelationship(entity)) {
        for (const property of ["visualSource", "visualTarget"] as const) {
          const id = entity[property];
          const node = diagram[id];
          if (!node || !(isVisualNode(node) || isVisualDiagramNode(node))) {
            report("visual.invalid-endpoint", entity.id, {
              en: `The edge's ${property === "visualSource" ? "source" : "target"} ${id} is not a node in this diagram.`,
              cs: `V diagramu chybí ${property === "visualSource" ? "počáteční" : "koncový"} uzel hrany ${id}.`,
            }, { property, reference: { modelIdentifier: modelId, entityIdentifier: id } });
          }
        }
      }
      if (isVisualGroup(entity)) {
        for (const id of entity.content ?? []) {
          if (!diagram[id]) {
            report("visual.missing-group-member", entity.id, {
              en: `Group member ${id} is missing from the diagram.`,
              cs: `V diagramu chybí člen skupiny ${id}.`,
            }, { property: "content", reference: { modelIdentifier: modelId, entityIdentifier: id } });
          }
        }
      }
      if (isVisualDiagramNode(entity) || isVisualNode(entity)) {
        const linked = isVisualDiagramNode(entity) ? [entity.representedVisualModel] : entity.visualModels ?? [];
        for (const id of linked) {
          if (!models[id]) {
            report("visual.missing-diagram", entity.id, {
              en: `The linked diagram ${id} is missing.`,
              cs: `Odkazovaný diagram ${id} chybí.`,
            }, {
              property: isVisualDiagramNode(entity) ? "representedVisualModel" : "visualModels",
              reference: { modelIdentifier: id },
            });
          }
        }
      }
    }
  }
  return results;
}) satisfies ModelValidator;
