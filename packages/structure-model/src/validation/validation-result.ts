import type { ValidationResult, ValidationResultForModel } from "@dataspecer/validation";

export const STRUCTURE_VALIDATION_RESULT = "structure-validation-result";

export interface StructureModelValidationResult extends ValidationResultForModel {
  type: ["validation-result", typeof STRUCTURE_VALIDATION_RESULT, ...string[]];

  /**
   * Technical labels from the root through the parent. Empty for roots and model-level findings.
   */
  entityPath: string[];
}

export function isStructureModelValidationResult(result: ValidationResult): result is StructureModelValidationResult {
  return result.type[1] === STRUCTURE_VALIDATION_RESULT;
}
