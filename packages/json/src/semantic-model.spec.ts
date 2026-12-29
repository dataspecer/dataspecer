import { expect, it } from "vitest";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { DataSpecification } from "@dataspecer/core/data-specification/model";
import { getAggregatedSemanticModel } from "./semantic-model.ts";

it("merges keyed package models and gives the generated specification precedence", () => {
  const root: EntityRecord = { shared: { id: "shared", type: ["root"] } };
  const nested: EntityRecord = { shared: { id: "shared", type: ["nested"] } };
  const own: EntityRecord = { shared: { id: "shared", type: ["own"] } };
  const specification = Object.assign(new DataSpecification(), {
    projectSemanticModels: { root, nested },
    semanticModel: own,
  });

  expect(getAggregatedSemanticModel(specification).shared).toBe(own.shared);
  delete own.shared;
  expect(getAggregatedSemanticModel(specification).shared).toBe(nested.shared);
  nested.shared = { id: "shared", type: ["updated"] };
  expect(getAggregatedSemanticModel(specification).shared).toBe(nested.shared);
});
