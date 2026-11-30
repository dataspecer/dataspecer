import { describe, expect, it } from "vitest";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { createSetEntityOperation, createUpdateEntityOperation } from "@dataspecer/core/operation";
import { createDefaultSemanticModelProfileOperationFactory } from "@dataspecer/core-v2/semantic-model/profile/operations";
import { validateApplicationProfileOperations } from "./application-profile-editing.ts";

const factory = createDefaultSemanticModelProfileOperationFactory();

describe("application profile write policy", () => {
  it("detects duplicate profiles within one batch without mutating the input", () => {
    const entities: EntityRecord = {};
    expect(() => validateApplicationProfileOperations(entities, [
      factory.createClassProfile({ id: "first", profiling: ["source"] }),
      factory.createClassProfile({ id: "second", profiling: ["source"] }),
    ], { canAddDuplicateProfiles: false })).toThrow("already exists");
    expect(entities).toEqual({});
  });

  it("detects same-model profiling of an entity created earlier in the batch", () => {
    expect(() => validateApplicationProfileOperations({}, [
      factory.createClassProfile({ id: "first", profiling: ["source"] }),
      factory.createClassProfile({ id: "second", profiling: ["first"] }),
    ], {})).toThrow("same application profile");
  });

  it("uses the executor's target identifier for modifications", () => {
    const first = { id: "first", type: ["class-profile"], profiling: ["source"] };
    expect(() => validateApplicationProfileOperations({ first }, [
      factory.modifyClassProfile("first", { profiling: ["first"] }),
    ], {})).toThrow("same application profile");
  });

  it("checks generic writes and preserves raw entities during successful validation", () => {
    const first = { id: "first", type: ["class-profile"], profiling: ["source"], iri: "Relative" };
    const entities = { first };
    const before = structuredClone(entities);
    expect(() => validateApplicationProfileOperations(entities, [
      createUpdateEntityOperation("first", { name: { en: "Changed" } }),
    ], { canAddEntities: false, canAddDuplicateProfiles: false })).not.toThrow();
    expect(entities).toEqual(before);
    expect(() => validateApplicationProfileOperations(entities, [
      createSetEntityOperation({ ...first, id: "second" }),
    ], { canAddEntities: false })).toThrow("Adding entities is not allowed");
  });
});
