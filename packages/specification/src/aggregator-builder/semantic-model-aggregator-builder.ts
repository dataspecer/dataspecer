import type { Operation } from "@dataspecer/core/operation";
import type { ApplicationProfileEditingOptions } from "../hierarchical-semantic-aggregator/application-profile-editing.ts";
import {
  ApplicationProfileAggregator,
  EntityModel,
  ExternalModelWithCacheAggregator,
  MergeAggregator,
  SemanticModelAggregatorEditor,
  SemanticModelAggregator,
  VocabularyAggregator,
} from "../hierarchical-semantic-aggregator/index.ts";
import { getSemanticModelMainEntity, isCachedSubgraph, isRdfsSnapshot } from "@dataspecer/core-v2/semantic-model/concepts";
import type { EntityChange, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import { isApplicationProfileHierarchyEntity, isSpecificationHierarchyEntity, isVocabularyHierarchyEntity, type ModelHierarchyEntity, type SpecificationHierarchyEntity } from "@dataspecer/model-hierarchy";
import { getProvidedSourceSemanticModel } from "./cim-adapter.ts";

/**
 * Determines which concepts a specification exposes to its consumers.
 */
export interface SemanticModelAggregatorBuilderOptions {
  /**
   * Includes local vocabularies and external dependencies in the root output.
   */
  forcePassThrough?: boolean;
}

/** Determines how concept selection can enrich the specification's application profile. */
export interface SemanticModelAggregatorEditorBuilderOptions extends SemanticModelAggregatorBuilderOptions, ApplicationProfileEditingOptions {}

/** Returns the effective semantic entities of a specification at the given model state. */
export function aggregate(
  specificationId: ModelIdentifier,
  hierarchy: EntityRecord<ModelHierarchyEntity>,
  models: Record<ModelIdentifier, EntityRecord>,
  options?: SemanticModelAggregatorBuilderOptions,
): EntityRecord {
  return build(specificationId, hierarchy, models, undefined, options).getAggregatedEntities();
}

/**
 * Builds a view of the effective semantic entities of a specification.
 * Supplying onChange keeps the view up to date as model entities change.
 * Changes to the model hierarchy require a new view.
 */
export function build(
  specificationId: ModelIdentifier,
  hierarchy: EntityRecord<ModelHierarchyEntity>,
  models: Record<ModelIdentifier, EntityRecord>,
  onChange?: (changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void,
  options?: SemanticModelAggregatorBuilderOptions,
): SemanticModelAggregator {
  return new SemanticModelAggregatorBuilder(specificationId, hierarchy, models, onChange, undefined, {
    ...options, canAddEntities: false, canModify: false,
  }).build();
}

/**
 * Builds an editor for selecting concepts and enriching a specification's
 * application profile. Operations are sent to the corresponding semantic models;
 * their resulting changes keep the aggregated view up to date through onChange.
 * Selection requires executeOperation to deliver those changes synchronously
 * through onChange before returning, so dependent operations can read the result.
 */
export function buildForEditing(
  specificationId: ModelIdentifier,
  hierarchy: EntityRecord<ModelHierarchyEntity>,
  models: Record<ModelIdentifier, EntityRecord>,
  onChange: ((changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void) | undefined,
  executeOperation: (modelId: ModelIdentifier, operation: Operation) => void,
  options?: SemanticModelAggregatorEditorBuilderOptions,
): SemanticModelAggregatorEditor {
  return new SemanticModelAggregatorBuilder(specificationId, hierarchy, models, onChange, executeOperation, options).build();
}

/**
 * Wraps an {@link EntityRecord} as an {@link EntityModel}.
 *
 * Operations are not applied locally - they are only forwarded via
 * {@link executeOperation}. The model only updates once the resulting change
 * comes back through {@link onChange}.
 */
class EntityRecordModel implements EntityModel {
  private readonly modelId: ModelIdentifier;
  private readonly executeOperationCallback?: (modelId: ModelIdentifier, operation: Operation) => void;
  private readonly subscribers: ((changes: EntityChange[]) => void)[] = [];
  private entities: EntityRecord;

  constructor(
    modelId: ModelIdentifier,
    entities: EntityRecord,
    onChange?: (changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void,
    executeOperation?: (modelId: ModelIdentifier, operation: Operation) => void,
  ) {
    this.modelId = modelId;
    this.entities = entities;
    this.executeOperationCallback = executeOperation;

    onChange?.((changes) => {
      const modelChanges = changes[this.modelId];
      if (!modelChanges || modelChanges.length === 0) {
        return;
      }
      this.applyChanges(modelChanges);
      for (const subscriber of this.subscribers) {
        subscriber(modelChanges);
      }
    });
  }

  private applyChanges(changes: EntityChange[]): void {
    const entities = { ...this.entities };
    for (const change of changes) {
      if (change.next) {
        entities[change.next.id] = change.next;
      } else if (change.previous) {
        delete entities[change.previous.id];
      }
    }
    this.entities = entities;
  }

  getEntities(): EntityRecord {
    return this.entities;
  }

  subscribeToChanges(callback: (changes: EntityChange[]) => void): void {
    this.subscribers.push(callback);
  }

  executeOperation(operation: Operation): void {
    if (!this.executeOperationCallback) {
      throw new Error(`Model '${this.modelId}' is read only.`);
    }
    this.executeOperationCallback(this.modelId, operation);
  }
}

/**
 * Builder for semantic model aggregators
 */
class SemanticModelAggregatorBuilder {
  private readonly hierarchy: EntityRecord<ModelHierarchyEntity>;
  private readonly allModels: Record<ModelIdentifier, EntityRecord>;
  private readonly onChange?: (changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void;
  private readonly executeOperation?: (modelId: ModelIdentifier, operation: Operation) => void;
  private readonly aggregators: Record<ModelIdentifier, SemanticModelAggregatorEditor> = {};
  private readonly building = new Set<ModelIdentifier>();
  private readonly knownModels: Record<ModelIdentifier, EntityModel> = {};
  private rootProfileId: ModelIdentifier | null = null;
  private readonly directModels = new Set<ModelIdentifier>();

  constructor(
    private readonly specificationId: ModelIdentifier,
    hierarchy: EntityRecord<ModelHierarchyEntity>,
    allModels: Record<ModelIdentifier, EntityRecord>,
    onChange: ((changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void) | undefined,
    executeOperation: ((modelId: ModelIdentifier, operation: Operation) => void) | undefined,
    private readonly options: SemanticModelAggregatorEditorBuilderOptions = {},
  ) {
    this.hierarchy = hierarchy;
    this.allModels = allModels;
    this.onChange = onChange;
    this.executeOperation = executeOperation;
  }

  /**
   * Main entry point: builds the aggregator for the root package
   */
  build(): SemanticModelAggregatorEditor {
    const specification = this.hierarchy[this.specificationId];
    if (!isSpecificationHierarchyEntity(specification)) {
      throw new Error(`Specification '${this.specificationId}' not found in the hierarchy.`);
    }
    this.rootProfileId = specification.applicationProfile;
    if (this.rootProfileId !== null) {
      this.directModels.add(this.rootProfileId);
    }
    for (const id of [...specification.vocabularies, ...specification.usedExternalSpecifications]) {
      if (isVocabularyHierarchyEntity(this.hierarchy[id])) {
        this.directModels.add(id);
      }
    }
    return this.buildModel(this.specificationId);
  }

  /**
   * Selects the specification's output and includes dependencies in pass-through mode.
   */
  private buildSpecification(specification: SpecificationHierarchyEntity): SemanticModelAggregatorEditor {
    const passThrough = specification.id !== this.specificationId || (this.options.forcePassThrough ?? false);
    if (specification.applicationProfile !== null) {
      if (!isApplicationProfileHierarchyEntity(this.hierarchy[specification.applicationProfile])) {
        throw new Error(`Model '${specification.applicationProfile}' is not an application profile in the hierarchy.`);
      }
      return this.buildModel(specification.applicationProfile);
    }
    const roots: ModelIdentifier[] = [];
    for (const modelId of specification.vocabularies) {
      if (!isVocabularyHierarchyEntity(this.hierarchy[modelId])) {
        throw new Error(`Model '${modelId}' is not a vocabulary in the hierarchy.`);
      }
      roots.push(modelId);
    }
    if (passThrough) {
      for (const modelId of specification.usedExternalSpecifications) {
        const entity = this.hierarchy[modelId];
        if (!isSpecificationHierarchyEntity(entity) && !isVocabularyHierarchyEntity(entity)) {
          throw new Error(`Model '${modelId}' is not a specification or external vocabulary in the hierarchy.`);
        }
        roots.push(modelId);
      }
    }
    return this.buildDependencies(specification.id, [...new Set(roots)]);
  }

  private buildModel(modelId: ModelIdentifier): SemanticModelAggregatorEditor {
    if (this.aggregators[modelId]) {
      return this.aggregators[modelId];
    }
    const entity = this.hierarchy[modelId];
    if (!entity) {
      throw new Error(`Model '${modelId}' not found in the hierarchy.`);
    }
    if (this.building.has(modelId)) {
      throw new Error(`Cyclic model hierarchy at '${modelId}'.`);
    }
    this.building.add(modelId);

    let aggregator: SemanticModelAggregatorEditor;
    if (isSpecificationHierarchyEntity(entity)) {
      aggregator = this.buildSpecification(entity);
    } else if (isApplicationProfileHierarchyEntity(entity)) {
      const profiles = this.buildDependencies(entity.specificationId, entity.profiles);
      aggregator = this.buildApplicationProfile(modelId, profiles);
    } else if (isVocabularyHierarchyEntity(entity)) {
      aggregator = this.buildVocabulary(modelId);
    } else {
      throw new Error(`Model '${modelId}' is not a specification, vocabulary or application profile.`);
    }

    this.building.delete(modelId);
    this.aggregators[modelId] = aggregator;
    return aggregator;
  }

  /**
   * Get or create a semantic model wrapper for the given model ID
   */
  private getSemanticModel(modelId: string): EntityModel {
    if (this.knownModels[modelId]) {
      return this.knownModels[modelId];
    }

    const entities = this.allModels[modelId];
    if (!entities) {
      throw new Error(`Model '${modelId}' has no loaded entities.`);
    }
    const writable = this.directModels.has(modelId) && !isRdfsSnapshot(getSemanticModelMainEntity(entities)?.source);
    const model = new EntityRecordModel(modelId, entities, this.onChange, writable ? this.executeOperation : undefined);

    this.knownModels[modelId] = model;
    return model;
  }

  private buildApplicationProfile(
    modelId: ModelIdentifier,
    profiles: SemanticModelAggregatorEditor,
  ): SemanticModelAggregatorEditor {
    const isRootProfile = modelId === this.rootProfileId;
    const passThrough = !isRootProfile || (this.options.forcePassThrough ?? false);
    return new ApplicationProfileAggregator(this.getSemanticModel(modelId), profiles, true, undefined, passThrough)
      .setCanAddEntities(isRootProfile && (this.options.canAddEntities ?? true))
      .setCanModify(isRootProfile && (this.options.canModify ?? true))
      .setCanAddDuplicateProfiles(this.options.canAddDuplicateProfiles ?? true);
  }

  private buildVocabulary(modelId: ModelIdentifier): SemanticModelAggregatorEditor {
    const model = this.getSemanticModel(modelId);
    const mainEntity = getSemanticModelMainEntity(model.getEntities());

    const vocabularySource = mainEntity?.source;

    if (isCachedSubgraph(vocabularySource)) {
      if (!this.directModels.has(modelId) || !this.executeOperation) {
        // The cache already contains the external entities as projected by its provider.
        return new VocabularyAggregator(model, null);
      }
      const cimAdapter = getProvidedSourceSemanticModel(vocabularySource);
      return new ExternalModelWithCacheAggregator(model, cimAdapter);
    }

    return new VocabularyAggregator(model);
  }

  private buildDependencies(specificationId: ModelIdentifier, modelIds: ModelIdentifier[]): SemanticModelAggregatorEditor {
    const specification = this.hierarchy[specificationId];
    /**
     * Special case until the hierarchy specifies which dependencies may offer entities for selection.
     * Reused projects supply data structures. Their models still resolve manually
     * created local profiles, but the editor skips this route when offering new profiles.
     */
    const excludedFromSelection = new Set(isSpecificationHierarchyEntity(specification) ? specification.reusedProjects : []);
    const models = modelIds.map(id => this.buildModel(id));
    const selectionSources = models.filter((_, index) => !excludedFromSelection.has(modelIds[index]!));
    if (models.length === 1 && selectionSources.length === 1) {
      return models[0]!;
    }
    return new MergeAggregator(models, selectionSources);
  }
}
