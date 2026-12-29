import { expect, it } from "vitest";
import { MODEL_HIERARCHY_ID } from "@dataspecer/model-hierarchy";
import { LOCAL_SEMANTIC_MODEL } from "@dataspecer/core-v2/model/known-models";
import { validateSemanticModels } from "./index.ts";

const hierarchy = { a: { id: "a", type: ["vocabulary"] }, b: { id: "b", type: ["vocabulary"] } };
const datatype = "http://www.w3.org/2001/XMLSchema#string";
const concept = (id: string, iri: string | null = null) => ({ id, type: ["class"], iri });
const generalization = (id: string, child: string, parent: string) => ({ id, type: ["generalization"], child, parent });
const relationship = (id: string, domain: string | null, range: string | null) => ({
  id, type: ["relationship"], ends: [{ iri: id, concept: range }, { iri: null, concept: domain }],
});

it("resolves relative class and relationship end IRIs, including reversed ends and distinct models", () => {
  const models = {
    [MODEL_HIERARCHY_ID]: hierarchy,
    a: {
      a: { id: "a", type: [LOCAL_SEMANTIC_MODEL], baseIri: "https://example.com/" },
      r: relationship("r", "c", datatype),
    },
    b: { c: concept("c", "https://example.com/r"), d: concept("d"), e: concept("e") },
  };
  expect(validateSemanticModels(models, ["a"])).toEqual({});
  const results = validateSemanticModels(models, ["a", "b"]);
  expect(Object.values(results)).toHaveLength(2);
  expect(Object.values(results)).toContainEqual(expect.objectContaining({
    validationResultType: "semantic.duplicate-iri", entityIdentifier: "c", relatedEntities: [{ modelIdentifier: "a", entityIdentifier: "r" }],
  }));
  expect(validateSemanticModels(models, ["b", "a"])).toEqual(results);
});

it("reports malformed ends, missing concepts, missing targets and datatype domains separately", () => {
  const a = {
    count: { id: "count", type: ["relationship"], ends: [] },
    empty: relationship("empty", null, null),
    bad: relationship("bad", datatype, "absent"),
  };
  const results = validateSemanticModels({ [MODEL_HIERARCHY_ID]: hierarchy, a }, ["a"]);
  expect(Object.values(results).map(item => item.validationResultType).sort()).toEqual([
    "semantic.datatype-domain", "semantic.invalid-range", "semantic.missing-domain",
    "semantic.missing-range", "semantic.relationship-end-count",
  ]);
  expect(() => validateSemanticModels({}, [])).toThrow("Model hierarchy");
});

it("distinguishes parallel edges, alternate paths, incompatible entities and cycles through dependencies", () => {
  const a = {
    x: concept("x"), y: concept("y"), z: concept("z"), r: relationship("r", "x", "y"),
    xy: generalization("xy", "x", "y"), copy: generalization("copy", "x", "y"),
    xz: generalization("xz", "x", "z"), incompatible: generalization("incompatible", "x", "r"),
    cycle: generalization("cycle", "y", "w"),
  };
  const b = { w: concept("w"), back: generalization("back", "w", "y"), yz: generalization("yz", "y", "z") };
  const results = Object.values(validateSemanticModels({ [MODEL_HIERARCHY_ID]: hierarchy, a, b }, ["a"]));
  expect(results.map(item => [item.entityIdentifier, item.validationResultType]).sort()).toEqual([
    ["copy", "semantic.duplicate-generalization"], ["cycle", "semantic.generalization-cycle"],
    ["incompatible", "semantic.incompatible-generalization"], ["xy", "semantic.duplicate-generalization"],
    ["xz", "semantic.redundant-generalization"],
  ]);
  expect(results.find(item => item.entityIdentifier === "xz")?.severity).toBe("warning");
});

it("retains distinct conflicts on the same relationship and checks both cardinalities", () => {
  const a = {
    x: concept("x", "first"), y: concept("y", "second"),
    r: { id: "r", type: ["relationship"], iri: "first", ends: [
      { iri: null, concept: "x", cardinality: [-1, null] },
      { iri: "second", concept: "y", cardinality: [2, 1] },
    ] },
  };
  const findings = Object.values(validateSemanticModels({ [MODEL_HIERARCHY_ID]: hierarchy, a }, ["a"]));
  expect(findings.filter(item => item.entityIdentifier === "r").map(item => item.validationResultType).sort()).toEqual([
    "semantic.duplicate-iri", "semantic.duplicate-iri", "semantic.invalid-cardinality", "semantic.invalid-cardinality",
  ]);
});
