import { expect, it } from "vitest";
import { MODEL_HIERARCHY_ID } from "@dataspecer/model-hierarchy";
import { coreResourceToEntity, type CoreResource } from "@dataspecer/core/core/core-resource";
import {
  DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmClassReference, DataPsmContainer, DataPsmInclude,
  DataPsmOr, DataPsmSchema,
} from "@dataspecer/core/data-psm/model";
import { validateStructureModels } from "./index.ts";

function structure(...resources: CoreResource[]) {
  return Object.fromEntries(resources.map(resource => [resource.iri!, coreResourceToEntity(resource)]));
}

it("ignores unreachable elements and continues past multiple broken references", () => {
  const schema = Object.assign(new DataPsmSchema("s"), { dataPsmRoots: ["root", "missing"], dataPsmParts: ["orphan"] });
  const root = Object.assign(new DataPsmClass("root"), { dataPsmParts: ["attr", "deleted"], dataPsmInterpretation: "class" });
  const attr = Object.assign(new DataPsmAttribute("attr"), { dataPsmInterpretation: "deleted-property", dataPsmCardinality: [2, 1] });
  const orphan = Object.assign(new DataPsmClass("orphan"), { dataPsmInterpretation: "unused" });
  const models = {
    [MODEL_HIERARCHY_ID]: { p: { id: "p", type: ["application-profile"] } },
    p: { class: { id: "class", type: ["class-profile"] } },
    s: structure(schema, root, attr, orphan),
  };
  const before = structuredClone(models);
  const results = Object.values(validateStructureModels(models, ["s"]));
  expect(results.map(item => [item.entityIdentifier, item.validationResultType]).sort()).toEqual([
    ["attr", "structure.invalid-cardinality"], ["attr", "structure.missing-interpretation"],
    ["root", "structure.missing-reference"], ["s", "structure.missing-reference"],
  ]);
  expect(results.every(result => result.entityPath.length === 0)).toBe(true);
  expect(models).toEqual(before);
  expect(() => validateStructureModels({}, [])).toThrow("Model hierarchy");
});

it("tags model-level structure findings and gives them an empty path", () => {
  const results = validateStructureModels({ [MODEL_HIERARCHY_ID]: {}, s: {} }, ["s"]);
  expect(Object.values(results)).toMatchObject([{
    type: ["validation-result", "structure-validation-result"],
    validationResultType: "structure.missing-schema", modelIdentifier: "s", entityPath: [],
  }]);
});

it("traverses includes, inheritance and local profiling while reporting unsupported targets", () => {
  const schema = Object.assign(new DataPsmSchema("s"), { dataPsmRoots: ["root"] });
  const root = Object.assign(new DataPsmClass("root"), { dataPsmTechnicalLabel: "order", dataPsmParts: ["include"] });
  const include = Object.assign(new DataPsmInclude("include"), { dataPsmIncludes: "item" });
  const item = Object.assign(new DataPsmClass("item"), { dataPsmTechnicalLabel: "item", dataPsmExtends: ["base"] });
  const base = Object.assign(new DataPsmClass("base"), { profiling: ["local", "external"] });
  const local = Object.assign(new DataPsmClass("local"), { dataPsmParts: ["unknown"] });
  const s = { ...structure(schema, root, include, item, base, local), unknown: { id: "unknown", type: ["other"] } };
  const results = validateStructureModels({ [MODEL_HIERARCHY_ID]: {}, s }, ["s"]);
  expect(Object.values(results)).toMatchObject([{
    validationResultType: "structure.unsupported-reference", property: "dataPsmParts",
    entityIdentifier: "local", entityPath: ["order", "item"], reference: { entityIdentifier: "unknown" },
  }]);
});

it("uses technical labels from the root through the parent for both broken links and unlabeled entities", () => {
  const schema = Object.assign(new DataPsmSchema("s"), { dataPsmTechnicalLabel: "schema", dataPsmRoots: ["root"] });
  const root = Object.assign(new DataPsmClass("root"), {
    dataPsmTechnicalLabel: "order", dataPsmHumanLabel: { en: "Order" }, dataPsmParts: ["association"],
  });
  const association = Object.assign(new DataPsmAssociationEnd("association"), {
    dataPsmTechnicalLabel: "shipsTo", dataPsmPart: "choice",
  });
  const choice = Object.assign(new DataPsmOr("choice"), { dataPsmChoices: ["child"] });
  const child = Object.assign(new DataPsmClass("child"), {
    dataPsmTechnicalLabel: "address", dataPsmParts: ["deleted", "value", "loop"],
  });
  const loop = Object.assign(new DataPsmAssociationEnd("loop"), { dataPsmPart: "root" });
  const value = Object.assign(new DataPsmAttribute("value"), { dataPsmInterpretation: "missing" });
  const models = { [MODEL_HIERARCHY_ID]: {}, s: structure(schema, root, association, choice, child, loop, value) };
  const results = Object.values(validateStructureModels(models, ["s"]));
  expect(results).toHaveLength(2);
  expect(results).toContainEqual(expect.objectContaining({ entityIdentifier: "child", entityPath: ["order", "shipsTo"] }));
  expect(results).toContainEqual(expect.objectContaining({ entityIdentifier: "value", entityPath: ["order", "shipsTo", "address"] }));
});

it("keeps the shortest path across roots and the same finding ID after a rename", () => {
  const schema = Object.assign(new DataPsmSchema("s"), { dataPsmRoots: ["first", "second"] });
  const first = Object.assign(new DataPsmClass("first"), { dataPsmTechnicalLabel: "first", dataPsmParts: ["wrapper"] });
  const wrapper = Object.assign(new DataPsmContainer("wrapper"), { dataPsmTechnicalLabel: "wrapper", dataPsmParts: ["value"] });
  const second = Object.assign(new DataPsmClass("second"), { dataPsmTechnicalLabel: "second", dataPsmParts: ["value"] });
  const value = Object.assign(new DataPsmAttribute("value"), { dataPsmTechnicalLabel: "cost", dataPsmCardinality: [2, 1] });
  const validate = () => Object.values(validateStructureModels({
    [MODEL_HIERARCHY_ID]: {}, s: structure(schema, first, wrapper, second, value),
  }, ["s"]));
  const findings = validate();
  expect(findings).toMatchObject([{ entityPath: ["second"] }]);
  second.dataPsmTechnicalLabel = "renamed";
  expect(validate()).toMatchObject([{ id: findings[0]!.id, entityPath: ["renamed"] }]);
});

it("checks references against the external schema roots and permits uninterpreted wrappers", () => {
  const schema = Object.assign(new DataPsmSchema("s"), { dataPsmRoots: ["choice", "association", "ref"] });
  const ref = Object.assign(new DataPsmClassReference("ref"), { dataPsmSpecification: "t", dataPsmClass: "old" });
  const other = Object.assign(new DataPsmSchema("t"), { dataPsmRoots: ["root"] });
  const models = {
    [MODEL_HIERARCHY_ID]: {},
    s: structure(schema, new DataPsmOr("choice"), new DataPsmAssociationEnd("association"), ref),
    t: structure(other, new DataPsmClass("root"), new DataPsmClass("old")),
  };
  const results = Object.values(validateStructureModels(models, ["s", "t"]));
  expect(results.map(item => item.validationResultType).sort()).toEqual([
    "structure.empty-choice", "structure.invalid-class-reference", "structure.missing-association-target",
  ]);
});
