import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import type { Operation } from "@dataspecer/core/operation";
import {
  isSemanticModelClass,
  isSemanticModelGeneralization,
  isSemanticModelRelationPrimitive,
  isSemanticModelRelationship,
  isMainSemanticModelEntity,
  SemanticModelClass,
  SemanticModelEntity,
  SemanticModelGeneralization,
  SemanticModelRelationship,
} from "@dataspecer/core-v2/semantic-model/concepts";
import {
  createSemanticProfileAggregator,
  type AggregatedProfiledSemanticModelClass,
  type AggregatedProfiledSemanticModelRelationship,
  SemanticClassProfileAggregator,
  SemanticProfileAggregator,
} from "@dataspecer/core-v2/semantic-model/profile/aggregator";
import {
  isControlledVocabularyAssignment,
  isSemanticModelClassProfile,
  isSemanticModelRelationshipProfile,
  SemanticModelClassProfile,
  SemanticModelRelationshipProfile,
} from "@dataspecer/core-v2/semantic-model/profile/concepts";
import {
  createDefaultSemanticModelProfileOperationFactory, SemanticModelProfileOperationFactory,
} from "@dataspecer/core-v2/semantic-model/profile/operations";
import { getProfiledEntityIds, validateApplicationProfileOperations } from "./application-profile-editing.ts";
import { ExternalSemanticEntity, SemanticModelAggregatorEditor, SemanticModelSearchResult } from "./interfaces.ts";
import { getSearchRelevance } from "./utils/get-search-relevance.ts";
import { TupleSet } from "./utils/tuple-set.ts";
import { withAbsoluteIri } from "@dataspecer/core-v2/semantic-model/utils";
import { EntityModel, getModelBaseIri, getModelId, splitEntityChanges } from "./utils/entity-model.ts";

function iriGetLastChunk(iri: string | null | undefined) {
  if (!iri) {
    return null;
  }

  const lastSlash = iri.lastIndexOf("/");
  const lastHash = iri.lastIndexOf("#");
  const last = Math.max(lastSlash, lastHash);
  return iri.substring(last + 1);
}

/**
 * Resolves an application profile's effective entities from its sources.
 *
 * `passThrough` is a special mode that allows the aggregator to expose source
 * entities as well. Without it, only the profiled entities that live in the AP
 * are exposed. Basically an AP is a barrier. Anything that AP uses cannot leak.
 * But due to historical reasons, some specifications actually rely on this
 * behavior. So this is a special mode that allows it.
 *
 * So for example if this AP profiles FOAF, for example, then the profile that
 * profiles this profile still can use entities such as foaf:Person even without
 * explicitly profiling FOAF vocabulary.
 *
 * First, we need to fix CME to be strict. Then we can set the strict mode as a
 * default (passThrough=false). This is only for backward compatibility, we do
 * not want to encourage this behavior.
 */
export class ApplicationProfileAggregator implements SemanticModelAggregatorEditor {
  /**
   * The application profile whose effective entities are provided.
   */
  private readonly profile: EntityModel;

  /**
   * ID of the profiled model.
   */
  public readonly profileId: string;

  /**
   * Entities from this model ({@link profile}) easily accessible by id.
   */
  private readonly profileEntities: EntityRecord = {};

  /**
   * The single source model that is being profiled.
   */
  private readonly source: SemanticModelAggregatorEditor;

  /**
   * All entities from the parent {@link source}.
   */
  private readonly sourceEntities: EntityRecord = {};

  /**
   * Effective local entities used for profile editing and search.
   */
  private readonly entities: EntityRecord = {};
  private readonly exposedEntities: EntityRecord = {};

  /**
   * Tuple X,Y: Entity X from this profile depends on entity Y from either this profile or the source model.
   */
  private readonly dependsOn: TupleSet<string, string> = new TupleSet();

  private readonly subscribers: Set<(updated: EntityRecord, removed: string[]) => void> = new Set();
  private readonly profileEntityAggregator: SemanticProfileAggregator;
  private readonly operationFactory: SemanticModelProfileOperationFactory = createDefaultSemanticModelProfileOperationFactory();

  /**
   * Whether new profiles of source entities can be added.
   */
  private canAddEntities: boolean = false;
  private canModify: boolean = false;
  private canAddDuplicateProfiles: boolean = true;
  private allowOnlyProfiledEntities: boolean = false;
  private profileBaseIri: string;

  constructor(
    profile: EntityModel,
    source: SemanticModelAggregatorEditor,
    allowOnlyProfiledEntities: boolean = false,
    profileEntityAggregator?: SemanticProfileAggregator,
    private readonly passThrough = false,
  ) {
    this.profile = profile;
    this.profileBaseIri = getModelBaseIri(profile.getEntities());
    this.source = source;
    this.profileEntityAggregator = profileEntityAggregator ?? createSemanticProfileAggregator();
    this.allowOnlyProfiledEntities = allowOnlyProfiledEntities;

    Object.assign(this.sourceEntities, source.getAggregatedEntities());
    source.subscribeToChanges((updated, removed) => {
      this.updateSourceEntities(updated, removed);
    });

    this.updateLocalEntities(this.profile.getEntities(), []);
    if (passThrough) {
      for (const entity of Object.values(this.sourceEntities)) {
        this.exposedEntities[entity.id] ??= entity;
      }
    }
    this.profile.subscribeToChanges((changes) => {
      const [updated, removed] = splitEntityChanges(changes);
      const baseIri = getModelBaseIri(this.profile.getEntities());
      const baseIriChanged = baseIri !== this.profileBaseIri;
      this.profileBaseIri = baseIri;
      this.updateLocalEntities(baseIriChanged ? this.profile.getEntities() : updated, removed);
    });

    const profileId = getModelId(this.profile.getEntities());
    if (!profileId) {
      throw new Error("Profile model does not contain a main entity describing the model.");
    }
    this.profileId = profileId;
  }

  setCanAddEntities(canAddEntities: boolean = true): this {
    this.canAddEntities = canAddEntities;
    return this;
  }

  setCanModify(canModify: boolean = true): this {
    this.canModify = canModify;
    return this;
  }

  setCanAddDuplicateProfiles(canAddDuplicateProfiles: boolean = true): this {
    this.canAddDuplicateProfiles = canAddDuplicateProfiles;
    return this;
  }

  canModifyEntity(id: string): boolean {
    return this.canModify && id in this.profileEntities;
  }

  /**
   * When entities from the source model change this function is called.
   */
  private updateSourceEntities(entities: EntityRecord, removed: string[] = []) {
    for (const entity of Object.values(entities)) {
      this.sourceEntities[entity.id] = entity;
    }

    for (const toRemove of removed) {
      delete this.sourceEntities[toRemove];
    }

    const toNotify = new Set<string>();
    const changedIds = [...Object.keys(entities), ...removed];
    for (const changedEntity of changedIds) {
      for (const e of this.dependsOn.getBySecond(changedEntity)) {
        toNotify.add(e);
      }
    }

    // Based on entity dependencies we are notifying the following entities
    this.updateEntities([...toNotify], this.passThrough ? changedIds : []);
  }

  /**
   * When entities from this model (profile) change this function is called.
   */
  private updateLocalEntities(updated: EntityRecord, removed: string[]) {
    for (const entity of Object.values(updated)) {
      if (isMainSemanticModelEntity(entity)) {
        continue;
      }
      this.profileEntities[entity.id] = withAbsoluteIri(entity as SemanticModelEntity, this.profileBaseIri);
    }

    for (const toRemove of removed) {
      delete this.profileEntities[toRemove];
    }

    // We are notifying only the given entities as we first need to process their change
    this.updateEntities([...Object.keys(updated), ...removed]);
  }

  /**
   * Called when there is a change in the source entities or profile entities.
   * @param toUpdate List of aggregated
   */
  private updateEntities(toUpdate: string[], sourceChanges: string[] = []) {
    const changedIds = new Set(sourceChanges);

    let entityId: string | undefined;
    // Newly discovered entities should be at the end to not cause infinite loop by accident
    while ((entityId = toUpdate.pop())) {
      changedIds.add(entityId);
      const entity = this.profileEntities[entityId];

      if (!entity) {
        // Entity is removed
        if (this.entities[entityId]) {
          delete this.entities[entityId];
          this.dependsOn.deleteFirst(entityId);
          toUpdate.push(...this.dependsOn.getBySecond(entityId));
        }
      } else {
        if (isSemanticModelClassProfile(entity)) {
          // todo: we need to handle the case with local classes!
          const profiledEntities = entity.profiling.map((id) => this.entities[id] ?? this.sourceEntities[id]).filter((x) => x) as SemanticModelClass[];
          // Controlled vocabulary assignments are not aggregated
          // themselves (unlike profiling dependencies), so they are
          // resolved directly from the raw profile entities instead of
          // through the aggregated entities.
          const controlledVocabularyAssignments = (entity.controlledVocabularies ?? [])
            .map((id) => this.profileEntities[id] ?? null)
            .filter(isControlledVocabularyAssignment);
          const dependsOn = [
            ...profiledEntities,
            ...controlledVocabularyAssignments,
          ];
          const aggregatedEntity = this.profileEntityAggregator.aggregateSemanticModelClassProfile(entity, dependsOn);
          const updatedEntity = {
            ...aggregatedEntity,
            type: [...aggregatedEntity.type, "class"],
          } satisfies AggregatedProfiledSemanticModelClass;
          this.entities[entity.id] = updatedEntity;
          this.dependsOn.overrideByFirst(entity.id, SemanticClassProfileAggregator.dependencies(entity));
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        } else if (isControlledVocabularyAssignment(entity)) {
          // add controlled vocabulary entities into the aggregation result
          const updatedEntity = entity;
          this.entities[entity.id] = updatedEntity;
          this.dependsOn.deleteFirst(entity.id); // assignment is profile-independent
          // The class profile that owns the assignment is re-aggregated when the assignment is edited,
          // which is not a change of the profile itself.
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        } else if (isSemanticModelRelationshipProfile(entity)) {
          // todo: we need to handle the case with local relations!
          const profiledEntities = entity.ends
            .map((end) => end.profiling)
            .flat()
            .map((id) => this.entities[id] ?? this.sourceEntities[id])
            .filter((x) => x) as SemanticModelRelationship[];
          const aggregatedEntity = this.profileEntityAggregator.aggregateSemanticModelRelationshipProfile(entity, profiledEntities);
          const updatedEntity = {
            ...aggregatedEntity,
            type: [...aggregatedEntity.type, "relationship"],
          } satisfies AggregatedProfiledSemanticModelRelationship;
          this.entities[entity.id] = updatedEntity;
          this.dependsOn.overrideByFirst(entity.id, entity.ends.map((end) => end.profiling).flat());
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        } else if (isSemanticModelClass(entity)) {
          if (!this.allowOnlyProfiledEntities) {
            // ! We do not allow not profiled classes and relationships in the final result
            const updatedEntity = entity;
            this.entities[entity.id] = updatedEntity;
            this.dependsOn.deleteFirst(entity.id); // class is independent
          }
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        } else if (isSemanticModelRelationship(entity)) {
          if (!this.allowOnlyProfiledEntities) {
            const updatedEntity = entity;
            this.entities[entity.id] = updatedEntity;
            this.dependsOn.deleteFirst(entity.id); // relationship is profile-independent
          }
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        } else if (isSemanticModelGeneralization(entity)) {
          const updatedEntity = this.profileEntityAggregator.aggregateSemanticModelGeneralizationProfile(entity);
          this.entities[entity.id] = updatedEntity;
          this.dependsOn.deleteFirst(entity.id); // generalization is profile-independent
          toUpdate.push(...this.dependsOn.getBySecond(entity.id));
        }
      }
    }

    const updated: EntityRecord = {};
    const removed: string[] = [];
    for (const id of changedIds) {
      const entity = this.entities[id] ?? (this.passThrough ? this.sourceEntities[id] : undefined);
      if (entity === this.exposedEntities[id]) continue;
      if (entity) {
        this.exposedEntities[id] = entity;
        updated[id] = entity;
      } else {
        delete this.exposedEntities[id];
        removed.push(id);
      }
    }
    this.subscribers.forEach(subscriber => subscriber(updated, removed));
  }

  /**
   * Searches local profiles for reuse and, when permitted, sources for profiling.
   */
  async search(searchQuery: string): Promise<SemanticModelSearchResult[]> {
    const query = new RegExp(searchQuery, "i");
    const results: SemanticModelSearchResult[] = [];

    const entities = Object.values(this.entities);
    const classes = entities.filter((entity) => isSemanticModelClass(entity)) as SemanticModelClass[];
    const localResults = classes
      .map((cls) => [cls, getSearchRelevance(query, cls)] as [SemanticModelClass, number | false])
      .filter(
        (([_, relevance]) => relevance !== false) as (
          result: [SemanticModelClass, number | false],
        ) => result is [SemanticModelClass, number],
      )
      .sort(([_, a], [__, b]) => a - b);

    for (const [cls] of localResults) {
      results.push({
        ...cls,
        action: { type: "reuse", aggregator: this },
      });
    }

    // Now search for external models
    if (this.canAddEntities && this.canModify) {
      const externalResults = await this.source.search(searchQuery);
      for (const entity of externalResults) {
        if (this.profileEntities[entity.id] ||
          (!this.canAddDuplicateProfiles && this.getByProfiling(entity.id).length > 0)) {
          continue;
        }
        results.push({
          ...entity,
          action: {
            type: "create-profile",
            aggregator: this,
            targetModelId: this.profileId,
            source: entity,
            existingProfileIds: this.getByProfiling(entity.id).map(profile => profile.id),
          },
        });
      }
    }

    return results;
  }

  /**
   * When specific entity from the search is selected, this function shall be called to convert it to the local entity.
   */
  selectSearchResult(result: SemanticModelSearchResult): Entity {
    const { action } = result;
    if (action.aggregator !== this) {
      throw new Error("The search result belongs to another aggregator.");
    }
    if (action.type === "reuse") {
      const entity = this.entities[result.id];
      if (!entity) {
        throw new Error("The selected profile no longer exists.");
      }
      return entity;
    }
    if (action.type !== "create-profile" || action.targetModelId !== this.profileId) {
      throw new Error("This search action is not supported by this application profile.");
    }
    if (!(this.canAddEntities && this.canModify)) {
      throw new Error("Adding entities is not allowed to this application profile.");
    }
    if (!this.canAddDuplicateProfiles && this.getByProfiling(action.source.id).length > 0) {
      throw new Error("A profile of this source entity already exists in this application profile.");
    }
    const sourceEntity = this.source.selectSearchResult(action.source);
    return this.createClassProfile([sourceEntity.id]);
  }

  /**
   * As this is AP, you can only execute operations in this model.
   */
  execOperation(operation: Operation) {
    this.validateOperation(operation);
    this.profile.executeOperation(operation);
  }

  validateOperation(operation: Operation): void {
    validateApplicationProfileOperations(this.profile.getEntities(), [operation], {
      canModify: this.canModify,
      canAddEntities: this.canAddEntities,
      canAddDuplicateProfiles: this.canAddDuplicateProfiles,
    });
  }

  /**
   * We treat profiled entities as not part of this entity surroundings so we only return the direct entities.
   */
  async getSurroundings(localOrExternalEntityId: string): Promise<ExternalSemanticEntity[]> {
    if (this.entities[localOrExternalEntityId]) {
      // This is local entity, process it here

      const collectedEntities = new Set<Entity>();
      for (const entity of Object.values(this.entities)) {
        if (isSemanticModelRelationship(entity)) {
          for (const end of entity.ends) {
            if (end.concept === localOrExternalEntityId) {
              collectedEntities.add(entity);
              entity.ends.forEach((end) => (this.entities[end.concept!] ? collectedEntities.add(this.entities[end.concept!]!) : null));
            }
          }
        }
      }

      return [...collectedEntities].map((entity) => ({
        ...entity,
        originatingModel: [this],
      }));
    } else {
      // This is an external entity, process it in the source
      if (this.canModify && this.canAddEntities) {
        const surroundings = await this.source.getSurroundings(localOrExternalEntityId);
        return surroundings.filter(entity => !isSemanticModelRelationship(entity) ||
          this.canAddDuplicateProfiles || this.getByProfiling(entity.id).length === 0);
      } else {
        return [];
      }
    }
  }

  /**
   * Get hierarchy should only work for local entities as there is no reason to get hierarchy of external entities as they should not be accessible.
   */
  async getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    if (!this.entities[localEntityId]) {
      return null;
    }

    return null; // todo
  }

  /**
   * Shows full hierarchy of given local entity only for use with getSurroundings.
   */
  async getHierarchyForLookup(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    // It is not possible to get hierarchy of external entity as there is no way to get to it.
    if (!this.entities[localEntityId]) {
      return null;
    }

    // Load local profile-generalizations: specific class - generic class
    const generalizations: Map<string, Map<string, SemanticModelGeneralization>> = new Map();
    for (const entity of Object.values(this.entities)) {
      const semanticEntity = entity;
      if (isSemanticModelGeneralization(semanticEntity)) {
        const superClassId = semanticEntity.parent;
        const subClassId = semanticEntity.child;
        if (!generalizations.has(subClassId)) {
          generalizations.set(subClassId, new Map());
        }
        const subClass = generalizations.get(subClassId)!;
        if (!subClass.has(superClassId)) {
          subClass.set(superClassId, entity as SemanticModelGeneralization);
        }
      }
    }

    const fullCompleteHierarchy: Record<string, ExternalSemanticEntity> = {};
    const classProfiles = Object.values(this.entities).filter((entity): entity is SemanticModelClassProfile => isSemanticModelClassProfile(entity));

    const subProfiles: Entity[] = [this.entities[localEntityId] as Entity];
    {
      const lookup: SemanticModelClassProfile[] = [this.entities[localEntityId] as SemanticModelClassProfile];
      let subProfile: SemanticModelClassProfile | undefined;
      while ((subProfile = lookup.pop())) {
        for (const profile of classProfiles) {
          const generalization = generalizations.get(profile.id)?.get(subProfile.id);
          if (generalization) {
            lookup.push(profile);
            subProfiles.push(profile);
            subProfiles.push(generalization);
          } else if (profile.profiling.includes(subProfile.id)) {
            if (!subProfiles.includes(profile)) {
              lookup.push(profile);
              subProfiles.push(profile);
              subProfiles.push(this.getFakeGeneralization(profile.id, subProfile.id));
            }
          }
        }
      }
    }
    subProfiles.forEach(
      (entity) =>
      (fullCompleteHierarchy[entity.id] = {
        ...entity,
        originatingModel: [this],
      }),
    );

    const superProfiles: Entity[] = [this.entities[localEntityId]];
    {
      const lookup: SemanticModelClassProfile[] = [this.entities[localEntityId] as SemanticModelClassProfile];
      let superProfile: SemanticModelClassProfile | undefined;
      while ((superProfile = lookup.pop())) {
        for (const profile of classProfiles) {
          const generalization = generalizations.get(superProfile.id)?.get(profile.id);
          if (generalization) {
            lookup.push(profile);
            superProfiles.push(profile);
            superProfiles.push(generalization);
          } else if (superProfile.profiling.includes(profile.id)) {
            if (!superProfiles.includes(profile)) {
              lookup.push(profile);
              superProfiles.push(profile);
              superProfiles.push(this.getFakeGeneralization(superProfile.id, profile.id));
            }
          }
        }
      }
    }
    superProfiles.map(
      (entity) =>
      (fullCompleteHierarchy[entity.id] = {
        ...entity,
        originatingModel: [this],
      }),
    );

    // Now we need hierarchy for each class profile.
    if (this.canAddEntities && this.canModify) {
      const hierarchyProfiles = [...subProfiles.map((p) => [false, p]), ...superProfiles.map((p) => [true, p])] as [boolean, Entity][];
      for (const [isAncestorNotDescendant, superProfile] of hierarchyProfiles) {
        if (!isSemanticModelClass(superProfile) && !isSemanticModelClassProfile(superProfile)) {
          continue;
        }
        for (const id of (superProfile as SemanticModelClassProfile).profiling) {
          if (this.entities[id]) {
            // We are interested in external entities only
            continue;
          }
          const hierarchy = await this.source.getHierarchyForLookup(id);
          /**
           * VocabularyAggregator returns all its entities for a hierarchy request,
           * even when another vocabulary owns the requested class. Check for the
           * profiled class itself before adding these entities and the generalization
           * connecting the local profile to that class.
           */
          if (!hierarchy?.some(entity => entity.id === id)) {
            continue;
          }
          hierarchy.map((entity) => (fullCompleteHierarchy[entity.id] = entity));
          hierarchy.filter((entity) => isSemanticModelClass(entity)).forEach((entity) => (entity.viaExternalEntity = id));

          const generalization = isAncestorNotDescendant
            ? this.getFakeGeneralization(superProfile.id, id)
            : this.getFakeGeneralization(id, superProfile.id);
          fullCompleteHierarchy[generalization.id] = {
            ...generalization,
            originatingModel: [this],
          };
        }
      }
    }

    return Object.values(fullCompleteHierarchy);
  }

  getLocalEntity(id: string): Entity | null {
    return this.exposedEntities[id] ?? null;
  }

  subscribeToChanges(callback: (updated: EntityRecord, removed: string[]) => void) {
    this.subscribers.add(callback);
  }

  getAggregatedEntities(): EntityRecord {
    return this.exposedEntities;
  }

  /**
   * Mainly for subseting the entities
   */
  externalEntityToLocalForHierarchyExtension(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelClass>,
    isEntityMoreGeneral: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    if (entity.id in this.entities) {
      // Already as the profile
      // No need to extend in any way
      return this.entities[entity.id]!;
    }

    if (!(this.canAddEntities && this.canModify)) {
      throw new Error("Adding entities is not allowed to this application profile.");
    }

    const localFromEntity = this.entities[fromEntity] as AggregatedProfiledSemanticModelClass;

    // Get the from entity from the source model
    const fromEntityFromSource = localFromEntity.profiling[0]; // todo

    // Get the entity from the source model
    const entityFromSource = this.source.externalEntityToLocalForHierarchyExtension(fromEntityFromSource!, entity, isEntityMoreGeneral, sourceSemanticModel);

    // Create the profile
    return this.canAddDuplicateProfiles
      ? this.createClassProfile([entityFromSource.id])
      : this.createOrReuseClassProfile([entityFromSource.id]);
  }

  externalEntityToLocalForSurroundings(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelRelationship>,
    direction: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    if (this.entities[entity.id]) {
      // The relation is already in the model, use the existing one
      return this.entities[entity.id]!;
    }

    if (!(this.canAddEntities && this.canModify)) {
      throw new Error("Adding entities is not allowed to this application profile.");
    }

    if (!this.canAddDuplicateProfiles && this.getByProfiling(entity.id).length > 0) {
      throw new Error("A profile of this source entity already exists in this application profile.");
    }

    const startEndId = entity.ends[direction ? 0 : 1]!.concept;
    const startEnd = sourceSemanticModel.find((e) => e.id === startEndId && e.viaExternalEntity) as ExternalSemanticEntity<SemanticModelClass>;
    const viaExternalEntity = startEnd?.viaExternalEntity;
    if (!viaExternalEntity) {
      throw new Error("The source class for the selected relationship is missing.");
    }

    // Get local relation from the source model
    const sourceEntity = this.source.externalEntityToLocalForSurroundings(
      viaExternalEntity,
      entity,
      direction,
      sourceSemanticModel,
    ) as SemanticModelRelationship;

    // Create profile for the class if it is really a class

    const isAttribute = isSemanticModelRelationPrimitive(entity);
    const conceptId = sourceEntity.ends[direction ? 1 : 0]!.concept;
    const classProfileId = isAttribute ? conceptId : this.createOrReuseClassProfile([conceptId!]).id;

    // Create the relationship
    if (direction) {
      return this.createRelationshipProfile(fromEntity, classProfileId!, [sourceEntity.id]);
    } else {
      return this.createRelationshipProfile(classProfileId!, fromEntity, [sourceEntity.id]);
    }
  }

  private createRelationshipProfile(firstEnd: string, secondEnd: string, profiling: string[]) {
    const firstProfiled = profiling[0]!;
    // @ts-ignore bad typing
    const firstProfiledEntity = this.sourceEntities[firstProfiled] as SemanticModelRelationship | SemanticModelRelationshipProfile;

    const operation = this.operationFactory.createRelationshipProfile({
      ends: [
        {
          iri: iriGetLastChunk(firstProfiledEntity.ends[0]!.iri),
          name: null,
          nameFromProfiled: firstProfiled,
          description: null,
          descriptionFromProfiled: firstProfiled,
          usageNote: null,
          usageNoteFromProfiled: isSemanticModelRelationshipProfile(firstProfiledEntity) ? firstProfiled : null,
          concept: firstEnd,
          cardinality: firstProfiledEntity.ends[0]!.cardinality ?? [0, null], // todo intersection
          profiling: [],
          externalDocumentationUrl: null,
          tags: [],
          order: null,
        },
        {
          iri: iriGetLastChunk(firstProfiledEntity.ends[1]!.iri),
          name: null,
          nameFromProfiled: firstProfiled,
          description: null,
          descriptionFromProfiled: firstProfiled,
          usageNote: null,
          usageNoteFromProfiled: isSemanticModelRelationshipProfile(firstProfiledEntity) ? firstProfiled : null,
          concept: secondEnd,
          cardinality: firstProfiledEntity.ends[1]!.cardinality ?? [0, null], // todo intersection
          profiling,
          externalDocumentationUrl: null,
          tags: [],
          order: null,
        },
      ],
    });
    this.execOperation(operation);

    return this.entities[operation.entity.id] as AggregatedProfiledSemanticModelRelationship;
  }

  /**
   * This function tries to reuse the first class that suits the given profiling.
   */
  private createOrReuseClassProfile(profiling: string[]): AggregatedProfiledSemanticModelClass {
    const suitableClassProfile = Object.values(this.entities).find((entity) => {
      if (!isSemanticModelClassProfile(entity)) {
        return false;
      }
      const thisProfiling = entity.profiling;
      return this.canAddDuplicateProfiles
        ? thisProfiling.length === profiling.length && thisProfiling.every((p) => profiling.includes(p))
        : profiling.every(p => thisProfiling.includes(p));
    });

    if (suitableClassProfile) {
      return suitableClassProfile as AggregatedProfiledSemanticModelClass;
    }

    return this.createClassProfile(profiling);
  }

  private createClassProfile(profiling: string[]): AggregatedProfiledSemanticModelClass {
    const firstProfiled = profiling[0]!;
    if (profiling.some(id => this.profileEntities[id])) {
      throw new Error("Profiling an entity in the same application profile is not allowed.");
    }
    const firstProfiledEntity = this.sourceEntities[firstProfiled] as SemanticModelClass | SemanticModelClassProfile;

    const operation = this.operationFactory.createClassProfile({
      iri: iriGetLastChunk(firstProfiledEntity.iri),
      name: null,
      nameFromProfiled: firstProfiled,
      description: null,
      descriptionFromProfiled: firstProfiled,
      usageNote: null,
      usageNoteFromProfiled: isSemanticModelClassProfile(firstProfiledEntity) ? firstProfiled : null,
      profiling,
      externalDocumentationUrl: null,
      tags: [],
      order: null,
      controlledVocabularies: [],
    });
    this.execOperation(operation);

    return this.entities[operation.entity.id] as AggregatedProfiledSemanticModelClass;
  }

  private getFakeGeneralization(child: string, parent: string): SemanticModelGeneralization {
    const generalization = {
      type: ["generalization"],
      iri: null,
      id: `https://dataspecer.com/aggregator/profile-to-generalization?child=${encodeURIComponent(child)}&parent=${encodeURIComponent(parent)}`,
      child,
      parent,
    } as SemanticModelGeneralization;

    return generalization;
  }

  /**
   * Returns entities that profile entity by its id.
   * Can be used to find a profile of given entity.
   */
  getByProfiling(id: string): Entity[] {
    return Object.values(this.profileEntities)
      .filter(entity => getProfiledEntityIds(entity).includes(id))
      .map(entity => this.entities[entity.id])
      .filter((entity): entity is Entity => entity !== undefined);
  }
}
