import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import { isSemanticModelGeneralization } from "@dataspecer/core-v2/semantic-model/concepts";
import { createValidationReporter, hasPath, type ValidationResult, type ValidationResultForConflict } from "@dataspecer/validation";
import { semanticEntityKind, semanticModelIds } from "./entities.ts";

export function validateGeneralizations(
  models: Record<string, EntityRecord>,
  selected: Set<string>,
  entities: Map<string, Entity>,
  results: EntityRecord<ValidationResult>,
) {
  const edges = new Map<Entity, Map<Entity, ValidationResultForConflict["relatedEntities"]>>();
  const modelIds = new Set([...selected, ...semanticModelIds(models)]);

  for (const modelId of modelIds) {
    const model = models[modelId] ?? {};
    const report = createValidationReporter(results, modelId);
    for (const entity of Object.values(model)) {
      if (!isSemanticModelGeneralization(entity)) continue;
      const child = model[entity.child] ?? entities.get(entity.child);
      const parent = model[entity.parent] ?? entities.get(entity.parent);
      if (!child || !parent) {
        if (selected.has(modelId)) {
          for (const property of ["child", "parent"] as const) {
            if (property === "child" ? child : parent) continue;
            report("semantic.missing-generalization-end", entity.id, {
              en: `The generalization refers to a missing ${property} ${entity[property]}.`,
              cs: `V generalizaci chybí ${property === "child" ? "potomek" : "rodič"} ${entity[property]}.`,
            }, { property, reference: { entityIdentifier: entity[property] } });
          }
        }
        continue;
      }
      const kind = semanticEntityKind(child);
      if (!kind || kind !== semanticEntityKind(parent)) {
        if (selected.has(modelId)) {
          report("semantic.incompatible-generalization", entity.id, {
            en: `The child ${child.id} and parent ${parent.id} must both be classes, both attributes or both associations.`,
            cs: `Potomek ${child.id} a rodič ${parent.id} musí být oba třídami, atributy nebo asociacemi.`,
          });
        }
        continue;
      }
      const parents = edges.get(child) ?? new Map<Entity, ValidationResultForConflict["relatedEntities"]>();
      const links = parents.get(parent) ?? [];
      links.push({ modelIdentifier: modelId, entityIdentifier: entity.id });
      parents.set(parent, links);
      edges.set(child, parents);
    }
  }

  const parentsOf = (entity: Entity) => edges.get(entity)?.keys() ?? [];
  for (const [child, parents] of edges) {
    for (const [parent, links] of parents) {
      const targets = links.filter(link => selected.has(link.modelIdentifier));
      if (!targets.length) continue;
      const cyclic = hasPath(parent, child, parentsOf);
      const redundant = !cyclic && [...parents.keys()].some(other =>
        other !== parent && hasPath(other, parent, node => node === child ? [] : parentsOf(node)));
      for (const link of targets) {
        const report = createValidationReporter(results, link.modelIdentifier);
        if (links.length > 1) {
          report("semantic.duplicate-generalization", link.entityIdentifier, {
            en: `Multiple generalizations connect ${child.id} to ${parent.id}.`,
            cs: `Entity ${child.id} a ${parent.id} spojuje více stejných generalizací.`,
          }, { relatedEntities: links.filter(other => other !== link) });
        }
        if (cyclic) {
          report("semantic.generalization-cycle", link.entityIdentifier, {
            en: `The generalization from ${child.id} to ${parent.id} creates an inheritance cycle.`,
            cs: `Generalizace z ${child.id} na ${parent.id} vytváří cyklus dědičnosti.`,
          });
        } else if (redundant) {
          report("semantic.redundant-generalization", link.entityIdentifier, {
            en: `${child.id} already inherits from ${parent.id} through another parent.`,
            cs: `${child.id} již dědí z ${parent.id} přes jiného rodiče.`,
          }, { severity: "warning" });
        }
      }
    }
  }
}
