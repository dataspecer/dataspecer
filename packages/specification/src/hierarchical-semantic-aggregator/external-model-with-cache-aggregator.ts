import type { Entity } from "@dataspecer/core/entity-model";
import { isSemanticModelClass, SemanticModelClass, SemanticModelEntity, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { createClass, createRelationship } from "@dataspecer/core-v2/semantic-model/operations";
import { copyInheritanceToModel } from "./utils/copy-inheritance-to-model.ts";
import { ExternalSemanticEntity, SemanticModelSearchResult } from "./interfaces.ts";
import { EntityModel } from "./utils/entity-model.ts";
import { VocabularyAggregator } from "./vocabulary-aggregator.ts";

export interface SourceSemanticModelInterface {
  search(searchQuery: string): Promise<SemanticModelClass[]>;
  getSurroundings(iri: string): Promise<SemanticModelEntity[]>;
  getFullHierarchy(iri: string): Promise<SemanticModelEntity[]>;
}

/**
 * Aggregates external semantic model with its cache.
 */
export class ExternalModelWithCacheAggregator extends VocabularyAggregator {
  constructor(cacheSemanticModel: EntityModel, private readonly externalSemanticModel: SourceSemanticModelInterface) {
    super(cacheSemanticModel, null);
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

    let foundEntity = Object.values(this.vocabulary.getEntities()).find((entity) => isSemanticModelClass(entity) && entity.iri === iri) as SemanticModelClass | undefined;
    if (!foundEntity) {
      // The cache reuses the id of the external entity, so we don't need to
      // wait for the operation to be observed back to know the new id.
      const op = createClass(cls);
      this.vocabulary.executeOperation(op);
      foundEntity = this.vocabulary.getEntities()[cls.id] as SemanticModelClass;
    }

    return this.getLocalEntity(foundEntity.id)!;
  }

  async getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[]> {
    const pim = this.getLocalEntity(localEntityId) as SemanticModelClass | null;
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
    const maybePim = this.getLocalEntity(localOrExternalEntityId);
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
    copyInheritanceToModel(this.vocabulary, sourceModel, fromEntity, entity.ends[direction ? 0 : 1]!.concept!);

    // Create the other end
    const conceptId = entity.ends[direction ? 1 : 0]!.concept;
    const concept = conceptId ? sourceModel.find((e) => e.id === conceptId) : null;
    if (concept && !this.vocabulary.getEntities()[conceptId!]) {
      const op = createClass(concept);
      this.vocabulary.executeOperation(op);
    }

    // Create the relationship
    if (!this.vocabulary.getEntities()[entity.id]) {
      const { originatingModel, viaExternalEntity, ...relationship } = entity;
      const op = createRelationship(relationship);
      this.vocabulary.executeOperation(op);
    }

    return this.getLocalEntity(entity.id)!;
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
      copyInheritanceToModel(this.vocabulary, sourceModel, fromEntity, entity.id);
    } else {
      copyInheritanceToModel(this.vocabulary, sourceModel, entity.id, fromEntity);
    }
    return this.getLocalEntity(entity.id)!;
  }
}
