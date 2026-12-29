import type { EntityRecord, Entity, EntityIdentifier } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import type { Operation } from "@dataspecer/core/operation";
import { SemanticModelClass, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";

/**
 * A concept offered while exploring source vocabularies from the structure editor.
 */
export type ExternalSemanticEntity<T extends Entity = Entity> = T & {
  /** Aggregators that route selection of this concept back to its source. */
  originatingModel: SemanticModelAggregatorEditor[];
  viaExternalEntity?: string;
};

/**
 * A class offered for selection together with the action that makes it available.
 */
export type SemanticModelSearchResult = SemanticModelClass & {
  action: SemanticModelSearchAction;
};

/**
 * Search action represents what needs to happen when a search result is
 * actually used.
 */
export type SemanticModelSearchAction = {
  aggregator: SemanticModelAggregatorEditor;
} & (
  | { type: "reuse" }
  | { type: "load-external-entity" }
  | {
      type: "create-profile";
      targetModelId: ModelIdentifier;
      source: SemanticModelSearchResult;
      /** Immediate-source profiles present when this choice was offered. */
      existingProfileIds: EntityIdentifier[];
    }
);

/**
 * Aggregated semantic entities of a specification, with changes as its models evolve.
 * Consumers use this view to read the effective values inherited through vocabularies
 * and application profiles and keep their own views up to date.
 */
export interface SemanticModelAggregator {
  /** Live read projection. Treat this record and its entities as read-only. */
  getAggregatedEntities(): EntityRecord;
  subscribeToChanges(callback: (updated: EntityRecord, removed: string[]) => void): void;
  /** Looks up an effective entity in this view; does not imply ownership or writability. */
  getLocalEntity(id: string): Entity | null;
}

/**
 * Interface for the aggregator on top of a given semantic model. It provides
 * methods mainly for the structure editor that allow writing to the semantic model.
 *
 * A user can build a structure model directly, with the application profile
 * created automatically as they select concepts to use in the structure model.
 * This interface supports finding those concepts and adding their profiles.
 *
 * Search, class hierarchy, and surroundings offer entities from eligible
 * sources according to the editor's write permissions. Manually created
 * profiles can resolve and inherit values from every aggregated source.
 */
export interface SemanticModelAggregatorEditor extends SemanticModelAggregator {
  /** Whether the editor may modify this entity in its application profile. */
  canModifyEntity(id: string): boolean;

  /**
   * Performs a search for a class that can be used in structure model. This
   * does not mean that the class is already present in the application profile.
   * You then need to call {@link selectSearchResult} to actually use the
   * result.
   */
  search(searchQuery: string): Promise<SemanticModelSearchResult[]>;

  /**
   * This method ensures that the class is properly defined in the model and if
   * not, it will be created. Use this method if user decides to use the search
   * result.
   */
  selectSearchResult(result: SemanticModelSearchResult): Entity;

  /**
   * Returns the full hierarchy for entity that is local for this model.
   * Returned entities, however, can be from external models.
   * If the entity does not exist in the model, null is returned.
   */
  getHierarchy(localEntityId: string): Promise<ExternalSemanticEntity[] | null>;
  getHierarchyForLookup(localEntityId: string): Promise<ExternalSemanticEntity[] | null>;

  /**
   * Returns the surroundings for either local, or external entity.
   * The returned entities may be from local or external models.
   */
  getSurroundings(localOrExternalEntityId: string): Promise<ExternalSemanticEntity[]>;

  externalEntityToLocalForSurroundings(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelRelationship>,
    direction: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity;
  externalEntityToLocalForHierarchyExtension(
    fromEntity: string,
    entity: ExternalSemanticEntity<SemanticModelClass>,
    isEntityMoreGeneral: boolean,
    sourceSemanticModel: ExternalSemanticEntity[],
  ): Entity;

  execOperation(operation: Operation): void;
}
