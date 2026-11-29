import type { AllConfiguration } from "./all-configuration.ts";
import type { ConfigurationChain } from "@dataspecer/core/configuration";
import { resolveDataSpecificationConfig } from "@dataspecer/core/data-specification/configuration";
import { getSpecificationConfigurationChain } from "./configuration.ts";
import { controlledVocabulariesToDcatCatalog, controlledVocabularyCatalogIri, controlledVocabularyDatasetIri, type ControlledVocabulary } from "@dataspecer/controlled-vocabulary-model";
import { CONTROLLED_VOCABULARY_MODEL, LOCAL_PACKAGE, LOCAL_SEMANTIC_MODEL, QUERYABLE_MODEL, V1, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import { getSemanticModelMainEntity, isMainSemanticModelEntity, isSemanticModelClass, isSemanticModelGeneralization, isSemanticModelRelationship, SemanticModelEntity, type MainSemanticModelEntity } from "@dataspecer/core-v2/semantic-model/concepts";
import { isModelProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { withAbsoluteIri } from "@dataspecer/core-v2/semantic-model/utils";
import { LanguageString, type CoreResource } from "@dataspecer/core/core/core-resource";
import { DataSpecificationArtefact } from "@dataspecer/core/data-specification/model/data-specification-artefact";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { HttpFetch } from "@dataspecer/core/io/fetch/fetch-api";
import { StreamDictionary } from "@dataspecer/core/io/stream/stream-dictionary";
import type { Transaction } from "@dataspecer/core/operation";
import type { PackageEntity, ProjectModelEntity } from "@dataspecer/core/project-model";
import { generatorConfigurationToRdf } from "@dataspecer/data-specification-vocabulary/generator-configuration";
import {
  DSV_APPLICATION_PROFILE_TYPE,
  DSV_VOCABULARY_SPECIFICATION_DOCUMENT_TYPE,
  DSVMetadataToJsonLdString,
  dsvMetadataWellKnown,
  type ApplicationProfile,
  type ExternalSpecification,
  type ResourceDescriptor,
  type Specification,
  type VocabularySpecificationDocument,
} from "@dataspecer/data-specification-vocabulary/specification-description";
import { structureModelToRdf } from "@dataspecer/data-specification-vocabulary/structure-model";
import { generateVisualModelSvg, resolveDiagramConfig, type SvgRenderOptions } from "@dataspecer/diagram";
import { isRdfsSnapshot } from "@dataspecer/rdfs/semantic-model";
import { canonicalizeIds, garbageCollectProfileModel, garbageCollectStructureModel } from "@dataspecer/structure-model";
import { generateSemanticModelVisualModel, prepareDiagramRendering } from "./diagram.ts";
import { ModelDescription, type StructureModelDescription } from "./model.ts";
import { DefaultShaclFileKey, resolveShaclConfig } from "@dataspecer/shacl-v2";
import {
  generateDsvApplicationProfile,
  generateHtmlDocumentation,
  generateLdesOperationStream,
  generateLightweightOwl,
  generateShaclApplicationProfile,
  getIdToIriMapping,
  isModelVocabulary,
} from "./utils.ts";
import { artefactToDsv } from "./v1/artefact-to-dsv.ts";
import { pathRelative } from "@dataspecer/core/core/utilities/path-relative";
import { resolveSpecificationUrls, type SpecificationUrls, type SpecificationUrlOverride } from "./specification-urls.ts";
import { expandSpecificationConfiguration } from "./expand-specification-configuration.ts";

/**
 * Id under which the project model (the package hierarchy) is stored in the
 * models record. @see GenerateSpecificationContext.models
 */
const PROJECT_MODEL_ID = "_project_model";

/**
 * Returns the immediate child model entities of a package, resolved from the
 * project model.
 */
function getSubModelEntities(projectModel: Record<string, ProjectModelEntity>, packageId: string): ProjectModelEntity[] {
  const packageEntity = projectModel[packageId] as PackageEntity | undefined;
  const subModelIds = packageEntity?.subModels ?? [];
  return subModelIds.map((id) => projectModel[id]).filter((entity): entity is ProjectModelEntity => entity !== undefined);
}

/**
 * Returns the data of a named storage blob of a model. Defaults to the
 * "model" blob, which is its own top-level model keyed by the model's own
 * id. Other blobs (e.g. "svg") are their own top-level model as well, keyed
 * by `${id}#${blobName}`.
 */
function getModelBlobData(models: Record<string, EntityRecord>, id: string, blobName: string = "model"): any {
  const blobId = blobName === "model" ? id : `${id}#${blobName}`;
  return models[blobId]?.[blobId];
}

/**
 * Additional context needed for generating the specification.
 * Basically this interface contains all functional dependencies.
 * @todo Consider how this is related to {@link GenerateSpecificationOptions}.
 */
export interface GenerateSpecificationContext {
  /**
   * All models needed to build the specification, pre-serialized by the
   * caller. Keyed by model id, with one extra entry for the project model
   * (see {@link PROJECT_MODEL_ID}) that describes the package hierarchy.
   *
   * A model may consist of several storage blobs (e.g. a visual model also
   * has an "svg" blob). Blobs other than the default ("model") are stored
   * under their own top-level key `${modelId}#${blobName}`.
   */
  models: Record<string, EntityRecord>;
  output: StreamDictionary;

  /**
   * Transaction history of the project used to publish the operations as an
   * LDES stream: the state of the models before the first transaction and
   * all transactions, oldest first.
   *
   * @todo The backend does not provide the history yet; when missing, the
   * current state is published as a single initial transaction.
   */
  history?: {
    models: Record<string, EntityRecord>;
    transactions: Transaction[];
  };

  fetch: HttpFetch;

  /** Instance defaults, overridden by persisted specification configuration. */
  configurationDefaults?: ConfigurationChain<AllConfiguration>;

  specificationUrls?: Record<string, SpecificationUrls>;
  specificationUrlOverrides?: Record<string, SpecificationUrlOverride>;

  // todo Following properties are temporary to support the old API.

  v1Context?: any;
  v1Specification?: any;
  artifacts: DataSpecificationArtefact[];
}

/**
 * Additional configuration for generating the specification.
 */
export interface GenerateSpecificationOptions {
  configurationOverrides?: ConfigurationChain<AllConfiguration>;

  /**
   * Generate only a single file specified by this local path.
   */
  singleFilePath?: string;

  /**
   * Whether to generate output to a subdirectory.
   * Must end with a slash.
   */
  subdirectory?: string;
}

/**
 * Writes a DCAT catalog of every controlled vocabulary model found in
 * `projectModel` to `fileName`. Returns whether anything was written - false
 * when there are no controlled vocabularies in the project, in which case
 * the caller should not register the file anywhere.
 */
export async function writeDcatCatalog(
  projectModel: Record<string, ProjectModelEntity>,
  allModels: Record<string, EntityRecord>,
  writeFile: (path: string, data: string) => Promise<void>,
  fileName: string,
  catalogIri: string,
  controlledVocabularyCatalogIris: Map<string, string> = new Map(),
): Promise<boolean> {
  const vocabularies = Object.values(projectModel)
    .filter((entity) => entity.modelType === CONTROLLED_VOCABULARY_MODEL)
    .map((entity) => allModels[entity.id]?.[entity.id] as ControlledVocabulary | undefined)
    .filter((vocabulary): vocabulary is ControlledVocabulary => vocabulary !== undefined)
    // A vocabulary without an IRI of its own is named after the catalog of the package
    // owning it, the same way class profile assignments reference it.
    .map((vocabulary) => {
      const ownerCatalogIri = controlledVocabularyCatalogIris.get(vocabulary.id);
      return vocabulary.iri === null && ownerCatalogIri !== undefined
        ? { ...vocabulary, iri: controlledVocabularyDatasetIri(ownerCatalogIri, vocabulary.id) }
        : vocabulary;
    });

  if (vocabularies.length === 0) {
    return false;
  }

  const catalog = await controlledVocabulariesToDcatCatalog(catalogIri, vocabularies);
  await writeFile(fileName, catalog);
  return true;
}

/**
 * Generates the specification with all the artifacts into the output stream.
 *
 * @todo The interface of this function is still not final. We need to properly
 * consider how generators should work and how to migrate old generators to the
 * new API.
 *
 * @todo Only generates new artifacts
 *
 * ! This function is called from backend and DSE
 *
 *  await generateSpecification(packageIri, {
 *    models: await getModelsForPackage(packageIri, resourceModel),
 *    output: streamDictionary,
 *    fetch: httpFetch,
 *  });
 */
export async function generateSpecification(packageId: string, context: GenerateSpecificationContext, options: GenerateSpecificationOptions = {}): Promise<void> {
  const subdirectory = options.subdirectory ?? "";
  const configurationChain = expandSpecificationConfiguration([
    ...context.configurationDefaults ?? [],
    ...getSpecificationConfigurationChain(packageId, context.models),
    ...options.configurationOverrides ?? [],
  ]);

  const { cleanupSemanticModelForStructures } = resolveDataSpecificationConfig(configurationChain);
  const allModels = { ...context.models };
  const projectModel = (allModels[PROJECT_MODEL_ID] ?? {}) as Record<string, ProjectModelEntity>;

  const rootPackageEntity = projectModel[packageId] as PackageEntity | undefined;
  if (!rootPackageEntity) {
    throw new Error("Package does not exist.");
  }
  const subResources = getSubModelEntities(projectModel, packageId);

  let hasVocabulary = false;
  let hasApplicationProfile = false;

  const prefixMap = {} as Record<string, string>;

  // Find all models recursively and store them with their metadata
  const modelDescriptions = [] as ModelDescription[];
  const primaryStructureModels = [] as StructureModelDescription[];
  const specificationUrls = { ...context.specificationUrls };
  const semanticModelOwningPackage = new Map<string, string>();
  // Maps each controlled vocabulary model to the package that is its direct parent
  // In case of nested packages we want to serialize the CVs scoped to the directly owning package
  // Mapping allows matching references to the CVs across borders of nested packages
  const controlledVocabularyOwningPackage = new Map<string, string>();
  const visitedPackages = new Set<string>();
  async function fillModels(packageIri: string, isRoot: boolean = false) {
    if (visitedPackages.has(packageIri)) {
      return;
    }
    visitedPackages.add(packageIri);
    const pckgEntity = projectModel[packageIri] as PackageEntity | undefined;
    if (!pckgEntity) {
      throw new Error("Package does not exist.");
    }
    const children = getSubModelEntities(projectModel, packageIri);
    const configuration = resolveDataSpecificationConfig(expandSpecificationConfiguration([
      ...context.configurationDefaults ?? [],
      ...getSpecificationConfigurationChain(packageIri, allModels),
      ...options.configurationOverrides ?? [],
    ]));
    specificationUrls[packageIri] ??= resolveSpecificationUrls({
      publicBaseUrl: configuration.publicBaseUrl,
      documentationUrl: (pckgEntity as any).documentBaseUrl,
      ...context.specificationUrlOverrides?.[packageIri],
    });
    const semanticModels = children.filter((r) => r.modelType === LOCAL_SEMANTIC_MODEL);
    for (const semanticModel of semanticModels) {
      let modelEntities = allModels[semanticModel.id] ?? {};
      const mainEntity = modelEntities[semanticModel.id] as MainSemanticModelEntity | undefined;
      const isSourced = !!mainEntity?.source;
      const isPrimary = isRoot && !isSourced;
      if (cleanupSemanticModelForStructures && isPrimary && isModelProfile(modelEntities)) {
        const structures = Object.fromEntries(children
          .filter(model => model.modelType === V1.PSM)
          .map(model => [model.id, allModels[model.id] ?? {}]));
        modelEntities = garbageCollectProfileModel(modelEntities, structures);
        // All artifact generators see the same cleaned primary profile; other models stay intact.
        allModels[semanticModel.id] = modelEntities;
      }
      if (!isSourced) {
        semanticModelOwningPackage.set(semanticModel.id, packageIri);
      }
      const baseIri = mainEntity && isMainSemanticModelEntity(mainEntity) ? mainEntity.baseIri ?? null : null;
      const entities = Object.fromEntries(Object.entries(modelEntities).filter(([id]) => id !== semanticModel.id));

      const modelName = semanticModel.label?.en ?? semanticModel.label?.cs;
      if (modelName && modelName.length > 0 && modelName.match(/^[a-z]+$/) && baseIri) {
        prefixMap[baseIri] = modelName;
      }

      modelDescriptions.push({
        id: semanticModel.id,
        entities: Object.fromEntries(Object.entries(entities).map(([id, entity]) => [id, withAbsoluteIri(entity as SemanticModelEntity, baseIri ?? undefined)])),
        isPrimary,
        documentationUrl: null,
        baseIri,
        title: semanticModel.label,
      });
    }
    const sgovModels = children.filter((r) => r.modelType === QUERYABLE_MODEL);
    for (const sgovModel of sgovModels) {
      const modelEntities = allModels[sgovModel.id] ?? {};
      const entities = Object.fromEntries(Object.entries(modelEntities).filter(([_, entity]) =>
        isSemanticModelClass(entity) ||
        isSemanticModelRelationship(entity) ||
        isSemanticModelGeneralization(entity)
      )) as Record<string, SemanticModelEntity>;
      modelDescriptions.push({
        id: sgovModel.id,
        entities: entities,
        isPrimary: false,
        documentationUrl: null,
        baseIri: null,
        title: null,
      });
    }
    const controlledVocabularyModels = children.filter((r) => r.modelType === CONTROLLED_VOCABULARY_MODEL);
    for (const cvModel of controlledVocabularyModels) {
      // Unlike the model types above, a CV model's own self-entity
      // (keyed by its own id) is the CV itself, not separate bookkeeping metadata
      // - it must stay in
      const modelEntities = (allModels[cvModel.id] ?? {}) as Record<string, SemanticModelEntity>;
      modelDescriptions.push({
        id: cvModel.id,
        entities: modelEntities,
        isPrimary: false,
        documentationUrl: null,
        baseIri: null,
        title: null,
      });
      controlledVocabularyOwningPackage.set(cvModel.id, packageIri);
    }
    if (isRoot) {
      const structureModels = children.filter((r) => r.modelType === V1.PSM);
      for (const structureModel of structureModels) {
        // We need to process resources to have IDs and IRIs..
        primaryStructureModels.push({
          id: structureModel.id,
          entities: (allModels[structureModel.id] ?? {}) as unknown as Record<string, CoreResource>,
        });
      }
    }
    const packages = children.filter((r) => r.modelType === LOCAL_PACKAGE);
    for (const p of packages) {
      await fillModels(p.id);
    }
  }
  await fillModels(packageId, true);

  /**
   * Each specification has a **base URL** and a **base IRI**, both of which
   * should end with a slash. We require a base URL because we expect all files
   * to be served from a web server at that location. Similarly, a base IRI is
   * necessary because there will be many resources, and we need the flexibility
   * to generate path and hash sections.
   *
   * Individual artifacts may influence their own IRIs and URLs. They can do
   * this by either specifying a different relative path than the one preset by
   * Dataspecer or, in theory, by providing an entirely different absolute IRI
   * and URL.
   *
   * The base URL and base IRI do not need to be identical; in fact, the base
   * IRI does not even need to dereference to the base URL. For example, a user
   * might want to use `http://w3id.org/` IRIs where the base IRI represents the
   * vocabulary, while the base URL represents the documentation (which may have
   * its own distinct IRI).
   *
   * ---
   *
   * In theory, we can use a base URL without a slash for a main document where
   * everything else resides in a subdirectory. We could also use a base IRI
   * with a hash. In this case, every resource from every artifact would share
   * the same pathname but have a unique hash. This approach may be intended for
   * cases where all content is contained within a single file.
   *
   * ---
   *
   * In DSV metadata descriptions, the resource descriptors are not the
   * resources themselves. These descriptors have their own IRIs, preferably in
   * the format: `{metadata base iri}#{id of the descriptor}`.
   */

  /**
   * Currently, Dataspecer uses base URL from generator configuration. Some
   * artifacts may influence relative URLs. Base IRI is currently taken from the
   * primary semantic model.
   *
   * We use base URL as is. We transform base IRI to end with a slash for
   * everything else than the model.
   */

  /**
   * Currently we have hardcoded supported languages
   */
  const languages = ["en", "cs"];

  /**
   * Use this to generate multilingual files that will match later.
   */
  const langPlaceholder = "%%lang%%";
  const replaceLang = (text: string, lang: string) => text.replaceAll(langPlaceholder, lang);

  /**
   * Global generator configuration for this specification.
   */
  let generatorConfiguration: Record<string, any> = {};

  const generatorConfigurationModel = subResources.find((r) => r.modelType === V1.GENERATOR_CONFIGURATION) ?? null;
  if (generatorConfigurationModel) {
    generatorConfiguration = (getModelBlobData(allModels, generatorConfigurationModel.id) ?? {}) as Record<string, unknown>;
  }

  const urls = specificationUrls[packageId]!;
  const { baseUrl } = urls;

  const mainModelBaseIri = modelDescriptions.find((m) => m.isPrimary)?.baseIri ?? "";
  let baseIri = mainModelBaseIri;
  if (baseIri.endsWith("#")) {
    baseIri = baseIri.substring(0, baseIri.length - 1);
  }
  if (!baseIri.endsWith("/")) {
    baseIri += "/";
  }
  if (baseIri.length === 0) {
    baseIri = baseUrl;
  }

  // Each controlled vocabulary is referenced by the IRI of the catalog owned
  // by its own package - not necessarily this specification's own catalog,
  // e.g. when this specification profiles a nested one that owns the CV.
  const controlledVocabularyCatalogIris = new Map<string, string>();
  for (const [cvModelId, ownerPackageId] of controlledVocabularyOwningPackage) {
    controlledVocabularyCatalogIris.set(cvModelId, controlledVocabularyCatalogIri(baseIri, ownerPackageId));
  }

  // The catalog this specification's own dsv.ttl embeds - only the CVs it
  // directly owns, mirroring how it never duplicates a nested specification's
  // own class profiles either. Other CVs it references (owned by a nested
  // specification) are resolved via controlledVocabularyCatalogIris above,
  // but described in full only in that nested specification's own dsv.ttl -
  // or, project-wide, in the standalone controlled_vocabulary_catalog.ttl.
  const ownCatalogIri = controlledVocabularyCatalogIri(baseIri, packageId);
  const vocabulariesToEmbed = Array.from(controlledVocabularyOwningPackage.entries())
    .filter(([, ownerPackageId]) => ownerPackageId === packageId)
    .map(([cvModelId]) => allModels[cvModelId]?.[cvModelId] as ControlledVocabulary | undefined)
    .filter((vocabulary): vocabulary is ControlledVocabulary => vocabulary !== undefined);

  // Get used vocabularies

  const usedVocabularies: ExternalSpecification[] = [];

  for (const entity of subResources) {
    if (entity.modelType === LOCAL_SEMANTIC_MODEL) {
      const main = getSemanticModelMainEntity(allModels[entity.id] ?? {});
      if (isRdfsSnapshot(main?.source)) {
        for (const url of main.source.urls) {
          usedVocabularies.push({ url, title: main.label ?? entity.label } satisfies ExternalSpecification);
        }
      }
    }
    if (entity.modelType === LOCAL_PACKAGE) {
      // We need to obtain IRI of the application profile/vocabulary which is the base IRI of the semantic model.

      const importedPackageChildren = getSubModelEntities(projectModel, entity.id);
      const semanticModel = importedPackageChildren.find((m) => m.modelType === LOCAL_SEMANTIC_MODEL && !getModelBlobData(allModels, m.id)?.source); // We need to find model that is made by the user, not imported.
      if (semanticModel) {
        const data = getModelBlobData(allModels, semanticModel.id) as any;
        const baseIri = data?.baseIri ?? "";
        usedVocabularies.push({
          iri: baseIri,
          url: (entity as any).importedFromUrl,
          title: {},
        });
      }
    }
  }

  // Primary semantic model
  const semanticModel = {};
  for (const model of modelDescriptions) {
    if (model.isPrimary) {
      Object.assign(semanticModel, model.entities);
    }
  }

  // External artifacts for the documentation
  const externalArtifacts: Record<
    string,
    {
      type: string;
      URL: string;
      label?: LanguageString;
    }[]
  > = {};

  const writeFile = async (path: string, data: string) => {
    const file = context.output.writePath(`${subdirectory}${path}`);
    await file.write(data);
    await file.close();
  };

  // Array of all models' resource descriptors' has resource
  const allModelsHasResource: ResourceDescriptor[][] = [];
  // HasResource for the application profile
  let APHasResource: ResourceDescriptor[] | null = null;

  // List of all specifications (according to DSV metadata definition) that this package contains
  const specifications: Specification[] = [];

  let idToIriMapping: Record<string, string> = {};

  // For each model we need to decide whether it is a standalone vocabulary of application profile
  for (const model of modelDescriptions.filter((m) => m.isPrimary)) {
    const isProfile = isModelProfile(model.id ? context.models[model.id] ?? {} : model.entities);
    // Resource ID of the Model
    const modelIri = model.baseIri ?? (baseIri + isModelVocabulary(model.entities) ? "vocabulary" : "profile");
    const fileName = isModelVocabulary(model.entities) ? "model.owl.ttl" : "dsv.ttl";
    // This is the physical location of the model
    const modelUrl = urls.artifactUrl(fileName);

    let modelDescription = rootPackageEntity.description as LanguageString | undefined;
    modelDescription = modelDescription ? Object.fromEntries(Object.entries(modelDescription).filter(([_, v]) => v)) : undefined;
    if (modelDescription && Object.keys(modelDescription).length === 0) {
      modelDescription = undefined;
    }

    // Process vocabulary models as standalone RDFS vocabularies
    if (isModelVocabulary(model.entities)) {
      hasVocabulary = true;

      const hasResource: ResourceDescriptor[] = [];
      allModelsHasResource.push(hasResource);

      // This describes the model as a resource, not the descriptor of the serialization
      const specification = {
        types: [DSV_VOCABULARY_SPECIFICATION_DOCUMENT_TYPE],

        iri: modelIri,

        title: rootPackageEntity.label ?? model.title ?? {},
        description: modelDescription ?? {},

        // token: undefined,
        resources: hasResource,
        isProfileOf: [...usedVocabularies],
      } satisfies VocabularySpecificationDocument;
      specifications.push(specification);

      // Serialize the model in OWL

      const owl = await generateLightweightOwl(model.entities, model.baseIri ?? "", modelIri);
      await writeFile(fileName, owl);
      // Add entry for the documentation
      externalArtifacts["owl-vocabulary"] = [{ type: fileName, URL: modelUrl }];

      // Create the descriptor of the OWL serialization

      const descriptor = {
        iri: null, // blank node
        url: modelUrl,
        role: dsvMetadataWellKnown.role.vocabulary,
        formatMime: dsvMetadataWellKnown.formatMime.turtle,
        conformsTo: [dsvMetadataWellKnown.conformsTo.rdfs, dsvMetadataWellKnown.conformsTo.owl],
        additionalRdfTypes: [],
      } satisfies ResourceDescriptor;
      hasResource.push(descriptor);
    }

    // Process application profile model as a standalone application profile - we do not need to see additional vocabularies for it.
    if (isProfile) {
      hasApplicationProfile = true;

      const hasResource: ResourceDescriptor[] = [];
      allModelsHasResource.push(hasResource);
      APHasResource = hasResource;

      // This describes the model as a resource, not the descriptor of the serialization
      const dsvEntry = {
        iri: modelIri,
        types: [DSV_APPLICATION_PROFILE_TYPE],
        title: rootPackageEntity.label ?? model.title ?? {},
        description: modelDescription ?? {},
        //token: "xxx",
        isProfileOf: [...usedVocabularies],
        resources: hasResource,
      } satisfies ApplicationProfile;
      specifications.push(dsvEntry);

      // Serialize the model in DSV

      const dsv = await generateDsvApplicationProfile(
        [model], modelDescriptions, modelIri,
        controlledVocabularyCatalogIris, vocabulariesToEmbed, ownCatalogIri,
      );
      idToIriMapping = {
        ...idToIriMapping,
        ...(await getIdToIriMapping([model])),
      };
      await writeFile(fileName, dsv);
      externalArtifacts["dsv-profile"] = [{ type: fileName, URL: modelUrl }];

      // Create the descriptor of the DSV serialization

      const descriptor = {
        iri: null,
        url: modelUrl,

        additionalRdfTypes: [],

        role: dsvMetadataWellKnown.role.constraints,
        conformsTo: [dsvMetadataWellKnown.conformsTo.profProfile, dsvMetadataWellKnown.conformsTo.dsvApplicationProfile],
        formatMime: dsvMetadataWellKnown.formatMime.turtle,
      } satisfies ResourceDescriptor;
      hasResource.push(descriptor);

      // Create shacl shape(s) — one per entry in the ShaclConfiguration
      {
        const shaclConfig = resolveShaclConfig(configurationChain);
        const shaclProfileExternalArtifacts: typeof externalArtifacts[keyof typeof externalArtifacts] = [];
        externalArtifacts["shacl-profile"] = shaclProfileExternalArtifacts;
        for (const [fileKey, fileConf] of Object.entries(shaclConfig.files)) {
          const shaclFileName = fileKey === DefaultShaclFileKey ? "shacl.ttl" : `shacl-${fileKey}.ttl`;
          const shaclUrl = urls.artifactUrl(shaclFileName);
          const shacl = await generateShaclApplicationProfile(model, modelDescriptions, modelIri, fileConf);
          await writeFile(shaclFileName, shacl);
          shaclProfileExternalArtifacts.push({ type: shaclFileName, URL: shaclUrl });
          const shaclDescriptor = {
            iri: null,
            url: shaclUrl,
            role: dsvMetadataWellKnown.role.constraints,
            formatMime: dsvMetadataWellKnown.formatMime.turtle,
            additionalRdfTypes: [],
            conformsTo: [dsvMetadataWellKnown.conformsTo.shacl],
          } satisfies ResourceDescriptor;
          hasResource.push(shaclDescriptor);
        }
      }
    }

    // Publish the operations of the model as an LDES stream. This is a proof
    // of concept: the descriptor is not registered in the DSV metadata yet as
    // PROF has no suitable role for a change log.
    if (isModelVocabulary(model.entities) || isProfile) {
      const ldesFileName = isModelVocabulary(model.entities) ? "model.owl.ldes.ttl" : "dsv.ldes.ttl";
      const ldesUrl = urls.artifactUrl(ldesFileName);
      // We need to use empty IRI because LDES consumers we tested require the IRI to match the URL
      const ldes = await generateLdesOperationStream(
        model, modelDescriptions, modelIri, "", context.history, controlledVocabularyCatalogIris);
      await writeFile(ldesFileName, ldes);
      externalArtifacts["ldes-operations"] = [{ type: ldesFileName, URL: ldesUrl }];
      const ldesDescriptor = {
        iri: null,
        url: ldesUrl,
        role: dsvMetadataWellKnown.role.specification,
        formatMime: dsvMetadataWellKnown.formatMime.turtle,
        additionalRdfTypes: [],
        conformsTo: [dsvMetadataWellKnown.conformsTo.ldes],
      } satisfies ResourceDescriptor;
      allModelsHasResource.forEach((hasResource) => hasResource.push(ldesDescriptor));
    }
  }

  /**
   * This part iterates over all structure models, garbage collects them, fixes
   * their IDs and exports them as individual Turtle files.
   */

  const structureModels = primaryStructureModels.map(model =>
    Object.values(garbageCollectStructureModel(allModels[model.id] ?? {})) as unknown as CoreResource[]);
  const processedStructureModels = canonicalizeIds(structureModels, idToIriMapping, baseIri);

  if (processedStructureModels.length > 0) {
    externalArtifacts["structure-model"] = [];
  }
  for (const structureModel of processedStructureModels) {
    const path = structureModel.fileNamePart + "/structure.ttl";
    const url = urls.artifactUrl(path);

    const sm = await structureModelToRdf(structureModel.model, {});
    await writeFile(path, sm);

    const resourceDescriptor = {
      iri: null,
      url,

      role: dsvMetadataWellKnown.role.schema,
      formatMime: dsvMetadataWellKnown.formatMime.turtle,
      additionalRdfTypes: [],

      conformsTo: [dsvMetadataWellKnown.conformsTo.dsvStructure],
    } satisfies ResourceDescriptor;
    APHasResource?.push(resourceDescriptor);

    externalArtifacts["structure-model"]?.push({
      type: "structure-model",
      URL: url,
    });
  }

  // Process generator configuration
  if (Object.values(generatorConfiguration).some(v => Object.keys(v).length > 0)) {
    // We have useful configuration that we want to share.

    const iri = baseIri + "generator-configuration#";
    const fileName = "generator-configuration.ttl";
    const url = urls.artifactUrl(fileName);

    const data = await generatorConfigurationToRdf(iri, generatorConfiguration);
    await writeFile(fileName, data);
    const descriptor = {
      iri: null,
      url,

      role: dsvMetadataWellKnown.role.schema,
      formatMime: dsvMetadataWellKnown.formatMime.turtle,
      additionalRdfTypes: [],

      conformsTo: [dsvMetadataWellKnown.conformsTo.dsvStructureConfiguration],
    } satisfies ResourceDescriptor;
    APHasResource?.push(descriptor);

    externalArtifacts["generator-configuration"] = [
      ...(externalArtifacts["generator-configuration"] ?? []),
      {
        type: fileName,
        URL: url,
      },
    ];
  }

  // Write a DCAT catalog of every controlled vocabulary in the project
  {
    const fileName = "controlled_vocabulary_catalog.ttl";
    const url = urls.artifactUrl(fileName);
    const wrote = await writeDcatCatalog(projectModel, allModels, writeFile, fileName, ownCatalogIri, controlledVocabularyCatalogIris);
    if (wrote) {
      const descriptor = {
        iri: null,
        url,

        role: dsvMetadataWellKnown.role.vocabulary,
        formatMime: dsvMetadataWellKnown.formatMime.turtle,
        additionalRdfTypes: [],

        conformsTo: [dsvMetadataWellKnown.conformsTo.dcat],
      } satisfies ResourceDescriptor;
      APHasResource?.push(descriptor);

      externalArtifacts["catalog"] = [
        ...(externalArtifacts["catalog"] ?? []),
        {
          type: fileName,
          URL: url,
        },
      ];
    }
  }

  // Generate all SVGs. Because we do not know which svg belongs to which model,
  // we assign all of them to all models.

  // Default render options for SVG generation.
  const diagramConfiguration = resolveDiagramConfig(configurationChain);
  const renderOptions: SvgRenderOptions = {
    ...diagramConfiguration,
    prefixes: { ...prefixMap, ...diagramConfiguration.prefixes },
    language: "en",
  };

  const { diagramModels } = prepareDiagramRendering(packageId, allModels);
  const visualModels = subResources.filter((r) => r.modelType === VISUAL_MODEL).map((model) => ({
    id: model.id,
    label: model.label,
    entities: allModels[model.id] ?? {},
  }));
  if (visualModels.length === 0) {
    for (const model of modelDescriptions) {
      if (!model.isPrimary || !model.id) continue;
      visualModels.push({
        id: model.id,
        label: model.title ?? {},
        entities: await generateSemanticModelVisualModel(
          model.id,
          model.entities,
          diagramModels,
          renderOptions,
        ),
      });
    }
  }

  for (const visualModel of visualModels) {
    const resourceFileName = langPlaceholder + "/" + visualModel.id + ".svg";
    const resourceUrl = urls.artifactUrl(resourceFileName);

    // Generate SVG for each language
    for (const lang of languages) {
      const langRenderOptions = { ...renderOptions, language: lang };
      const svg = generateVisualModelSvg(visualModel.entities, diagramModels, langRenderOptions);
      await writeFile(replaceLang(resourceFileName, lang), svg);
    }

    externalArtifacts["svg"] = [
      ...(externalArtifacts["svg"] ?? []),
      {
        type: "svg",
        URL: resourceUrl,
        label: visualModel.label,
      },
    ];

    const descriptor = {
      iri: null,
      url: resourceUrl,
      role: dsvMetadataWellKnown.role.guidance,
      formatMime: dsvMetadataWellKnown.formatMime.svg,
      conformsTo: [dsvMetadataWellKnown.conformsTo.svg],
      additionalRdfTypes: [],
    } satisfies ResourceDescriptor;
    allModelsHasResource.forEach((hasResource) => hasResource.push(descriptor));
  }

  // Generate HTML document

  const additionalRdfTypes: string[] = [];
  if (hasVocabulary) {
    additionalRdfTypes.push(dsvMetadataWellKnown.additionalRdfTypes.VocabularySpecificationDocument);
  }
  if (hasApplicationProfile) {
    additionalRdfTypes.push(dsvMetadataWellKnown.additionalRdfTypes.ApplicationProfileSpecificationDocument);
  }

  const htmlDescriptor = {
    iri: baseIri,
    url: "THIS STRING WILL BE REPLACED LATER",

    role: dsvMetadataWellKnown.role.specification,
    formatMime: dsvMetadataWellKnown.formatMime.html,
    additionalRdfTypes,

    conformsTo: [],
  } satisfies ResourceDescriptor;

  // This html is a descriptor for all specifications
  allModelsHasResource.forEach((hasResource) => hasResource.push(htmlDescriptor));

  // Inject other artifacts
  if (APHasResource) {
    for (const artifact of context.artifacts) {
      const descriptor = artefactToDsv(artifact, urls.artifactUrl("en/index.html"));
      if (descriptor) {
        APHasResource.push(descriptor);
      }
    }
  }

  for (const lang of languages) {
    // Generate the DSV Metadata serialization in JSON-LD string
    // Set correct URL for the documentation
    const documentationUrl = urls.artifactUrl(`${lang}/index.html`);
    htmlDescriptor.url = documentationUrl;
    const localizedSpecifications = specifications.map((specification) => ({
      ...specification,
      resources: specification.resources.map((resource) => ({
        ...resource,
        url: replaceLang(resource.url, lang),
      })),
    }));
    const localizedExternalArtifacts = Object.fromEntries(
      Object.entries(externalArtifacts).map(([type, artifacts]) => [
        type,
        artifacts.map((artifact) => ({
          ...artifact,
          URL: replaceLang(artifact.URL, lang),
        })),
      ]),
    );
    const dsv = await DSVMetadataToJsonLdString(localizedSpecifications, {
      rootHtmlDocumentIri: htmlDescriptor.iri,
      space: 2,
      useAbsoluteUrls: false,
    });

    for (const [id, specification] of Object.entries(context.v1Context?.specifications ?? {})) {
      const targetUrls = specificationUrls[id];
      if (!targetUrls) {
        continue;
      }
      for (const artifact of (specification as { artefacts: DataSpecificationArtefact[] }).artefacts) {
        if (artifact.generator === "https://schemas.dataspecer.com/generator/template-artifact") {
          artifact.publicUrl = id === packageId ? documentationUrl : targetUrls.documentationUrl(`${lang}/index.html`);
        }
      }
    }

    const localizedModels = modelDescriptions.map((model) => {
      const owner = model.id ? semanticModelOwningPackage.get(model.id) : undefined;
      const targetUrls = owner ? specificationUrls[owner] : undefined;
      return targetUrls ? {
        ...model,
        documentationUrl: pathRelative(
          documentationUrl,
          owner === packageId ? documentationUrl : targetUrls.documentationUrl(`${lang}/index.html`),
          owner !== packageId && !targetUrls.preferRelativeLinking,
        ),
        preferDocumentationUrl: targetUrls.hasBaseUrlOverride,
      } : model;
    });

    const documentation = context.output.writePath(`${subdirectory}${lang}/index.html`);
    await documentation.write(
      await generateHtmlDocumentation(
        { data: getModelBlobData(allModels, packageId), label: rootPackageEntity.label },
        localizedModels,
        { externalArtifacts: localizedExternalArtifacts, dsv, language: lang, prefixMap },
        context,
        configurationChain,
      ),
    );
    await documentation.close();
  }
}
