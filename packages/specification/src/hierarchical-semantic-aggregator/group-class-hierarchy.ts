import type { EntityRecord } from "@dataspecer/core/entity-model";
import { isSemanticModelClass, isSemanticModelGeneralization, type SemanticModelClass } from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelClassProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import type { ExternalSemanticEntity } from "./interfaces.ts";

export type ClassHierarchyGroup = {
  entity: ExternalSemanticEntity<SemanticModelClass>;
  /** Class identifiers whose surroundings belong to this entry, local first. */
  classIds: string[];
};

/**
 * Groups profiled sources under their local class without merging distinct local
 * profiles or superclass relationships. Entities retain the metadata needed for selection.
 */
export function groupClassHierarchy(
  rootClassId: string,
  hierarchy: ExternalSemanticEntity[],
  localEntities: EntityRecord,
): ClassHierarchyGroup[] {
  const classes = new Map<string, ExternalSemanticEntity<SemanticModelClass>>();
  const parents = new Map<string, string[]>();
  for (const entity of hierarchy) {
    if (isSemanticModelClass(entity)) {
      classes.set(entity.id, entity);
      if (isSemanticModelClassProfile(entity)) {
        parents.set(entity.id, [...(parents.get(entity.id) ?? []), ...entity.profiling]);
      }
    } else if (isSemanticModelGeneralization(entity)) {
      parents.set(entity.child, [...(parents.get(entity.child) ?? []), entity.parent]);
    }
  }

  const orderedClasses: ExternalSemanticEntity<SemanticModelClass>[] = [];
  const visited = new Set<string>();
  const queue = [rootClassId];
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]!;
    if (visited.has(id)) continue;
    visited.add(id);
    const entity = classes.get(id);
    if (entity) orderedClasses.push(entity);
    queue.push(...(parents.get(id) ?? []));
  }

  const groups = new Map<string, ClassHierarchyGroup>();
  const groupedSources = new Set<string>();
  for (const entity of orderedClasses) {
    const id = entity.id;
    if (!localEntities[id]) continue;
    const classIds = new Set([id]);
    const sources = [id];
    for (let index = 0; index < sources.length; index++) {
      const source = classes.get(sources[index]!);
      if (!source || !isSemanticModelClassProfile(source)) continue;
      for (const sourceId of source.profiling) {
        if (localEntities[sourceId] || classIds.has(sourceId) || !classes.has(sourceId)) continue;
        classIds.add(sourceId);
        groupedSources.add(sourceId);
        sources.push(sourceId);
      }
    }
    groups.set(id, { entity, classIds: [...classIds] });
  }

  return orderedClasses
    .filter(entity => !groupedSources.has(entity.id))
    .map(entity => groups.get(entity.id) ?? { entity, classIds: [entity.id] });
}
