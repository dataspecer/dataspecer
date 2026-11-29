import type { Entity } from "@dataspecer/core/entity-model";
import { deepEqual } from "@dataspecer/utilities";
import { isSemanticModelClass, isSemanticModelGeneralization, isSemanticModelRelationship, SemanticModelClass, SemanticModelRelationship, type SemanticModelGeneralization } from "../../concepts/index.ts";
import { SemanticEntityIdMerger } from "./interface.ts";

function compareVectors(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) {
    if (a[i]! < b[i]!) {
      return 1;
    } else if (a[i]! > b[i]!) {
      return -1;
    }
  }
  return 0;
}

/**
 * Takes into account only the entity (as a whole) with stronger semantics.
 */
export class StrongerWinsSemanticEntityIdMerger implements SemanticEntityIdMerger {
  mergeClasses<T extends SemanticModelClass>(classes: T[]): T {
    const vectors = classes.map((cls) => [
      cls,
      [
        Object.values(cls?.name ?? {}).length, // Number of names
        Object.values(cls?.description ?? {}).length, // Number of descriptions
      ],
    ]) as [T, number[]][];
    // Sort as vectors
    vectors.sort((a, b) => compareVectors(a[1], b[1]));

    return vectors[0]![0];
  }

  mergeRelationships<T extends SemanticModelRelationship>(relationships: T[]): T {
    const vectors = relationships.map((relationship) => [
      relationship,
      [
        Object.values(relationship.ends[1]?.name ?? {}).length, // Number of names
        Object.values(relationship.ends[1]?.description ?? {}).length, // Number of descriptions
        Object.values(relationship.ends[0]?.name ?? {}).length, // Number of names
        Object.values(relationship.ends[0]?.description ?? {}).length, // Number of descriptions
      ],
    ]) as [T, number[]][];

    // Sort as vectors
    vectors.sort((a, b) => compareVectors(a[1], b[1]));

    return vectors[0]![0];
  }

  mergeGeneralizations<T extends SemanticModelGeneralization>(generalizations: T[]): T {
    const child = new Set(generalizations.map(g => g.child));
    const parent = new Set(generalizations.map(g => g.parent));

    if (child.size === 1 && parent.size === 1) {
      return generalizations[0]!;
    }

    console.error(`Unable to merge generalizations with colliding id ${generalizations[0]!.id} because they have different child and parent. Falling back to the first one.`, generalizations);
    return generalizations[0]!;
  }

  merge<T extends Entity>(entities: T[]): T {
    if (entities.every((entity): entity is T & SemanticModelClass => isSemanticModelClass(entity))) {
      return this.mergeClasses(entities);
    }
    if (entities.every((entity): entity is T & SemanticModelRelationship => isSemanticModelRelationship(entity))) {
      return this.mergeRelationships(entities);
    }
    if (entities.every((entity): entity is T & SemanticModelGeneralization => isSemanticModelGeneralization(entity))) {
      return this.mergeGeneralizations(entities);
    }
    if (entities.every(entity => isSemanticModelClass(entity) || isSemanticModelRelationship(entity))) {
      // At least one of each type
      // This covers cases when one vocabulary defines that something external is an rdfs:Class even though it is a property.
      return this.mergeRelationships(entities.filter((entity): entity is T & SemanticModelRelationship => isSemanticModelRelationship(entity)));
    }

    let mismatch = false;
    for (let index = 1; index < entities.length; index++) {
      mismatch ||= !deepEqual(entities[0], entities[index]);
    }

    if (mismatch) {
      // Entities are not identical, this is a problem.
      console.error(`Unable to merge entities with colliding id ${entities[0]!.id} because they are of unsupported types. Falling back to the first one.`, entities);
    }
    return entities[0]!;
  }
}
