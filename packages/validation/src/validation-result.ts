import type { LanguageString } from "@dataspecer/core/core/core-resource";
import type { Entity, EntityIdentifier } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";

/**
 * A finding is an entity. Merge validator outputs into a virtual model by ID.
 * Keep the ID stable across changes to the message, severity and labels.
 */
export interface ValidationResult extends Entity {
  type: ["validation-result", ...string[]];

  /**
   * A stable identifier for the specific type of validation result. This can be
   * used for additional sub typing of validation results, provide better
   * translations and UI.
   */
  validationResultType: string;

  /**
   * Markdown fallback for consumers unfamiliar with this error type.
   */
  markdownMessage: LanguageString;
  severity: "error" | "warning" | "info";


  modelIdentifier?: ModelIdentifier;

  /**
   * The entity that is the subject of this validation result. The entity must
   * be from {@link modelIdentifier} model.
   */
  entityIdentifier?: EntityIdentifier;

  entityLabel?: LanguageString;
}

export interface ValidationResultForModel extends ValidationResult {
  modelIdentifier: ModelIdentifier;
}

export interface ValidationResultForEntity extends ValidationResultForModel {
  entityIdentifier: EntityIdentifier;
  property?: string;
}

/**
 * The source is the entity to repair. The target may be missing.
 */
export interface ValidationResultForReference extends ValidationResultForEntity {
  property: string;
  reference:
    | { modelIdentifier: ModelIdentifier; entityIdentifier?: EntityIdentifier }
    | { modelIdentifier?: ModelIdentifier; entityIdentifier: EntityIdentifier };
}

export interface ValidationResultForConflict extends ValidationResultForEntity {
  relatedEntities: {
    modelIdentifier: ModelIdentifier;
    entityIdentifier: EntityIdentifier;
  }[];
}
