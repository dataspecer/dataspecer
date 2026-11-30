import type { ModelIdentifier } from "@dataspecer/core/model";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import type { AllConfiguration } from "../all-configuration.ts";
import type { Configuration, ConfigurationChain } from "@dataspecer/core/configuration";
import { Package } from "@dataspecer/core-v2/project";
import { LanguageString } from "@dataspecer/core/core/core-resource";

export type DataSpecification = Package & {
  /**
   * ID of the parent package that is being interpreted as Data Specification.
   */
  id: string;

  type: string;

  label: LanguageString;
  tags: string[];

  dataStructures: DataSpecificationStructure[];

  /**
   * List of external data specifications (projects) that are imported. This way
   * of doing imports is deprecated because individual projects should be
   * completely independent. However, this way is still used for classical reuse.
   *
   * @deprecated Soon to be deprecated. Use sub-packages instead.
   */
  importsDataSpecificationIds: string[];

  /**
   * List of artifact configurations.
   */
  artifactConfigurations: ArtifactConfigurationDescriptor[];

  /**
   * Additional data that can be used to store user preferences.
   */
  userPreferences: Configuration;

  configurationChain: ConfigurationChain<AllConfiguration>;

  /**
   * Aggregated semantic model of the given data specification.
   */
  semanticModel?: EntityRecord;

  /**
   * Effective concepts of project packages, keyed by package/specification identifier.
   */
  projectSemanticModels?: Record<ModelIdentifier, EntityRecord>;
};

export type DataSpecificationStructure = {
  id: string;
  label: LanguageString;
}

export type ArtifactConfigurationDescriptor = {
  id: string;
  label: LanguageString;
}
