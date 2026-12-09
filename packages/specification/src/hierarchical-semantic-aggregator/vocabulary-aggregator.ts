import type { Operation } from "@dataspecer/core/operation";
import type { EntityRecord, Entity } from "@dataspecer/core/entity-model";
import { isMainSemanticModelEntity, isSemanticModelClass, isSemanticModelRelationship, SemanticModelClass, SemanticModelEntity, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { ExternalSemanticEntity, SemanticModelAggregatorEditor, SemanticModelSearchResult } from "./interfaces.ts";
import { getSearchRelevance } from "./utils/get-search-relevance.ts";
import { withAbsoluteIri } from "@dataspecer/core-v2/semantic-model/utils";
import { createDefaultNoProfileAggregator, NoProfileAggregator } from "./utils/no-profile-aggregator.ts";
import { EntityModel, getModelBaseIri, splitEntityChanges } from "./utils/entity-model.ts";

export class VocabularyAggregator implements SemanticModelAggregatorEditor {
  private readonly entities: EntityRecord = {};
  private readonly subscribers: Set<(updated: EntityRecord, removed: string[]) => void> = new Set();
  private baseIri: string;

  constructor(protected readonly vocabulary: EntityModel, private readonly noProfileAggregator: NoProfileAggregator | null = createDefaultNoProfileAggregator()) {
    this.baseIri = noProfileAggregator ? getModelBaseIri(vocabulary.getEntities()) : "";

    this.updateLocalEntities(this.vocabulary.getEntities(), []);
    this.vocabulary.subscribeToChanges((changes) => {
      const [updated, removed] = splitEntityChanges(changes);
      const baseIri = noProfileAggregator ? getModelBaseIri(this.vocabulary.getEntities()) : "";
      const baseIriChanged = baseIri !== this.baseIri;
      this.baseIri = baseIri;
      this.updateLocalEntities(baseIriChanged ? this.vocabulary.getEntities() : updated, removed);
    });
  }

  /**
   * When entities from this model (profile) change this function is called.
   */
  private updateLocalEntities(updated: EntityRecord, removed: string[]) {
    const toUpdate: EntityRecord = {};
    for (const entity of Object.values(updated)) {
      if (isMainSemanticModelEntity(entity)) {
        continue;
      }
      let update = entity;
      if (this.noProfileAggregator) {
        const absolute = withAbsoluteIri(entity as SemanticModelEntity, this.baseIri);
        update = absolute;
        if (isSemanticModelClass(absolute)) {
          update = this.noProfileAggregator.aggregateSemanticModelClass(absolute);
        } else if (isSemanticModelRelationship(absolute)) {
          update = this.noProfileAggregator.aggregateSemanticModelRelationship(absolute);
        }
      }
      this.entities[entity.id] = update;
      toUpdate[entity.id] = update;
    }

    for (const toRemove of removed) {
      delete this.entities[toRemove];
    }

    this.notifySubscribers(toUpdate, removed);
  }

  /**
   * Notifies all subscribers about the change that is already in entities.
   */
  private notifySubscribers(changed: typeof this.entities, removed: (keyof typeof this.entities)[]) {
    this.subscribers.forEach((subscriber) => subscriber(changed, removed));
  }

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

    return results;
  }

  selectSearchResult(result: SemanticModelSearchResult): Entity {
    if (result.action.aggregator !== this || result.action.type !== "reuse") {
      throw new Error("This search result does not belong to this vocabulary.");
    }
    const entity = this.entities[result.id];
    if (!entity) {
      throw new Error("The selected class no longer exists.");
    }
    return entity;
  }

  execOperation(operation: Operation) {
    this.vocabulary.executeOperation(operation);
  }

  /**
   * We treat profiled entities as not part of this entity surroundings so we only return the direct entities.
   */
  async getSurroundings(localOrExternalEntityId: string): Promise<ExternalSemanticEntity[]> {
    return Object.values(this.entities).map((entity) => ({
      ...entity,
      originatingModel: [this],
    }));
  }

  /**
   * Get hierarchy should only work for local entities as there is no reason to get hierarchy of external entities as they should not be accessible.
   */
  getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    return this.getSurroundings(localEntityId);
  }

  /**
   * Shows full hierarchy of given local entity only for use with getSurroundings.
   */
  async getHierarchyForLookup(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    return this.getHierarchy(localEntityId);
  }

  getLocalEntity(id: string): Entity | null {
    return this.entities[id] ?? null;
  }

  canModifyEntity(_id: string): boolean {
    return false;
  }

  subscribeToChanges(callback: (updated: EntityRecord, removed: string[]) => void) {
    this.subscribers.add(callback);
  }

  getAggregatedEntities(): EntityRecord {
    return this.entities;
  }

  externalEntityToLocalForHierarchyExtension(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelClass>,
    isEntityMoreGeneral: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    return this.entities[entity.id]!;
  }

  externalEntityToLocalForSurroundings(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelRelationship>,
    direction: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    return this.entities[entity.id]!;
  }
}
