import { describe, expect, it } from "vitest";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { applyOperationsToSemanticModel } from "@dataspecer/core-v2/semantic-model";
import { createClass, createRelationship } from "@dataspecer/core-v2/semantic-model/operations";
import type { SemanticModelClass, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { SemanticClassProfileAggregator, SemanticRelationshipProfileAggregator } from "@dataspecer/core-v2/semantic-model/profile/aggregator";
import type { SemanticModelClassProfile, SemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { createDefaultSemanticModelProfileOperationFactory } from "@dataspecer/core-v2/semantic-model/profile/operations";
import { splitProfileToSingleConcepts } from "./split-profile-to-single-concepts.ts";

const factory = createDefaultSemanticModelProfileOperationFactory();

describe("splitting aggregated profiles into concepts", () => {
  it("follows nested sources and keeps the nearest profile of a single concept", () => {
    const entities: EntityRecord = {};
    applyOperationsToSemanticModel(entities, [
      createClass({ id: "a", iri: "https://example.com/a" }),
      createClass({ id: "b", iri: "https://example.com/b" }),
      factory.createClassProfile({ id: "single", profiling: ["a"] }),
      factory.createClassProfile({ id: "combined", profiling: ["single", "b"] }),
      factory.createClassProfile({ id: "outer", profiling: ["combined"] }),
    ]);
    const a = entities.a as SemanticModelClass;
    const b = entities.b as SemanticModelClass;
    const single = SemanticClassProfileAggregator.aggregate(entities.single as SemanticModelClassProfile, [a]);
    const combined = SemanticClassProfileAggregator.aggregate(entities.combined as SemanticModelClassProfile, [single, b]);
    const outer = SemanticClassProfileAggregator.aggregate(entities.outer as SemanticModelClassProfile, [combined]);

    expect(outer.sources).toEqual([combined]);
    expect(combined.sources).toEqual([single, b]);
    expect(splitProfileToSingleConcepts(outer)).toEqual([single, b]);
    expect(splitProfileToSingleConcepts(single)[0]).toBe(single);
    expect(splitProfileToSingleConcepts(a)[0]).toBe(a);
  });

  it("records each relationship source once when both ends profile it", () => {
    const entities: EntityRecord = {};
    applyOperationsToSemanticModel(entities, [
      createRelationship({ id: "a", ends: [{ iri: "https://example.com/a" }, {}] }),
      createRelationship({ id: "b", ends: [{ iri: "https://example.com/b" }, {}] }),
      factory.createRelationshipProfile({ id: "combined", ends: [
        { concept: "class", profiling: ["a", "b"] },
        { concept: "class", profiling: ["a", "b", "missing"] },
      ] }),
    ]);
    const a = entities.a as SemanticModelRelationship;
    const b = entities.b as SemanticModelRelationship;
    const combined = SemanticRelationshipProfileAggregator.aggregate(
      entities.combined as SemanticModelRelationshipProfile, [a, b]);

    expect(combined.sources).toEqual([a, b]);
    expect(splitProfileToSingleConcepts(combined)).toEqual([a, b]);
  });
});
