import type { EntityRecord } from "@dataspecer/core/entity-model";
import { expect, it } from "vitest";
import { createValidationReporter, type ValidationResult } from "./index.ts";

it("keeps IDs stable and distinguishes model, entity, property and reference identifiers containing delimiters", () => {
  const results: EntityRecord<ValidationResult> = {};
  const report = createValidationReporter(results, "a:b");
  report("test", "c", { en: "Original" });
  const [id] = Object.keys(results);
  expect(id).toBe("urn:dataspecer:validation:test:a%3Ab:entity:c");
  report("test", "c", { en: "Updated" }, { severity: "warning" });
  expect(results[id]).toMatchObject({ id, markdownMessage: { en: "Updated" }, severity: "warning" });
  createValidationReporter(results, "a")("test", "b:c", { en: "Other model" });
  for (const entityIdentifier of ["x", "y"]) {
    report("test", "c", { en: "Missing" }, { property: "parts", reference: { entityIdentifier } });
  }
  report("test", "c", { en: "Missing" }, { property: "roots", reference: { entityIdentifier: "x" } });
  expect(Object.keys(results)).toHaveLength(5);
});

it("encodes IRIs and distinguishes model and entity targets in validation URNs", () => {
  const results: EntityRecord<ValidationResult> = {};
  const report = createValidationReporter(results, "https://example.org/a#b");
  report("missing", "x", { en: "Missing model" }, { property: "link", reference: { modelIdentifier: "y" } });
  report("missing", "x", { en: "Missing entity" }, { property: "link", reference: { entityIdentifier: "y" } });
  const prefix = "urn:dataspecer:validation:missing:https%3A%2F%2Fexample.org%2Fa%23b:entity:x:property:link";
  expect(Object.keys(results)).toEqual([`${prefix}:target-model:y`, `${prefix}:target-entity:y`]);
});
