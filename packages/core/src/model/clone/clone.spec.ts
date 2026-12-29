import { describe, expect, it } from "vitest";
import { createRemoveEntityOperation, createSetEntityOperation } from "../../operation/entity-operations.ts";
import { PROJECT_MODEL_ID } from "../../project-model/model.ts";
import { createCreateModelOperation, createCreateProjectOperation, createRemoveModelOperation } from "../../project-model/operations.ts";
import { createIdMapping, remapModels } from "./index.ts";

describe("createIdMapping", () => {
  it("extends one mapping across selections and preserves external entity IRIs", () => {
    const external = "https://example.org/term";
    const model = "https://example.org/model";
    const mapping = new Map([["local", "preset"]]);
    const entities = {
      local: { id: "local", type: [] },
      "urn:term": { id: "urn:term", type: [] },
      [external]: { id: external, type: [] },
    };
    expect(createIdMapping({ [model]: entities }, undefined, mapping)).toBe(mapping);
    const term = mapping.get("urn:term");
    createIdMapping({ second: entities, [PROJECT_MODEL_ID]: { [model]: { id: model, type: [] } } }, [], mapping);
    expect(mapping.get("local")).toBe("preset");
    expect(mapping.get("urn:term")).toBe(term);
    expect([...mapping.keys()].sort()).toEqual([model, "local", "second", "urn:term"].sort());
    expect(new Set(mapping.values()).size).toBe(4);
    for (const [oldId, newId] of mapping) {
      expect(newId).not.toBe(oldId);
    }
  });

  it("finds historical models while leaving historical entity IDs alone", () => {
    const transactions = [{
      id: "transaction",
      operations: [
        { modelId: PROJECT_MODEL_ID, operation: createCreateProjectOperation("project") },
        { modelId: PROJECT_MODEL_ID, operation: createCreateModelOperation("project", "kind", "created") },
        { modelId: PROJECT_MODEL_ID, operation: createRemoveModelOperation("deleted") },
        { modelId: PROJECT_MODEL_ID, operation: createSetEntityOperation({ id: "legacy", type: [] }) },
        { modelId: "created", operation: createRemoveEntityOperation("historical") },
      ],
    }];
    const mapping = createIdMapping({}, transactions);
    expect([...mapping.keys()].sort()).toEqual(["created", "deleted", "legacy", "project"]);
  });
});

describe("remapModels", () => {
  it("copies nested keys, references, arrays and transaction events in a single pass", () => {
    const mapping = new Map([["a", "b"], ["b", "c"]]);
    const entity = { id: "b", type: [], data: { a: ["a", "b", "a#fragment", null, 2, false] } };
    const models = { a: { b: entity } };
    const transactions = [{
      id: "transaction",
      operations: [{ modelId: "a", operation: createSetEntityOperation(entity) }],
      downEvents: { a: { b: null } },
    }];
    const copy = remapModels(mapping, models, transactions);
    const result = { id: "c", type: [], data: { b: ["b", "c", "a#fragment", null, 2, false] } };
    expect(copy.models).toEqual({ b: { c: result } });
    expect(copy.transactions).toEqual([{
      id: "transaction",
      operations: [{ modelId: "b", operation: { ...transactions[0].operations[0].operation, entity: result } }],
      downEvents: { b: { c: null } },
    }]);
    expect(copy.models.b.c.type).not.toBe(entity.type);
    expect(copy.transactions[0].operations[0].operation.entity).not.toBe(entity);
    expect(models.a.b.data.a[0]).toBe("a");
    expect(transactions[0].operations[0].modelId).toBe("a");
    expect(remapModels(mapping, models).transactions).toBeUndefined();
  });
});
