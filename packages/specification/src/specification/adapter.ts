import { getSpecificationConfigurationChain } from "../configuration.ts";
import type { SemanticModelAggregatorEditor, SemanticModelAggregator } from "../hierarchical-semantic-aggregator/index.ts";
import { validateApplicationProfileOperations } from "../hierarchical-semantic-aggregator/application-profile-editing.ts";
import { CONTROLLED_VOCABULARY_MODEL, LOCAL_PACKAGE, V1 } from "@dataspecer/core-v2/model/known-models";
import { getSemanticModelMainEntity, isRdfsSnapshot } from "@dataspecer/core-v2/semantic-model/concepts";
import { BaseResource, Package } from "@dataspecer/core-v2/project";
import { DataSpecification as LegacyDataSpecification } from "@dataspecer/core/data-specification/model";
import type { EntityChange, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import { FederatedObservableStore } from "@dataspecer/federated-observable-store/federated-observable-store";
import { isPackageEntity, type ProjectModelEntity, type PackageEntity } from "@dataspecer/core/project-model";
import { buildModelHierarchy, isSemanticModelType, isApplicationProfileHierarchyEntity, isSpecificationHierarchyEntity, type ModelHierarchyEntity } from "@dataspecer/model-hierarchy";
import { build, buildForEditing, type SemanticModelAggregatorEditorBuilderOptions } from "../aggregator-builder/semantic-model-aggregator-builder.ts";
import { DataSpecification } from "./model.ts";
import { TransactionMetadata } from "@dataspecer/model-store";
import type { Operation, OperationInModel } from "@dataspecer/core/operation";
import type { MemoryStore } from "@dataspecer/core/core";

const PROJECT_MODEL_ID: ModelIdentifier = "_project_model";

/**
 * A specification and the effective models needed to interpret its structures.
 * Generators and editors use the same project context so that references to
 * concepts in nested packages resolve consistently.
 */
export interface DataSpecificationWithModels<T extends SemanticModelAggregator = SemanticModelAggregator> {
  dataSpecifications: Record<string, DataSpecification>;
  semanticModelAggregator: T;
  /** Aggregated semantic models keyed by their package/specification identifiers. */
  projectSemanticModels: Record<ModelIdentifier, EntityRecord>;
  store: FederatedObservableStore;
  structureModels: Record<string, MemoryStore>;
}

/** Loads a specification and its effective models for reading and generation. */
export function getDataSpecificationWithModels(
  projectId: ModelIdentifier,
  models: Record<ModelIdentifier, EntityRecord>,
  onChange?: (changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void,
): DataSpecificationWithModels;
/** Loads a specification with concept selection and writes through the supplied transactions. */
export function getDataSpecificationWithModels(
  projectId: ModelIdentifier,
  models: Record<ModelIdentifier, EntityRecord>,
  onChange: ((changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void) | undefined,
  addOperationForTransaction: (operations: OperationInModel[]) => void,
  commitTransaction: (metadata: TransactionMetadata) => void,
  semanticModelOptions?: SemanticModelAggregatorEditorBuilderOptions,
): DataSpecificationWithModels<SemanticModelAggregatorEditor>;
export function getDataSpecificationWithModels(
  projectId: ModelIdentifier,
  models: Record<ModelIdentifier, EntityRecord>,
  onChange?: (changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void,

  addOperationForTransaction?: (operations: OperationInModel[]) => void,
  commitTransaction?: (metadata: TransactionMetadata) => void,
  semanticModelOptions?: SemanticModelAggregatorEditorBuilderOptions,
): DataSpecificationWithModels {
  const canEdit = !!addOperationForTransaction && !!commitTransaction;
  if (!addOperationForTransaction || !commitTransaction) {
    const fallback = () => console.error("Model is in a read only mode, you cannot execute operations on it.");
    addOperationForTransaction = fallback;
    commitTransaction = fallback;
  }
  const hierarchy = buildModelHierarchy(projectId, models);
  const root = hierarchy[projectId];
  const rootProfileId = isSpecificationHierarchyEntity(root) ? root.applicationProfile : null;
  const projectModel = models[PROJECT_MODEL_ID] as EntityRecord<ProjectModelEntity>;
  const dataSpecifications = loadDataSpecifications(projectId, projectModel, models);
  const rootPackage = projectModel[projectId] as PackageEntity;
  const writableModels = new Set(rootPackage.subModels.filter(id => {
    const model = projectModel[id];
    return model && !isPackageEntity(model) && !(isSemanticModelType(model.modelType) &&
      isRdfsSnapshot(getSemanticModelMainEntity(models[id] ?? {})?.source));
  }));
  const canModifyModel = (modelId: ModelIdentifier) => canEdit && writableModels.has(modelId);
  const profileModels: Record<ModelIdentifier, EntityRecord> = {};
  for (const entity of Object.values(hierarchy)) {
    if (isApplicationProfileHierarchyEntity(entity)) {
      profileModels[entity.id] = { ...models[entity.id] };
    }
  }
  const dispatch = (operations: OperationInModel[]) => {
    if (operations.some(({ modelId }) => !canModifyModel(modelId))) {
      throw new Error("Cannot modify a read-only model.");
    }
    for (const [modelId, entities] of Object.entries(profileModels)) {
      validateApplicationProfileOperations(entities, operations.filter(item => item.modelId === modelId).map(item => item.operation),
        canEdit && modelId === rootProfileId ? semanticModelOptions ?? {} : { canModify: false });
    }
    addOperationForTransaction(operations);
  };
  const store = new FederatedObservableStore(dispatch, commitTransaction, canModifyModel);
  const dataStructureIds: string[] = [];
  const controlledVocabularyIds: string[] = [];

  onChange?.((change) => {
    for (const [modelId, changesForModel] of Object.entries(change)) {
      const profile = profileModels[modelId];
      if (profile) {
        for (const { previous, next } of changesForModel) {
          if (next) profile[next.id] = next;
          else if (previous) delete profile[previous.id];
        }
      }
      if (dataStructureIds.includes(modelId) || controlledVocabularyIds.includes(modelId)) {
        store.updateModel(modelId, changesForModel);
      }
    }
  });

  const executeOperation = canEdit
    ? (modelId: ModelIdentifier, operation: Operation) => dispatch([{ modelId, operation }])
    : undefined;


  // Register controlled vocabulary models in the store, so that they can be read by their ids (same as model ids).
  for (const vocabularyId of listControlledVocabularyModels(projectId, projectModel)) {
    store.addModel(vocabularyId, models[vocabularyId] ?? {});
    controlledVocabularyIds.push(vocabularyId);
  }

  for (const specification of Object.values(dataSpecifications)) {
    for (const structures of specification.dataStructures) {
      store.addModel(structures.id, models[structures.id] ?? {});
      dataStructureIds.push(structures.id);
    }
  }

  // Every package has its own semantic model. All of them are registered so
  // that entities interpreting structures can be read no matter which package
  // of the project they come from. Nested packages are registered after the
  // packages containing them, so that entities are read from the model that is
  // the closest one to them.
  const semanticModelAggregator = addSemanticModel(store, projectId, hierarchy, models, profileModels, onChange, executeOperation, semanticModelOptions);
  const projectSemanticModels: Record<ModelIdentifier, EntityRecord> = { [projectId]: semanticModelAggregator.getAggregatedEntities() };

  for (const packageId of listPackages(projectId, projectModel)) {
    if (packageId === projectId || !hasSemanticModel(packageId, projectModel)) {
      continue;
    }
    try {
      const aggregator = addSemanticModel(store, packageId, hierarchy, models, profileModels, onChange);
      projectSemanticModels[packageId] = aggregator.getAggregatedEntities();
    } catch (error) {
      // A package that cannot be aggregated must not prevent the rest of the
      // project from being used.
      console.error(`Semantic model of the package '${packageId}' could not be built.`, error);
    }
  }

  for (const specification of Object.values(dataSpecifications)) {
    specification.semanticModel = projectSemanticModels[specification.id];
    // A structure may be interpreted by entities of another package, for
    // example when it references a structure of another specification.
    specification.projectSemanticModels = projectSemanticModels;
  }

  return {
    dataSpecifications,
    semanticModelAggregator,
    projectSemanticModels,
    store,

    structureModels: {} as Record<string, MemoryStore>,
  };
}

/**
 * Builds the semantic model of the specification and registers its aggregated
 * entities in the store, keeping them up to date.
 *
 * @returns The aggregator the registered entities come from.
 */
function addSemanticModel(
  store: FederatedObservableStore,
  specificationId: ModelIdentifier,
  hierarchy: EntityRecord<ModelHierarchyEntity>,
  models: Record<ModelIdentifier, EntityRecord>,
  profileModels: Record<ModelIdentifier, EntityRecord>,
  onChange: ((changeListener: (changes: Record<ModelIdentifier, EntityChange[]>) => void) => () => void) | undefined,
  executeOperation?: (modelId: ModelIdentifier, operation: Operation) => void,
  options?: SemanticModelAggregatorEditorBuilderOptions,
): SemanticModelAggregator {
  const aggregator = executeOperation
    ? buildForEditing(specificationId, hierarchy, models, onChange, executeOperation, options)
    : build(specificationId, hierarchy, models, onChange, options);

  const specification = hierarchy[specificationId];
  const profileId = isSpecificationHierarchyEntity(specification) ? specification.applicationProfile : null;
  const previousModel: EntityRecord = {};
  const entityModelIds: Record<string, ModelIdentifier> = {};
  const updateStore = (updated: EntityRecord, removed: string[]) => {
    const changes: Record<ModelIdentifier, EntityChange[]> = {};
    for (const [id, entity] of Object.entries(updated)) {
      // Only entities owned by the profile are addressed to it for editing.
      // Pass-through entities belong to the specification's read projection.
      const modelId = profileId && profileModels[profileId]?.[id] ? profileId : specificationId;
      (changes[modelId] ??= []).push({
        previous: previousModel[id] ?? null,
        next: entity,
      });
      previousModel[id] = entity;
      entityModelIds[id] = modelId;
    }
    for (const id of removed) {
      if (!previousModel[id]) continue;
      const modelId = entityModelIds[id]!;
      (changes[modelId] ??= []).push({
        previous: previousModel[id]!,
        next: null,
      });
      delete previousModel[id];
      delete entityModelIds[id];
    }

    for (const [modelId, modelChanges] of Object.entries(changes)) {
      store.updateModel(modelId, modelChanges);
    }
  };
  updateStore(aggregator.getAggregatedEntities(), []);
  aggregator.subscribeToChanges(updateStore);

  return aggregator;
}

/**
 * Identifiers of the package and of all packages nested in it, the package
 * itself first, followed by the packages it contains. Projects that are reused
 * are part of the project structure as sub-packages, hence they are listed as
 * well.
 */
function listPackages(rootPackageId: ModelIdentifier, projectModel: EntityRecord<ProjectModelEntity>): ModelIdentifier[] {
  const packages: ModelIdentifier[] = [];

  const visited = new Set<ModelIdentifier>();
  const toVisit = [rootPackageId];

  for (let i = 0; i < toVisit.length; i++) {
    const packageId = toVisit[i]!;
    if (visited.has(packageId)) {
      continue;
    }
    visited.add(packageId);

    const packageEntity = projectModel[packageId] as ProjectModelEntity | undefined;
    if (packageEntity === undefined || !isPackageEntity(packageEntity)) {
      // Models other than packages, and packages that are not part of the
      // project structure (anymore), are skipped.
      continue;
    }

    packages.push(packageId);
    toVisit.push(...packageEntity.subModels);
  }

  return packages;
}

/**
 * Identifiers of the controlled vocabulary models contained in the package and
 * in all packages nested in it.
 */
function listControlledVocabularyModels(rootPackageId: ModelIdentifier, projectModel: EntityRecord<ProjectModelEntity>): ModelIdentifier[] {
  const vocabularies = new Set<ModelIdentifier>();

  for (const packageId of listPackages(rootPackageId, projectModel)) {
    for (const subModelId of (projectModel[packageId] as PackageEntity).subModels) {
      if (projectModel[subModelId]?.modelType === CONTROLLED_VOCABULARY_MODEL) {
        vocabularies.add(subModelId);
      }
    }
  }

  return [...vocabularies];
}

/**
 * Whether there is anything to aggregate for the package, i.e. whether it or
 * any package nested in it contains a semantic model.
 */
function hasSemanticModel(packageId: ModelIdentifier, projectModel: EntityRecord<ProjectModelEntity>): boolean {
  return listPackages(packageId, projectModel).some((nestedPackageId) =>
    (projectModel[nestedPackageId] as PackageEntity).subModels.some((subModelId) => {
      const subModel = projectModel[subModelId];
      return subModel !== undefined && isSemanticModelType(subModel.modelType);
    }),
  );
}

/**
 * Loads a data specification for structure modeling. This means loading all
 * semantic models and structure models, including configuration, of the given
 * package and of all packages nested in it.
 *
 * Only packages that contain structures are specifications on their own, the
 * remaining ones are just a part of the hierarchy.
 */
function loadDataSpecifications(
  rootDataSpecificationId: ModelIdentifier,
  projectModel: EntityRecord<ProjectModelEntity>,
  models: Record<ModelIdentifier, EntityRecord>,
): Record<string, DataSpecification> {
  const dataSpecifications: { [iri: string]: DataSpecification } = {};

  for (const packageId of listPackages(rootDataSpecificationId, projectModel)) {
    const specification = getDataSpecification(packageId, models);
    if (specification.dataStructures.length > 0 || packageId === rootDataSpecificationId) {
      dataSpecifications[packageId] = specification;
    }
  }

  return dataSpecifications;
}


/**
 * Returns metadata about the data specification.
 * @param projectId The ID of the data specification (project).
 * @param models Models including the project hierarchy and configuration blobs.
 */
export function getDataSpecification(projectId: string, models: Record<ModelIdentifier, EntityRecord>): DataSpecification & Package {
  const projectModel = models[PROJECT_MODEL_ID] as EntityRecord<ProjectModelEntity>;
  const rootModel = models[projectId];
  const mainPackage = projectModel[projectId] as PackageEntity | undefined;
  const subResourceIds = mainPackage?.subModels ?? [];
  if (!rootModel) {
    console.error(`Package with ID ${projectId} has no root model.`);
  }
  const rawModelData: any = rootModel?.[projectId] ?? {};

  // Resolve actual resources from project model
  const subResources = subResourceIds.map((id) => projectModel[id]).filter((r) => r !== undefined);

  const dataStructures = subResources
    .filter((r) => r.modelType === V1.PSM)
    .map((ds) => ({
      id: ds.id,
      label: ds.label || {},
    }));

  const artifactConfigurations = subResources
    .filter((r) => r.modelType === V1.GENERATOR_CONFIGURATION)
    .map((ds) => ({
      id: ds.id,
      label: ds.label || {},
    }));

  return {
    ...projectModelToPackage(projectId, projectModel),

    id: projectId,
    type: LegacyDataSpecification.TYPE_DOCUMENTATION,

    label: mainPackage?.label || {},
    tags: [], // todo

    dataStructures,
    importsDataSpecificationIds: rawModelData.dataStructuresImportPackages ?? [],

    artifactConfigurations,

    configurationChain: getSpecificationConfigurationChain(projectId, models),
    userPreferences: rawModelData.userPreferences ?? {},
  };
}

/**
 * Obtains data from the project model and returns a legacy data structure about the package.
 * @todo do we need everything?
 */
function projectModelToPackage(packageId: string, projectModel: EntityRecord<ProjectModelEntity>): Package {
  const packageEntity = projectModel[packageId] as PackageEntity | undefined;
  const subResourceIds = packageEntity?.subModels ?? [];
  const subResources: BaseResource[] = [];

  for (const subResourceId of subResourceIds) {
    const subResource = projectModel[subResourceId];
    if (subResource) {
      if (subResource.modelType === LOCAL_PACKAGE) {
        subResources.push(projectModelToPackage(subResourceId, projectModel));
      } else {
        subResources.push({
          iri: subResource.id,
          types: [subResource.modelType],
          userMetadata: {
            label: subResource.label || {},
          },
          metadata: null as any,
        } as BaseResource);
      }
    }
  }

  return {
    iri: packageId,
    types: [packageEntity?.modelType ?? LOCAL_PACKAGE],
    userMetadata: {
      label: packageEntity?.label || {},
    },
    metadata: null as any,
    subResources,
  };
}
