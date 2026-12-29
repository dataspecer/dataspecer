import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import {
  DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmClassReference,
  DataPsmContainer, DataPsmExternalRoot, DataPsmInclude, DataPsmOr, DataPsmSchema,
} from "@dataspecer/core/data-psm/model";

type StructureReference = { source: string; property: string; target: string };

function localReferences(entity: Entity, model: EntityRecord): Record<string, string[]> | undefined {
  const resource = { ...entity, types: entity.type };
  const references: Record<string, string[]> = {};
  if (DataPsmClass.is(resource)) {
    references.dataPsmParts = resource.dataPsmParts;
    references.dataPsmExtends = resource.dataPsmExtends ?? [];
  } else if (DataPsmContainer.is(resource)) {
    references.dataPsmParts = resource.dataPsmParts;
  } else if (DataPsmAssociationEnd.is(resource)) {
    if (resource.dataPsmPart) references.dataPsmPart = [resource.dataPsmPart];
  } else if (DataPsmInclude.is(resource)) {
    if (resource.dataPsmIncludes) references.dataPsmIncludes = [resource.dataPsmIncludes];
  } else if (DataPsmOr.is(resource)) {
    references.dataPsmChoices = resource.dataPsmChoices;
  } else if (!DataPsmAttribute.is(resource) && !DataPsmClassReference.is(resource) && !DataPsmExternalRoot.is(resource)) {
    return undefined;
  }
  if ("profiling" in entity && Array.isArray(entity.profiling)) {
    references.profiling = entity.profiling.filter(id => Object.hasOwn(model, id));
  }
  return references;
}

/**
 * Walk from all schema roots breadth-first to keep a shortest path for each
 * reachable element. A broken link leaves the other paths available for validation.
 */
export function buildStructureParentMap(model: EntityRecord) {
  const parents = new Map<string, string | null>();
  const pending: StructureReference[] = [];
  const brokenReferences: (StructureReference & { kind: "missing" | "unsupported" })[] = [];
  for (const [source, entity] of Object.entries(model)) {
    const schema = { ...entity, types: entity.type };
    if (!DataPsmSchema.is(schema)) continue;
    parents.set(source, null);
    for (const target of schema.dataPsmRoots) pending.push({ source, property: "dataPsmRoots", target });
  }
  for (const link of pending) {
    if (parents.has(link.target)) continue;
    const entity = model[link.target];
    const references = entity && localReferences(entity, model);
    if (!references) {
      brokenReferences.push({ ...link, kind: entity ? "unsupported" : "missing" });
      continue;
    }
    parents.set(link.target, link.property === "dataPsmRoots" ? null : link.source);
    for (const [property, targets] of Object.entries(references)) {
      for (const target of targets) pending.push({ source: link.target, property, target });
    }
  }
  return { parents, brokenReferences };
}
