import { isSemanticModelClass, isSemanticModelGeneralization, isSemanticModelRelationship } from '@dataspecer/core-v2/semantic-model/concepts';
import { Entity, InMemoryEntityModel } from "@dataspecer/core-v2/entity-model";
import { SemanticModelAggregator } from "@dataspecer/core-v2/semantic-model/aggregator";
import { LanguageString, SemanticModelClass, SemanticModelEntity, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { ControlledVocabularyAssignment, Qualifier, isControlledVocabularyAssignment, isSemanticModelClassProfile, isSemanticModelRelationshipProfile, SemanticModelClassProfile, SemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { ControlledVocabulary, isControlledVocabulary } from "@dataspecer/controlled-vocabulary-model";
import { getTranslation } from "@dataspecer/core-v2/utils/language";
import { createHandlebarsAdapter } from "@dataspecer/handlebars-adapter";
import { StructureModel } from '@dataspecer/generators/structure-model/model/structure-model';
import { htmlBeautify } from "./js-beautify.ts";
import { getView, type PackageContext } from "../views/views.ts";
import type { DocumentationConfiguration } from "../configuration.ts";

export interface DocumentationGeneratorConfiguration extends DocumentationConfiguration {
  /** Handlebars source of the entry template, usually the resolved "specification" partial. */
  template: string;
  language: string;
}

/**
 * An entity with the result of its aggregation, which the generator attaches
 * to each entity. `aggregation` is the aggregated entity itself,
 * `aggregationParents` are the entities it was aggregated from.
 */
type WithAggregation<EntityType extends Entity = Entity, AggregationType extends Entity = Entity> = EntityType & {
  aggregation?: AggregationType;
  aggregationParents?: Entity[];
};

type ClassLike = SemanticModelClass | SemanticModelClassProfile;
type RelationshipLike = SemanticModelRelationship | SemanticModelRelationshipProfile;

function normalizeLabel(label: string) {
  // We do not want to convert it to lower case because classes and relations may have identical name but different case as it is common convention in RDF.
  return label.replace(/ /g, "-");
}

function getLabel(entity: Entity, language: string): string {
  let langString = {} as LanguageString;
  if (isSemanticModelClass(entity) || isSemanticModelClassProfile(entity)) {
    langString = entity.name;
  }
  if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
    langString = entity.ends[1].name;
  }
  const {translation} = getTranslation(langString, [language]);
  return translation;
}

function getLastChunkFromIri(iri: string | null | undefined): string | null {
  if (!iri) {
    return null;
  }

  const last = Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/"));
  if (last === -1) {
    return iri;
  }
  if (last + 1 === iri.length) {
    return null;
  }
  return iri.substring(last + 1);
}

interface ModelDescription {
  isPrimary: boolean;
  documentationUrl: string | null;
  preferDocumentationUrl?: boolean;
  entities: Record<string, SemanticModelEntity>;
  baseIri: string | null;
}

const PREFIX_MAP: Record<string, string> = {
  "http://www.w3.org/ns/adms#": "adms",
  "http://purl.org/dc/elements/1.1/": "dc",
  "http://www.w3.org/ns/dcat#": "dcat",
  "http://purl.org/dc/terms/": "dcterms",
  "http://purl.org/dc/dcmitype/": "dctype",
  "http://xmlns.com/foaf/0.1/": "foaf",
  "http://www.w3.org/ns/locn#": "locn",
  "http://www.w3.org/ns/odrl/2/": "odrl",
  "http://www.w3.org/2002/07/owl#": "owl",
  "http://www.w3.org/ns/prov#": "prov",
  "http://www.w3.org/1999/02/22-rdf-syntax-ns#": "rdf",
  "http://www.w3.org/2000/01/rdf-schema#": "rdfs",
  "http://www.w3.org/2004/02/skos/core#": "skos",
  "http://spdx.org/rdf/terms#": "spdx",
  "http://www.w3.org/2006/time#": "time",
  "http://www.w3.org/2006/vcard/ns#": "vcard",
  "http://www.w3.org/2001/XMLSchema#": "xsd",
  "http://www.w3.org/ns/dx/prof/": "prof",
  "https://w3id.org/dsv-dap#": "dsv-dap",
  "https://w3id.org/dsv#": "dsv",
  "http://data.europa.eu/r5r/": "dcatap",
  "https://mff-uk.github.io/specifications/dcat-ap#": "dcat-ap",
  "https://mff-uk.github.io/specifications/dcat-dap#": "dcat-dap",
  "https://ofn.gov.cz/dcat-ap-cz#": "dcat-ap-cz"
};

export type DocumentationGeneratorInputModel = {
  // Name of the specification
  label: LanguageString,
  models: ModelDescription[],
  externalArtifacts: Record<string, {
    type: string,
    URL: string,
    label?: LanguageString,
  }[]>,
  // Data specification vocabulary in JSON with JSON-LD context
  dsv: object,
  prefixMap: Record<string, string>,
  v1Context?: PackageContext,
};

export async function generateDocumentation(
  inputModel: DocumentationGeneratorInputModel,
  configuration: DocumentationGeneratorConfiguration,
): Promise<string> {
  const localPrefixMap = {...PREFIX_MAP, ...inputModel.prefixMap};

  // Deep clone of models as we will modify them
  const models = structuredClone(inputModel.models);

  // Primary semantic model
  const semanticModel = {} as Record<string, WithAggregation>;
  for (const model of models) {
    if (model.isPrimary) {
      Object.assign(semanticModel, model.entities);
    }
  }

  // Create an aggregator and pass all models to it to effectively work with application profiles
  const aggregator = new SemanticModelAggregator();
  for (const model of models) {
    const entityModel = new InMemoryEntityModel();
    entityModel.change(model.entities, []);
    aggregator.addModel(entityModel);
  }
  const aggregatedEntities = aggregator.getView().getEntities();

  // Modify semantic model to include aggregated entities
  // We need to modify all the models
  for (const model of models) {
    for (const entity of Object.values(model.entities)) {
      const entityWithAggregation = entity as WithAggregation;
      entityWithAggregation.aggregation = aggregatedEntities[entity.id]?.aggregatedEntity!;
      entityWithAggregation.aggregationParents = aggregatedEntities[entity.id]?.sources.map(s => s.aggregatedEntity);
    }
  }

  const sortedSemanticModel = Object.values(semanticModel).sort((a, b) => {
    const getOrder = (entity: WithAggregation): string | null => {
      if (isSemanticModelClassProfile(entity)) return entity.order ?? null;
      if (isSemanticModelRelationshipProfile(entity)) return entity.ends?.[1]?.order ?? null;
      if (isSemanticModelClass(entity)) return entity.order ?? null;
      if (isSemanticModelRelationship(entity)) return entity.ends?.[1]?.order ?? null;
      return null;
    };
    const aOrder = getOrder(a);
    const bOrder = getOrder(b);
    // Items with order come before items without order
    if (aOrder !== null && bOrder !== null) {
      return aOrder.localeCompare(bOrder, undefined, { numeric: true, sensitivity: "base" });
    }
    if (aOrder !== null) return -1;
    if (bOrder !== null) return 1;
    const aLang = getLabel(a.aggregation, configuration.language);
    const bLang = getLabel(b.aggregation, configuration.language);
    return aLang.localeCompare(bLang);
  });

  // Controlled vocabulary assignments are separate entities that class profiles reference by id.
  const resolveAssignments = (assignmentIds: string[]): ControlledVocabularyAssignment[] =>
    assignmentIds
      .map(id => aggregatedEntities[id]?.aggregatedEntity ?? null)
      .filter(isControlledVocabularyAssignment);

  /**
   * Follows the chain of controlled vocabulary assignments replacements, strting from the given assignment.
   * An assignment replaces at most one other assignment, so the result is a list.
   */
  const getReplacedAssignments = (assignment: ControlledVocabularyAssignment): ControlledVocabularyAssignment[] => {
    const chain: ControlledVocabularyAssignment[] = [];
    const visited = new Set<string>([assignment.id]);
    let current = assignment;
    while (current.replaces?.kind === "local") {
      const replaced = aggregatedEntities[current.replaces.target]?.aggregatedEntity ?? null;
      if (!isControlledVocabularyAssignment(replaced) || visited.has(replaced.id)) {
        break;
      }
      visited.add(replaced.id);
      chain.push(replaced);
      current = replaced;
    }
    return chain;
  };

  // Resolve the controlled vocabulary assignments on class pofiles,
  // attach the assignments directly so that the templates can read them.
  // The assignments are taken from the aggregated class profile, because
  // that includes the ones inherited from the profiled class profiles,
  // not only the profile's own.
  for (const entity of sortedSemanticModel) {
    // controlled vocabulary assignments are present only in class profiles
    if (!isSemanticModelClassProfile(entity)) {
      continue;
    }
    const classProfile = entity as WithAggregation<SemanticModelClassProfile, SemanticModelClassProfile> & {
      resolvedControlledVocabularies?: ControlledVocabularyAssignment[];
    };
    const assignmentIds = classProfile.aggregation?.controlledVocabularies ?? [];
    classProfile.resolvedControlledVocabularies = resolveAssignments(assignmentIds);
  }

  // Add all relationships to each entity
  // We know, that each relationship profile MUST have its concept present in the model so we do not need to enumerate rest
  for (const entity of sortedSemanticModel) {
    if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
      {
        const conceptId = entity.ends[0]?.concept;
        if (conceptId) {
          const concept = semanticModel[conceptId] as ClassLike & {relationships?: RelationshipLike[]};
          if (concept) {
            concept.relationships = concept.relationships || [];
            concept.relationships.push(entity);
          }
        }
      }
      {
        const conceptId = entity.ends[1]?.concept;
        if (conceptId) {
          const concept = semanticModel[conceptId] as ClassLike & {backwardsRelationships?: RelationshipLike[]};
          if (concept) {
            concept.backwardsRelationships = concept.backwardsRelationships || [];
            concept.backwardsRelationships.push(entity);

            // Properties do not carry their own controlled vocabulary
            // assignments. Instead, a property derives one from its range:
            // if the range is a class profile that itself has controlled
            // vocabularies (including ones merged in from its own profiling
            // chain), the property inherits that same, already-resolved list.
            const rangeControlledVocabularies = (concept as ClassLike & {resolvedControlledVocabularies?: ControlledVocabularyAssignment[]}).resolvedControlledVocabularies;
            if (rangeControlledVocabularies?.length) {
              (entity as RelationshipLike & {derivedControlledVocabularies?: ControlledVocabularyAssignment[]}).derivedControlledVocabularies = rangeControlledVocabularies;
            }
          }
        }
      }
    }
  }

  const locallyDefinedSemanticEntityByTags = Object.groupBy(sortedSemanticModel, entity => (entity as SemanticModelClassProfile)?.tags?.[0] || "default");

  // Reversed view of derived controlled vocabulary usages
  // For each qualifier, one entry per property and range, listing all controlled vocabularies connected to them.
  // Property profiles of the same profiled properties are grouped by the property.
  type ControlledVocabularyUsage = {
    // The first relationship of the row, used for the name and link of the property in a row of a single domain.
    property: RelationshipLike;
    // Distinct names of the property across the relationships of the row.
    names: (LanguageString | null)[];
    // Each domain with its relationship, which is the one documenting the property for that domain.
    domains: { id: string; property: RelationshipLike }[];
    // True when the row has more than one domain.
    merged: boolean;
    range: string;
    vocabularies: ControlledVocabularyAssignment[];
  };
  const usageRowsByQualifier = new Map<string, Map<string, ControlledVocabularyUsage>>();
  for (const entity of sortedSemanticModel) {
    if (!(isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity))) {
      continue;
    }
    const assignments = (entity as RelationshipLike & {derivedControlledVocabularies?: ControlledVocabularyAssignment[]}).derivedControlledVocabularies;
    const aggregated = ((entity as WithAggregation).aggregation ?? entity) as RelationshipLike;
    const end = aggregated.ends?.[1] as (RelationshipLike["ends"][number] & {conceptIris?: string[]}) | undefined;
    const label = getLabel(aggregated, configuration.language);
    // A property that profiles nothing is identified by itself.
    const propertyKey = end?.conceptIris?.length ? [...end.conceptIris].sort() : end?.iri || label || entity.id;
    const domain = entity.ends[0]?.concept;
    const range = entity.ends[1]?.concept;
    for (const assignment of assignments ?? []) {
      const rows = usageRowsByQualifier.get(assignment.qualifier) ?? new Map<string, ControlledVocabularyUsage>();
      usageRowsByQualifier.set(assignment.qualifier, rows);
      const key = JSON.stringify([propertyKey, range]);
      const row = rows.get(key) ?? {property: entity, names: [], domains: [], merged: false, range, vocabularies: []};
      rows.set(key, row);
      if (!row.names.some(name => getTranslation(name ?? {}, [configuration.language]).translation === getTranslation(end?.name ?? {}, [configuration.language]).translation)) {
        row.names.push(end?.name ?? null);
      }
      if (domain && !row.domains.some(item => item.id === domain)) {
        row.domains.push({id: domain, property: entity});
        row.merged = row.domains.length > 1;
      }
      // The same vocabulary can be assigned through more relationships or class profiles.
      if (!row.vocabularies.some(item => item.vocabulary === assignment.vocabulary)) {
        row.vocabularies.push(assignment);
      }
    }
  }
  const getDomainLabel = (id: string): string => {
    const concept = semanticModel[id] as (ClassLike & WithAggregation) | undefined;
    return (concept ? getLabel(concept.aggregation ?? concept, configuration.language) : null) ?? id;
  };
  const controlledVocabularyUsagesByQualifier: Record<string, ControlledVocabularyUsage[]> = {};
  for (const [qualifier, rows] of usageRowsByQualifier) {
    for (const row of rows.values()) {
      row.domains.sort((a, b) => getDomainLabel(a.id).localeCompare(getDomainLabel(b.id)));
    }
    controlledVocabularyUsagesByQualifier[qualifier] = [...rows.values()];
  }

  // The controlled vocabularies used by the assignments in the specification,
  // own and inherited, including the replaced ones that the documentation links to.
  // Vocabularies that are not assigned anywhere are not listed.
  const usedVocabularyIds = new Set<string>();
  for (const entity of sortedSemanticModel) {
    if (!isSemanticModelClassProfile(entity)) {
      continue;
    }
    const assignments = (entity as {resolvedControlledVocabularies?: ControlledVocabularyAssignment[]}).resolvedControlledVocabularies ?? [];
    for (const assignment of assignments) {
      usedVocabularyIds.add(assignment.vocabulary);
      for (const replaced of getReplacedAssignments(assignment)) {
        usedVocabularyIds.add(replaced.vocabulary);
      }
    }
  }

  const controlledVocabularies: ControlledVocabulary[] = [];
  for (const vocabularyId of usedVocabularyIds) {
    const vocabulary = models.map(model => model.entities[vocabularyId]).find(entity => entity !== undefined);
    // A vocabulary that is not available among the models cannot be described.
    if (vocabulary && isControlledVocabulary(vocabulary)) {
      controlledVocabularies.push(vocabulary);
    }
  }
  // The names are shown in the language of the documentation, or in any other
  // language when there is no name in it.
  const controlledVocabularyTitles = new Map<string, string>();
  for (const vocabulary of controlledVocabularies) {
    controlledVocabularyTitles.set(vocabulary.id, getTranslation(vocabulary.title, [configuration.language]).translation);
  }
  controlledVocabularies.sort((a, b) => controlledVocabularyTitles.get(a.id)!.localeCompare(controlledVocabularyTitles.get(b.id)!));

  // The titles are free text, so the anchors are made unique.
  // The prefix keeps them apart from the anchors of classes and relationships.
  const controlledVocabularyAnchors = new Map<string, string>();
  const takenAnchors = new Set<string>();
  for (const vocabulary of controlledVocabularies) {
    const slug = controlledVocabularyTitles.get(vocabulary.id)!.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "vocabulary";
    let anchor = "cv-" + slug;
    for (let suffix = 2; takenAnchors.has(anchor); suffix++) {
      anchor = `cv-${slug}-${suffix}`;
    }
    takenAnchors.add(anchor);
    controlledVocabularyAnchors.set(vocabulary.id, anchor);
  }

  const handlebarsAdapter = createHandlebarsAdapter();

  const data = {
    ...(inputModel.v1Context ? getView(inputModel.v1Context, handlebarsAdapter) : {}),
    label: inputModel.label,
    options: configuration.options,
    locallyDefinedSemanticEntity: sortedSemanticModel,
    locallyDefinedSemanticEntityByTags,

    semanticEntitiesByType: {
      classes: sortedSemanticModel.filter(entity => isSemanticModelClass(entity)),
      classProfiles: sortedSemanticModel.filter(entity => isSemanticModelClassProfile(entity)),
      relationships: sortedSemanticModel.filter(entity => isSemanticModelRelationship(entity)),
      relationshipProfiles: sortedSemanticModel.filter(entity => isSemanticModelRelationshipProfile(entity)),
    },

    classProfilesByTags: Object.groupBy(sortedSemanticModel.filter(entity => isSemanticModelClassProfile(entity)), entity => (entity as SemanticModelClassProfile)?.tags?.[0] || "default"),

    controlledVocabularies,

    controlledVocabularyUsagesByQualifier,

    dsv: inputModel.dsv,

    // The goal of the given documentation
    target: {
      vocabulary: true,
      applicationProfile: false,
    },

    externalArtifacts: inputModel.externalArtifacts,

    // List of used prefixes in the document.
    usedPrefixes: [] as {
      iri: string,
      prefix: string,
    }[],

    // Lang
    lang: configuration.language,
    language: configuration.language,
  };

  /**
   * Shortens IRIs by using prefixes and remebers them for future use.
   */
  data['prefixed'] =  function(iri?: string) {
    if (!iri) {
      return iri;
    }

    const last = Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/"));
    if (last === -1) {
      return iri;
    }

    const prefix = iri.substring(0, last + 1);
    const suffix = iri.substring(last + 1);

    // todo - use prefixes from the model
    if (Object.hasOwn(localPrefixMap, prefix)) {
      if (!data.usedPrefixes.find(p => p.iri === prefix)) {
        data.usedPrefixes.push({
          iri: prefix,
          prefix: localPrefixMap[prefix]!,
        });
      }
      return localPrefixMap[prefix] + ":" + suffix;
    }

    return iri;
  };

  /**
   * Finds an entity by its id, or by the given alternative match.
   * The id takes precedence across all models: an imported entity can be identified by its IRI,
   * which the profile of it can share, and the profile must not resolve to itself.
   */
  function findEntity(id: string, alternativeMatch: (entity: SemanticModelEntity) => boolean): { model: ModelDescription, entity: SemanticModelEntity } | null {
    for (const model of models) {
      if (Object.hasOwn(model.entities, id)) {
        return { model, entity: model.entities[id]! };
      }
    }
    for (const model of models) {
      const entity = Object.values(model.entities).find(alternativeMatch);
      if (entity) {
        return { model, entity };
      }
    }
    return null;
  }

  data['semanticEntity'] =  function(input: string, options: Handlebars.HelperOptions) {
    // todo #1261
    if (input === "https://ofn.gov.cz/zdroj/základní-datové-typy/2020-07-01/text") {
      const text = {
        id: "https://ofn.gov.cz/základní-datové-typy/2020-07-01/#text",
        iri: "https://ofn.gov.cz/základní-datové-typy/2020-07-01/#text",
        name: {
          [configuration.language]: "Text",
        },
      } as any;
      text.aggregation = text;
      return options.fn(text);
    }

    const found = findEntity(input, entity => entity.iri === input);
    return found ? options.fn(found.entity) : options.inverse(input);
  };

  function getExternalDocumentationUrl(entity: SemanticModelEntity): string | null {
    if (isSemanticModelClass(entity) || isSemanticModelClassProfile(entity)) {
      return entity.externalDocumentationUrl || null;
    }

    if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
      const end = entity.ends.find(end => end.externalDocumentationUrl);
      return end ? end.externalDocumentationUrl : null;
    }

    return null;
  }

  function getAnchorForLocalEntity(entity: SemanticModelEntity): string | null {
    if (isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) {
      // @ts-ignore
      const {ok, translation} = getTranslation(entity.aggregation.ends[1].name, [configuration.language]);
      const normalizedTranslation = ok ? normalizeLabel(translation) : null;

      return getLastChunkFromIri(entity.ends[1]?.iri) || normalizedTranslation || entity.id;
    }

    if (isSemanticModelClass(entity) || isSemanticModelClassProfile(entity)) {
      // @ts-ignore
      const {ok, translation} = getTranslation(entity.aggregation.name, [configuration.language]);
      const normalizedTranslation = ok ? normalizeLabel(translation) : null;

      return getLastChunkFromIri(entity.iri) || normalizedTranslation || entity.id;
    }

    // Fallback
    return null;
  }

  /**
   * Generates link for the given entity by entity ID, not IRI.
   * @todo Split to class-like and relationship-like links.
   */
  data['href'] =  function(entityId: string, options: Handlebars.HelperOptions) {
    // todo #1261
    if (entityId === "https://ofn.gov.cz/zdroj/základní-datové-typy/2020-07-01/text") {
      return "https://ofn.gov.cz/základní-datové-typy/2020-07-01/#text";
    }

    // Hotfix because AP usage links to IRI not to ID
    // todo inspect
    const found = findEntity(entityId, entity => entity.iri === entityId ||
      ((isSemanticModelRelationship(entity) || isSemanticModelRelationshipProfile(entity)) && entity.ends.some(end => end.iri === entityId))
    );

    if (found) {
      const { model: inModel, entity } = found;
      entityId = entity.id;
      if (inModel.isPrimary) {
        return "#" + getAnchorForLocalEntity(entity);
      } else {
        let externalDocumentationUrl = getExternalDocumentationUrl(entity);
        const isRelative = externalDocumentationUrl?.startsWith("#");

        if (externalDocumentationUrl && !isRelative && !inModel.preferDocumentationUrl) {
          return externalDocumentationUrl;
        }
        if (inModel.documentationUrl !== null) {
          const anchor = getAnchorForLocalEntity(entity);
          return inModel.documentationUrl + "#" + anchor;
        } else {
          return entityId;
        }
      }
    }

    // Last option, use internal ID with hope that it is actually IRI.
    return entityId;
  };

  /**
   * Generates anchor for the given entity that can be used as a link target.
   *
   * It does not contain the # character. It is intended to be used as an id attribute.
   */
  data['anchor'] =  function(this: SemanticModelEntity | StructureModel) {
    if ("roots" in this) {
      const prefix = configuration.language === "cs" ? "struktura-" : "structure-";

      let anchor = null as string | null;
      if (this.humanLabel) {
        const {ok, translation} = getTranslation(this.humanLabel, [configuration.language]);
        anchor = ok ? normalizeLabel(translation) : null;
      }
      anchor = anchor || (this.technicalLabel ? normalizeLabel(this.technicalLabel) : null);
      anchor = anchor || getLastChunkFromIri(this.psmIri);

      return prefix + (anchor || "");
    } else { // SemanticModelEntity
      // todo: handle colisions if multiple classes are named the same
      // todo: handle custom anchors
      // todo: handle stability of anchors - if new entitity with the same name is added, the anchor to the previous entity should not change

      const anchor = getAnchorForLocalEntity(this);
      if (anchor) {
        return anchor;
      }

      // Last option
      return this.id;
    }
  };

  data['parentClasses'] =  function(id: string) {
    let entities: SemanticModelEntity[] = [];
    for (const model of models) {
      for (const entity of Object.values(model.entities)) {
        if (isSemanticModelGeneralization(entity)) {
          if (entity.child === id) {
            // Find entity in other model
            for (const model of models) {
              if (Object.hasOwn(model.entities, entity.parent)) {
                /**
                 * @todo There may be multiple instances of the same model, effectively
                 * duplicating both classes and generalizations. This should be solved by
                 * using a proper model merging, but this is not yet implemented. Therefore,
                 * this also removes duplicates.
                 */
                if (!entities.some(e => e.id === entity.parent)) {
                  entities.push(model.entities[entity.parent]!);
                }
              }
            }
          }
        }
      }
    }
    return entities;
  };

  data['subClasses'] =  function(id: string) {
    let entities: SemanticModelEntity[] = [];
    for (const model of models) {
      for (const entity of Object.values(model.entities)) {
        if (isSemanticModelGeneralization(entity)) {
          if (entity.parent === id) {
            if (model.entities[entity.child]) {
              /** @todo Same hotfix as in parentClasses **/
              if (!entities.some(e => e.id === entity.child)) {
                entities.push(model.entities[entity.child]!);
              }
            }
          }
        }
      }
    }
    return entities;
  };

  /**
   * Text of a qualifier as shown in the documentation, e.g. "AT LEAST ONE".
   */
  data['qualifierLabel'] = function(qualifier: Qualifier): string {
    return qualifier.toUpperCase().replaceAll("-", " ");
  };

  data['replacedAssignments'] = getReplacedAssignments;

  /**
   * Id of the section row of the given controlled vocabulary in the list of controlled vocabularies.
   * It is the target of all links to the controlled vocabulary.
   */
  data['cvAnchor'] = function(vocabularyId: string): string {
    return controlledVocabularyAnchors.get(vocabularyId) ?? "cv-" + vocabularyId;
  };

  /**
   * Name of the controlled vocabulary in the language of the documentation.
   */
  data['cvTitle'] = function(vocabularyId: string): string {
    return controlledVocabularyTitles.get(vocabularyId) ?? "";
  };

  const result = await handlebarsAdapter.render(configuration.template, data, configuration.partials);
  return htmlBeautify(result.trim(), {
    indent_size: 2,
    indent_inner_html: true,
    preserve_newlines: false,
    extra_liners: [],
    indent_handlebars: false,
    templating: ["none"],
    content_unformatted: ["pre", "textarea", "code", "script", "style"],
  });
}
