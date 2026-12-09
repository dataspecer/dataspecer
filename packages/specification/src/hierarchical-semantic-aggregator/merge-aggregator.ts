import type { Operation } from "@dataspecer/core/operation";
import type { EntityRecord, Entity } from "@dataspecer/core/entity-model";
import { SemanticModelClass, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { SemanticEntityIdMerger, StrongerWinsSemanticEntityIdMerger } from "@dataspecer/core-v2/semantic-model/merge/merger";
import { ExternalSemanticEntity, SemanticModelAggregatorEditor, SemanticModelSearchResult } from "./interfaces.ts";
import { TupleSet } from "./utils/tuple-set.ts";

/**
 * Merges multiple semantic model aggregators into one. It has some limitations
 * such as it cannot resolve external hierarchy queries across multiple models.
 *
 * todo: it should be possible to implement heuristics for this if we knew which
 *  model is external and which is not.
 */
export class MergeAggregator implements SemanticModelAggregatorEditor {
  /**
   * Aggregated entities by this model - the final result.
   */
  private readonly entities: EntityRecord = {};
  private readonly entityToModel: TupleSet<string, SemanticModelAggregatorEditor> = new TupleSet();
  private readonly entitiesInModels: Map<SemanticModelAggregatorEditor, EntityRecord> = new Map();

  private readonly subscribers: Set<(updated: EntityRecord, removed: string[]) => void> = new Set();

  private readonly semanticEntityIdMerger: SemanticEntityIdMerger = new StrongerWinsSemanticEntityIdMerger();

  /**
   * All models contribute entities and live updates to the merged view.
   * Search, class hierarchy, and surroundings query only the selection sources.
   * By default every model is a selection source.
   */
  constructor(
    private readonly models: SemanticModelAggregatorEditor[],
    private readonly selectionSources: SemanticModelAggregatorEditor[] = models,
  ) {
    this.models.forEach((model) => {
      this.entitiesInModels.set(model, {});
      this.update(model, model.getAggregatedEntities(), []);
      model.subscribeToChanges((updated, removed) => {
        this.update(model, updated, removed);
      });
    });
  }

  externalEntityToLocalForSurroundings(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelRelationship>,
    direction: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    const [sourceEntity, parentModel] = this.getSourceEntity(entity);
    const sourceEntities = sourceSemanticModel.map((entity) => this.getSourceEntity(entity)[0]);
    const result = parentModel.externalEntityToLocalForSurroundings(fromEntity, sourceEntity, direction, sourceEntities);
    return this.entities[result.id]!;
  }

  externalEntityToLocalForHierarchyExtension(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelClass>,
    isEntityMoreGeneral: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity {
    const [sourceEntity, parentModel] = this.getSourceEntity(entity);
    const sourceEntities = sourceSemanticModel.map((entity) => this.getSourceEntity(entity)[0]);
    const result = parentModel.externalEntityToLocalForHierarchyExtension(fromEntity, sourceEntity, isEntityMoreGeneral, sourceEntities);
    return this.entities[result.id]!;
  }

  execOperation(operation: Operation) {
    if (this.models.length > 1) {
      throw new Error("Operation execution is not supported for multiple models");
    }

    this.models[0]!.execOperation(operation);
  }

  /**
   * Called when source model changes - updates local entities.
   */
  private update(model: SemanticModelAggregatorEditor, changed: EntityRecord, removed: string[]) {
    Object.keys(changed).forEach((id) => this.entityToModel.add(id, model));
    removed.forEach((id) => this.entityToModel.delete(id, model));
    Object.assign(this.entitiesInModels.get(model)!, changed);
    removed.forEach((id) => delete this.entitiesInModels.get(model)![id]);

    // Now we can update the final result
    const toProcess = [...Object.keys(changed), ...removed];
    const updated = {} as EntityRecord;
    const removedFinal = [];
    for (const entity of toProcess) {
      // Keep tie-breaking independent of the order in which models changed.
      const owners = this.entityToModel.getByFirst(entity);
      const owningModels = this.models.filter(model => owners.includes(model));
      if (owningModels.length === 0) {
        delete this.entities[entity];
        removedFinal.push(entity);
      } else {
        const allEntities = owningModels.map((model) => this.entitiesInModels.get(model)![entity]!);

        const result = this.semanticEntityIdMerger.merge(allEntities);
        this.entities[entity] = result;
        updated[entity] = result;
      }
    }

    this.notifySubscribers(updated, removedFinal);
  }

  /**
   * Notifies all subscribers about the change that is already in entities.
   */
  private notifySubscribers(changed: typeof this.entities, removed: (keyof typeof this.entities)[]) {
    this.subscribers.forEach((subscriber) => subscriber(changed, removed));
  }

  async search(searchQuery: string): Promise<SemanticModelSearchResult[]> {
    return (await Promise.all(this.selectionSources.map(model => model.search(searchQuery)))).flat();
  }

  selectSearchResult(result: SemanticModelSearchResult): Entity {
    const aggregator = result.action.aggregator;
    if (!this.containsAggregator(aggregator)) {
      throw new Error("The search result does not belong to any merged model.");
    }
    const entity = aggregator.selectSearchResult(result);
    return this.entities[entity.id]!;
  }

  private containsAggregator(aggregator: SemanticModelAggregatorEditor): boolean {
    return this.models.some(model => model === aggregator ||
      (model instanceof MergeAggregator && model.containsAggregator(aggregator)));
  }

  async getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    const finalResults = [];
    for (const model of this.selectionSources) {
      const result = await model.getHierarchy(localEntityId);
      if (result) {
        finalResults.push(
          ...result.map((entity) => ({
            ...entity,
            originatingModel: [...entity.originatingModel, model],
          })),
        );
      }
    }
    return finalResults;
  }

  async getHierarchyForLookup(localEntityId: string): Promise<ExternalSemanticEntity[] | null> {
    const finalResults = [];
    for (const model of this.selectionSources) {
      const result = await model.getHierarchyForLookup(localEntityId);
      if (result) {
        finalResults.push(
          ...result.map((entity) => ({
            ...entity,
            originatingModel: [...entity.originatingModel, model],
          })),
        );
      }
    }
    return finalResults;
  }

  async getSurroundings(localOrExternalEntityId: string): Promise<ExternalSemanticEntity[]> {
    const finalResults = [];
    for (const model of this.selectionSources) {
      const result = await model.getSurroundings(localOrExternalEntityId);
      if (result) {
        finalResults.push(
          ...result.map((entity) => ({
            ...entity,
            originatingModel: [...entity.originatingModel, model],
          })),
        );
      }
    }
    return finalResults;
  }

  private getSourceEntity<T extends Entity>(entity: ExternalSemanticEntity<T>): [ExternalSemanticEntity<T>, SemanticModelAggregatorEditor] {
    const sourceEntity = {
      ...entity,
      originatingModel: entity.originatingModel.slice(0, -1),
    };

    const parentModel = entity.originatingModel[entity.originatingModel.length - 1];
    if (!parentModel) {
      throw new Error("The external entity is missing its source aggregator.");
    }

    return [sourceEntity, parentModel];
  }

  getLocalEntity(id: string): Entity | null {
    return this.entities[id] ?? null;
  }

  canModifyEntity(id: string): boolean {
    return this.models.some(model => model.canModifyEntity(id));
  }

  subscribeToChanges(callback: (updated: EntityRecord, removed: string[]) => void) {
    this.subscribers.add(callback);
  }

  getAggregatedEntities(): EntityRecord {
    return this.entities;
  }
}
