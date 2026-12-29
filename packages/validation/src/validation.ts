import type { LanguageString } from "@dataspecer/core/core/core-resource";
import type { EntityIdentifier, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import type {
  ValidationResult, ValidationResultForConflict, ValidationResultForModel, ValidationResultForReference,
} from "./validation-result.ts";

/**
 * Run a validator on a snapshot including its dependencies.
 * Only the requested models receive findings.
 * Reuse the returned IDs to reconcile findings after changes.
 *
 * @example const findings = validateSemanticModels(models, [vocabularyId]);
 */
export type ModelValidator<Result extends ValidationResult = ValidationResult> = (
  models: Record<ModelIdentifier, EntityRecord>,
  modelIdentifiers: ModelIdentifier[],
) => EntityRecord<Result>;

/**
 * Collect findings for one model. Qualify error types by validator and identify
 * individual broken links by property and target, independent of array order.
 */
export function createValidationReporter(results: EntityRecord<ValidationResult>, modelIdentifier: ModelIdentifier) {
  return (
    validationResultType: string,
    entityIdentifier: EntityIdentifier | undefined,
    markdownMessage: LanguageString,
    details: {
      severity?: ValidationResult["severity"];
      relatedEntities?: ValidationResultForConflict["relatedEntities"];
    } & ({ property?: string; reference?: never } | Pick<ValidationResultForReference, "property" | "reference">) = {},
  ) => {
    const { property, reference } = details;
    const parts = [validationResultType, modelIdentifier];
    if (entityIdentifier !== undefined) parts.push("entity", entityIdentifier);
    if (property !== undefined) parts.push("property", property);
    if (reference?.modelIdentifier !== undefined) parts.push("target-model", reference.modelIdentifier);
    if (reference?.entityIdentifier !== undefined) parts.push("target-entity", reference.entityIdentifier);
    const id = "urn:dataspecer:validation:" + parts.map(encodeURIComponent).join(":");
    const result: ValidationResultForModel = {
      id, type: ["validation-result"], validationResultType, modelIdentifier, entityIdentifier, markdownMessage,
      severity: "error", ...details,
    };
    results[id] = result;
  };
}

export function isValidCardinality(value: unknown): value is [number, number | null] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [min, max] = value;
  return Number.isInteger(min) && min >= 0 && (max === null || (Number.isInteger(max) && max >= min));
}

/**
 * Follows references iteratively, including in cyclic or deeply nested models.
 */
export function hasPath<T>(from: T, to: T, next: (value: T) => Iterable<T>): boolean {
  const visited = new Set<T>();
  const pending = [from];
  while (pending.length) {
    const current = pending.pop()!;
    if (current === to) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const target of next(current)) pending.push(target);
  }
  return false;
}
