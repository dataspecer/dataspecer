import type { ModelIdentifier } from "@dataspecer/core/model";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import type { DataSpecification } from "@dataspecer/core/data-specification/model";

/**
 * Semantic models attached to the specification by the caller of the
 * generators. They are not part of the specification type itself.
 */
interface WithSemanticModels {
  /**
   * Semantic model of the specification itself.
   */
  semanticModel?: EntityRecord;

  /**
   * Semantic models keyed by package/specification identifier. Packages are
   * inserted from outermost to nested to preserve merge precedence.
   */
  projectSemanticModels?: Record<ModelIdentifier, EntityRecord>;
}

/**
 * Aggregated semantic entities available for generating the specification.
 *
 * Each package of the project has its own semantic model. A structure may be
 * interpreted by entities of any of them, for example when it references a
 * structure of another specification, hence they are all taken into account.
 * The model of the generated specification takes precedence.
 */
export function getAggregatedSemanticModel(specification: DataSpecification): EntityRecord {
  const { semanticModel, projectSemanticModels } = specification as DataSpecification & WithSemanticModels;

  const entities: EntityRecord = {};
  for (const source of [...Object.values(projectSemanticModels ?? {}), semanticModel]) {
    Object.assign(entities, source);
  }
  return entities;
}
