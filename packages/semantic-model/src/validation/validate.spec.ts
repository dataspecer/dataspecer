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

it("allows the same resolved IRI in distinct vocabularies and profiles", () => {
  const models = {
    [MODEL_HIERARCHY_ID]: { ...hierarchy, p: { id: "p", type: ["application-profile"] } },
    a: {
      a: { id: "a", type: [LOCAL_SEMANTIC_MODEL], baseIri: "https://example.com/" },
      r: relationship("r", "c", datatype),
    },
    b: { c: concept("c", "https://example.com/r"), d: concept("d"), e: concept("e") },
    p: { cp: { id: "cp", type: ["class-profile"], iri: "https://example.com/r", profiling: ["c"] } },
  };
  expect(validateSemanticModels(models, ["a", "b", "p"])).toEqual({});
});

it.each([
  { modelType: "vocabulary", classType: "class", relationshipType: "relationship" },
  { modelType: "application-profile", classType: "class-profile", relationshipType: "relationship-profile" },
])("reports collisions between classes, attributes and associations in one $modelType", ({ modelType, classType, relationshipType }) => {
  const models = {
    [MODEL_HIERARCHY_ID]: { m: { id: "m", type: [modelType] } },
    m: {
      m: { id: "m", type: [LOCAL_SEMANTIC_MODEL], baseIri: "https://example.com/" },
      c: { id: "c", type: [classType], iri: "https://example.com/shared" },
      attribute: { id: "attribute", type: [relationshipType], ends: [
        { iri: "shared", concept: datatype }, { iri: null, concept: "c" },
      ] },
      association: { id: "association", type: [relationshipType], ends: [
        { iri: null, concept: "c" }, { iri: "shared", concept: "c" },
      ] },
    },
  };
  const results = Object.values(validateSemanticModels(models, ["m"]));
  const properties = { c: "iri", attribute: "ends[0].iri", association: "ends[1].iri" };
  expect(results).toHaveLength(3);
  for (const [id, property] of Object.entries(properties)) {
    expect(results.find(item => item.entityIdentifier === id)).toMatchObject({
      validationResultType: "semantic.duplicate-iri", severity: "error", modelIdentifier: "m", property,
      relatedEntities: Object.keys(properties).filter(other => other !== id)
        .map(entityIdentifier => ({ modelIdentifier: "m", entityIdentifier })),
    });
  }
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
