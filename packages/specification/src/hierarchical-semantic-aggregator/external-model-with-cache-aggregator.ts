import type { Operation } from "@dataspecer/core/operation";
import type { EntityRecord, Entity } from "@dataspecer/core/entity-model";
import { isMainSemanticModelEntity, isSemanticModelClass, SemanticModelClass, SemanticModelEntity, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { createClass, createRelationship } from "@dataspecer/core-v2/semantic-model/operations";
import { copyInheritanceToModel } from "./utils/copy-inheritance-to-model.ts";
import { ExternalSemanticEntity, SemanticModelAggregatorEditor, SemanticModelSearchResult } from "./interfaces.ts";
import { EntityModel, splitEntityChanges } from "./utils/entity-model.ts";

export interface SourceSemanticModelInterface {
  search(searchQuery: string): Promise<SemanticModelClass[]>;
  getSurroundings(iri: string): Promise<SemanticModelEntity[]>;
  getFullHierarchy(iri: string): Promise<SemanticModelEntity[]>;
}

/**
 * Aggregates external semantic model with its cache.
 */
export class ExternalModelWithCacheAggregator implements SemanticModelAggregatorEditor {
  /**
   * Regular semantic model that is used as a cache for the external model that
   * must be queried.
   */
  private readonly cacheSemanticModel: EntityModel;

  /**
   * External semantic model that must be queried to obtain data.
   */
  private readonly externalSemanticModel: SourceSemanticModelInterface;

  private readonly aggregatedEntities: EntityRecord = {};
  private readonly subscribers: Set<(updated: EntityRecord, removed: string[]) => void> = new Set();

  constructor(cacheSemanticModel: EntityModel, externalSemanticModel: SourceSemanticModelInterface) {
    this.cacheSemanticModel = cacheSemanticModel;
    this.externalSemanticModel = externalSemanticModel;

    this.updateEntities(this.cacheSemanticModel.getEntities(), []);
    this.cacheSemanticModel.subscribeToChanges((changes) => {
      const [updated, removed] = splitEntityChanges(changes);
      this.updateEntities(updated, removed);
    });
  }

  /**
   * Helper function to trigger update of entities
   */
  private updateEntities(updated: EntityRecord, removed: string[]) {
    const toChanged: EntityRecord = {};
    const toRemoved: string[] = [];

    for (const entity of Object.values(updated)) {
      if (isMainSemanticModelEntity(entity)) {
        continue;
      }
      const update = entity;
      this.aggregatedEntities[entity.id] = update;
      toChanged[entity.id] = update;
    }

    for (const id of removed) {
      delete this.aggregatedEntities[id];
      toRemoved.push(id);
    }

    this.subscribers.forEach((subscriber) => subscriber(toChanged, toRemoved));
  }

  async search(searchQuery: string): Promise<SemanticModelSearchResult[]> {
    return (await this.externalSemanticModel.search(searchQuery)).map(entity => ({
      ...entity,
      action: { type: "load-external-entity", aggregator: this },
    }));
  }

  selectSearchResult(entity: SemanticModelSearchResult): Entity {
    if (entity.action.aggregator !== this || entity.action.type !== "load-external-entity") {
      throw new Error("This search result does not belong to this external vocabulary.");
    }
    // We need to create a class if not exists
    const { action, ...cls } = entity;
    const iri = cls.iri;

    let foundEntity = Object.values(this.cacheSemanticModel.getEntities()).find((entity) => isSemanticModelClass(entity) && entity.iri === iri) as SemanticModelClass | undefined;
    if (!foundEntity) {
      // The cache reuses the id of the external entity, so we don't need to
      // wait for the operation to be observed back to know the new id.
      const op = createClass(cls);
      this.cacheSemanticModel.executeOperation(op);
      foundEntity = this.cacheSemanticModel.getEntities()[cls.id] as SemanticModelClass;
    }

    return this.aggregatedEntities[foundEntity.id]!;
  }

  async getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[]> {
    const pim = this.aggregatedEntities[localEntityId] as SemanticModelClass;
    if (!pim) {
      return [];
      throw new Error(`getHierarchy work for local entities only.` + localEntityId);
    }
    const entities = await this.externalSemanticModel.getFullHierarchy(pim.iri!);
    return this.transformEntities(entities);
  }

  getHierarchyForLookup(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    return this.getHierarchy(localEntityId);
  }

  async getSurroundings(localOrExternalEntityId: string): Promise<ExternalSemanticEntity[]> {
    const maybePim = this.aggregatedEntities[localOrExternalEntityId];
    if (maybePim && isSemanticModelClass(maybePim)) {
      const entities = await this.externalSemanticModel.getSurroundings(maybePim.iri!);
      return this.transformEntities(entities);
    } else {
      const entities = await this.externalSemanticModel.getSurroundings(localOrExternalEntityId);
      return this.transformEntities(entities);
    }
  }

  /**
   * Somehow creates an entity from
   * true means that the [0] end should be extended by hierarchy
   */
  externalEntityToLocalForSurroundings(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelRelationship>,
    direction: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    const sourceModel = sourceSemanticModel.map(({ originatingModel, viaExternalEntity, ...entity }) => entity);

    // Create path from the entity to the first end
    copyInheritanceToModel(this.cacheSemanticModel, sourceModel, fromEntity, entity.ends[direction ? 0 : 1]!.concept!);

    // Create the other end
    const conceptId = entity.ends[direction ? 1 : 0]!.concept;
    const concept = conceptId ? sourceModel.find((e) => e.id === conceptId) : null;
    if (concept && !this.cacheSemanticModel.getEntities()[conceptId!]) {
      const op = createClass(concept);
      this.cacheSemanticModel.executeOperation(op);
    }

    // Create the relationship
    if (!this.cacheSemanticModel.getEntities()[entity.id]) {
      const { originatingModel, viaExternalEntity, ...relationship } = entity;
      const op = createRelationship(relationship);
      this.cacheSemanticModel.executeOperation(op);
    }

    return this.aggregatedEntities[entity.id]!;
  }

  execOperation(operation: Operation) {
    return this.cacheSemanticModel.executeOperation(operation);
  }

  private transformEntities(entities: SemanticModelEntity[]): ExternalSemanticEntity[] {
    return entities.map((entity) => ({
      ...entity,
      originatingModel: [],
    }));
  }

  externalEntityToLocalForHierarchyExtension(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelClass>,
    isEntityMoreGeneral: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    const sourceModel = sourceSemanticModel.map(({ originatingModel, viaExternalEntity, ...entity }) => entity);
    if (isEntityMoreGeneral) {
      copyInheritanceToModel(this.cacheSemanticModel, sourceModel, fromEntity, entity.id);
    } else {
      copyInheritanceToModel(this.cacheSemanticModel, sourceModel, entity.id, fromEntity);
    }
    return this.aggregatedEntities[entity.id]!;
  }

  getLocalEntity(id: string): Entity | null {
    return this.aggregatedEntities[id] ?? null;
  }

  canModifyEntity(_id: string): boolean {
    return false;
  }

  getAggregatedEntities(): EntityRecord {
    return this.aggregatedEntities;
  }

  subscribeToChanges(callback: (updated: EntityRecord, removed: string[]) => void) {
    this.subscribers.add(callback);
  }
}
