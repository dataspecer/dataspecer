import {
  isSemanticClass,
  isSemanticGeneralization,
  isSemanticRelationship,
  type SemanticClass,
  type SemanticGeneralization,
  type SemanticRelationship,
  type SemanticRelationshipEnd,
} from "@dataspecer/semantic-model";
import {
  isProfileClass,
  isProfileRelationship,
  type ProfileClass,
  type ProfileRelationship,
  type ProfileRelationshipEnd,
  type WritableProfileModel,
} from "../../index.ts";
import {
  createDefaultSemanticModelProfileOperationFactory,
  type CreateSemanticModelClassProfile,
  type CreateSemanticModelRelationshipProfile,
} from "@dataspecer/core-v2/semantic-model/profile/operations";
import type { Entity, EntityIdentifier, EntityRecord } from "@dataspecer/core/entity-model";
import {
  createGeneralization,
  type CreateGeneralizationOperation,
} from "@dataspecer/core-v2/semantic-model/operations";
import type { Operation } from "@dataspecer/core/operation";
import { hasPath } from "@dataspecer/validation";

type ProfileTarget = Pick<WritableProfileModel, "getEntities" | "executeOperations">;
type ProfilesBySource = Record<EntityIdentifier, EntityIdentifier[]>;

export type EntityToProfileMapping = Record<EntityIdentifier, EntityIdentifier>;

type LanguageString = { [language: string]: string };

interface ProfileEntitiesResult {

  classes: EntityIdentifier[];

  relationships: EntityIdentifier[];

  generalizations: EntityIdentifier[];

}

/**
 * Converts absolute or relative IRI to relative IRI by preserving only the last
 * segment of the IRI.
 */
function iriToLastSegment(iri: string | null | undefined): string | null {
  return iri?.split(/[/#]/).at(-1) ?? null;
}

const factory = createDefaultSemanticModelProfileOperationFactory();

export const OwlThingIdentifier = "https://www.w3.org/2002/07/owl#Thing";

/**
 * Reuse the target's most general class profiles for missing relationships.
 * Only profiles created in this run participate in new generalizations and
 * appear in the result.
 */
export async function profileEntities(
  { targetModel }: { targetModel: ProfileTarget },
  args: { entities: Entity[] },
): Promise<ProfileEntitiesResult> {
  const { classProfiles, profiledRelationships } = indexExistingProfiles(targetModel.getEntities());
  const created: ProfilesBySource = Object.create(null);
  const sources = [...new Map(args.entities.map(entity => [entity.id, entity])).values()];
  const missingClasses = sources.filter(entity =>
    (isSemanticClass(entity) || isProfileClass(entity)) && !classProfiles[entity.id]);
  const classOperations = [
    ...prepareProfileSemanticClassOperations(missingClasses.filter(isSemanticClass)),
    ...prepareProfileSemanticProfileClassOperations(missingClasses.filter(isProfileClass)),
  ];
  const classes = executeCreations(targetModel, classOperations,
    classOperations.map(operation => operation.entity.profiling![0]), created);
  Object.assign(classProfiles, created);

  const relationshipOperations: CreateSemanticModelRelationshipProfile[] = [];
  const relationshipSources: EntityIdentifier[] = [];
  for (const source of sources) {
    if (!isSemanticRelationship(source) && !isProfileRelationship(source)) continue;
    if (profiledRelationships.has(source.id) || source.ends.length !== 2) continue;
    const [first, second] = source.ends;
    for (const mapping of endpointMappings(first.concept, second.concept, classProfiles)) {
      const operations = isProfileRelationship(source)
        ? prepareProfileSemanticProfileRelationshipOperations([source], mapping, relationshipSources)
        : prepareProfileSemanticRelationshipOperations([source], mapping, relationshipSources);
      relationshipOperations.push(...operations);
    }
  }
  const relationships = executeCreations(targetModel, relationshipOperations, relationshipSources, created);

  const generalizationOperations: CreateGeneralizationOperation[] = [];
  const generalizationSources: EntityIdentifier[] = [];
  for (const source of sources) {
    if (!isSemanticGeneralization(source)) continue;
    if (!created[source.child] || !created[source.parent]) continue;
    for (const mapping of endpointMappings(source.child, source.parent, created)) {
      generalizationOperations.push(...prepareProfileSemanticGeneralizationOperations(
        [source], mapping, generalizationSources));
    }
  }
  const generalizations = executeCreations(targetModel, generalizationOperations, generalizationSources, created);
  return { classes, relationships, generalizations };
}

function indexExistingProfiles(entities: EntityRecord) {
  const classProfiles: ProfilesBySource = Object.create(null);
  const profiledRelationships = new Set<EntityIdentifier>();
  const parents: Record<EntityIdentifier, EntityIdentifier[]> = Object.create(null);
  for (const entity of Object.values(entities)) {
    if (isProfileClass(entity)) {
      for (const source of new Set(entity.profiling)) {
        (classProfiles[source] ??= []).push(entity.id);
      }
    } else if (isProfileRelationship(entity)) {
      for (const end of entity.ends) {
        for (const source of end.profiling) profiledRelationships.add(source);
      }
    } else if (isSemanticGeneralization(entity)) {
      (parents[entity.child] ??= []).push(entity.parent);
    }
  }
  const parentsOf = (id: EntityIdentifier) => parents[id] ?? [];
  for (const [source, profiles] of Object.entries(classProfiles)) {
    if (profiles.length < 2) continue;
    classProfiles[source] = profiles.filter(profile =>
      !profiles.some(other => other !== profile && hasPath(profile, other, parentsOf)));
  }
  return { classProfiles, profiledRelationships };
}

/**
 * Choose one profile per distinct endpoint concept. A self-relationship
 * uses the same profile at both ends. Unmapped concepts keep their IDs.
 */
function* endpointMappings(
  first: EntityIdentifier | null,
  second: EntityIdentifier | null,
  profiles: ProfilesBySource,
): Generator<EntityToProfileMapping> {
  const firstOptions = first === null ? [OwlThingIdentifier] : profiles[first] ?? [first];
  const secondOptions = second === null ? [OwlThingIdentifier] : profiles[second] ?? [second];
  for (const firstProfile of firstOptions) {
    for (const secondProfile of first === second ? [firstProfile] : secondOptions) {
      const mapping: EntityToProfileMapping = Object.create(null);
      if (first !== null) mapping[first] = firstProfile;
      if (second !== null) mapping[second] = secondProfile;
      yield mapping;
    }
  }
}

function executeCreations(
  targetModel: ProfileTarget,
  operations: Operation[],
  sources: EntityIdentifier[],
  created: ProfilesBySource,
): EntityIdentifier[] {
  if (operations.length === 0) return [];
  const ids: EntityIdentifier[] = [];
  targetModel.executeOperations(operations).forEach((result, index) => {
    if (result.success && "id" in result) {
      (created[sources[index]] ??= []).push(result.id);
      ids.push(result.id);
    }
  });
  return ids;
}

export function prepareProfileSemanticClassOperations(
  classes: SemanticClass[],
): CreateSemanticModelClassProfile[] {
  return classes.map(item => factory.createClassProfile({
    iri: iriToLastSegment(item.iri),
    profiling: [item.id],
    name: item.name,
    nameFromProfiled: item.id,
    description: item.description,
    descriptionFromProfiled: item.id,
    usageNote: null,
    usageNoteFromProfiled: null,
    externalDocumentationUrl: null,
    tags: [],
    controlledVocabularies: [],
  }))
}

export function prepareProfileSemanticProfileClassOperations(
  classes: ProfileClass[],
): CreateSemanticModelClassProfile[] {
  return classes.map(item => factory.createClassProfile({
    iri: iriToLastSegment(item.iri),
    profiling: [item.id],
    name: item.name,
    nameFromProfiled: item.id,
    description: item.description,
    descriptionFromProfiled: item.id,
    usageNote: item.usageNote,
    usageNoteFromProfiled: item.id,
    externalDocumentationUrl: null,
    tags: item.tags,
    // controlledVocabularies holds ids of ControlledVocabularyAssignment
    // entities owned by item, not values - copying them here would point
    // the new profile at assignment entities it does not own. A new
    // profile starts with none of its own, same as
    // prepareProfileSemanticClassOperations above.
    controlledVocabularies: [],
  }))
}

export function prepareProfileSemanticRelationshipOperations(
  relationships: SemanticRelationship[],
  mappings: EntityToProfileMapping,
  relationshipSources: EntityIdentifier[],
): CreateSemanticModelRelationshipProfile[] {
  const result: CreateSemanticModelRelationshipProfile[] = [];
  relationships.forEach(item => {
    if (item.ends.length !== 2) {
      return;
    }
    relationshipSources.push(item.id);
    const [first, second] = item.ends;
    // Make sure we have a correct order.
    if (first.iri === null) {
      result.push(factory.createRelationshipProfile({
        ends: [
          domainEndProfile(mappings, first),
          rangeEndProfile(mappings, second, item),
        ]
      }));
    } else {
      result.push(factory.createRelationshipProfile({
        ends: [
          domainEndProfile(mappings, second),
          rangeEndProfile(mappings, first, item),
        ]
      }));
    }
  });
  return result;
}

function domainEndProfile(
  conceptMapping: Record<EntityIdentifier, EntityIdentifier>,
  domain: SemanticRelationshipEnd | ProfileRelationshipEnd,
): ProfileRelationshipEnd {
  const concept =
    domain.concept === null
      ? OwlThingIdentifier
      : (conceptMapping[domain.concept] ?? domain.concept);
  return {
    profiling: [],
    iri: null,
    name: null,
    nameFromProfiled: null,
    description: null,
    descriptionFromProfiled: null,
    usageNote: null,
    usageNoteFromProfiled: null,
    concept: concept,
    cardinality: domain.cardinality ?? null,
    externalDocumentationUrl: null,
    tags: [],
  }
}

function rangeEndProfile(
  conceptMapping: Record<EntityIdentifier, EntityIdentifier>,
  range: SemanticRelationshipEnd | ProfileRelationshipEnd,
  source: SemanticRelationship | ProfileRelationship,
  usageNote: LanguageString | null = null,
): ProfileRelationshipEnd {
  const concept =
    range.concept === null
      ? OwlThingIdentifier
      : (conceptMapping[range.concept] ?? range.concept);
  return {
    profiling: [source.id],
    iri: iriToLastSegment(range.iri),
    name: range.name,
    nameFromProfiled: source.id,
    description: range.description,
    descriptionFromProfiled: source.id,
    usageNote,
    usageNoteFromProfiled: isProfileRelationship(source) ? source.id : null,
    concept: concept,
    cardinality: range.cardinality ?? null,
    externalDocumentationUrl: null,
    tags: [],
  }
}

export function prepareProfileSemanticProfileRelationshipOperations(
  relationships: ProfileRelationship[],
  mappings: EntityToProfileMapping,
  relationshipSources: EntityIdentifier[],
): CreateSemanticModelRelationshipProfile[] {
  const result: CreateSemanticModelRelationshipProfile[] = [];
  relationships.forEach(item => {
    if (item.ends.length !== 2) {
      return;
    }
    relationshipSources.push(item.id);
    const [first, second] = item.ends;
    // Make sure we have a correct order.
    if (first.iri === null) {
      result.push(factory.createRelationshipProfile({
        ends: [
          domainEndProfile(mappings, first),
          rangeEndProfile(mappings, second, item),
        ]
      }));
    } else {
      result.push(factory.createRelationshipProfile({
        ends: [
          rangeEndProfile(mappings, first, item, first.usageNote),
          domainEndProfile(mappings, second),
        ]
      }));
    }
  });
  return result;
}

export function prepareProfileSemanticGeneralizationOperations(
  generalizations: SemanticGeneralization[],
  mappings: EntityToProfileMapping,
  generalizationSources: EntityIdentifier[],
): CreateGeneralizationOperation[] {
  const generalizationOperations: CreateGeneralizationOperation[] = [];
  generalizations.forEach(item => {
    const child = mappings[item.child];
    const parent = mappings[item.parent];
    if (child === undefined || parent === undefined) {
      return;
    }
    generalizationSources.push(item.id);
    generalizationOperations.push(createGeneralization({
      iri: iriToLastSegment(item.iri),
      child,
      parent,
    }));
  });
  return generalizationOperations;
}
