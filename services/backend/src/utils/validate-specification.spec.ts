import { LOCAL_PACKAGE, LOCAL_SEMANTIC_MODEL, V1, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import { coreResourceToEntity } from "@dataspecer/core/core/core-resource";
import { DataPsmAttribute, DataPsmClass, DataPsmSchema } from "@dataspecer/core/data-psm/model";
import { PROJECT_MODEL_ID, PROJECT_MODEL_MODEL_ENTITY } from "@dataspecer/core/project-model";
import { isStructureModelValidationResult } from "@dataspecer/structure-model/validation";
import { validateSpecification } from "./validate-specification.ts";

const resource = (id: string, modelType: string) => ({
  id, modelType, type: [PROJECT_MODEL_MODEL_ENTITY], label: {}, description: {}, projectId: "root",
});

it("reports duplicate class IRIs separately in a vocabulary and its application profile", () => {
  const iri = "https://example.com/shared";
  const models = {
    [PROJECT_MODEL_ID]: {
      root: { ...resource("root", LOCAL_PACKAGE), subModels: ["v", "p"] },
      v: resource("v", LOCAL_SEMANTIC_MODEL), p: resource("p", LOCAL_SEMANTIC_MODEL),
    },
    v: {
      a: { id: "a", type: ["class"], iri },
      b: { id: "b", type: ["class"], iri },
    },
    p: {
      ap: { id: "ap", type: ["class-profile"], iri, profiling: ["a"] },
      bp: { id: "bp", type: ["class-profile"], iri, profiling: ["b"] },
    },
  };
  const results = Object.values(validateSpecification("root", models));
  expect(results).toHaveLength(4);
  for (const [modelIdentifier, subject, other] of [
    ["v", "a", "b"], ["v", "b", "a"], ["p", "ap", "bp"], ["p", "bp", "ap"],
  ]) {
    expect(results.find(result => result.entityIdentifier === subject)).toMatchObject({
      validationResultType: "semantic.duplicate-iri", modelIdentifier,
      relatedEntities: [{ modelIdentifier, entityIdentifier: other }],
    });
  }
});

it("returns a single record for local models, resolving references to read-only dependencies", () => {
  const models = {
    [PROJECT_MODEL_ID]: {
      root: { ...resource("root", LOCAL_PACKAGE), subModels: ["v", "p", "s", "d", "import"] },
      v: resource("v", LOCAL_SEMANTIC_MODEL), p: resource("p", LOCAL_SEMANTIC_MODEL),
      s: resource("s", V1.PSM), d: resource("d", VISUAL_MODEL),
      import: resource("import", LOCAL_SEMANTIC_MODEL),
    },
    v: { bad: { id: "bad", type: ["relationship"], ends: [] } },
    p: {
      empty: { id: "empty", type: ["class-profile"], name: { en: "Empty profile" }, profiling: [] },
      valid: { id: "valid", type: ["class-profile"], profiling: ["upstream"] },
    },
    s: {
      s: coreResourceToEntity(Object.assign(new DataPsmSchema("s"), { dataPsmRoots: ["order"] })),
      order: coreResourceToEntity(Object.assign(new DataPsmClass("order"), { dataPsmTechnicalLabel: "order", dataPsmParts: ["price"] })),
      price: coreResourceToEntity(Object.assign(new DataPsmAttribute("price"), {
        dataPsmHumanLabel: { en: "Price", cs: "Cena" }, dataPsmTechnicalLabel: "price", dataPsmInterpretation: "deleted",
      })),
    },
    d: { n: { id: "n", type: ["visual-node"], model: "v", representedEntity: "removed", content: ["price"] } },
    import: {
      import: { id: "import", type: [LOCAL_SEMANTIC_MODEL], source: { type: "snapshot", provider: "rdfs", urls: [] } },
      upstream: { id: "upstream", type: ["class"] },
      unrelated: { id: "unrelated", type: ["relationship"], ends: [] },
    },
  };
  const before = structuredClone(models);
  const results = validateSpecification("root", models);
  expect(Object.values(results).map(item => item.modelIdentifier).sort()).toEqual(["d", "d", "p", "s", "v"]);
  expect(Object.values(results)).toContainEqual(expect.objectContaining({
    validationResultType: "visual.missing-content", reference: { entityIdentifier: "price" },
  }));
  expect(Object.values(results).find(item => item.entityIdentifier === "empty")?.entityLabel).toEqual({ en: "Empty profile" });
  expect(Object.values(results).find(item => item.entityIdentifier === "price")).toMatchObject({
    entityPath: ["order"], entityLabel: { en: "Price", cs: "Cena" },
  });
  for (const [id, result] of Object.entries(results)) {
    expect(result.id).toBe(id);
    expect(isStructureModelValidationResult(result)).toBe(result.modelIdentifier === "s");
    if (result.modelIdentifier === "s") {
      expect(result.type).toEqual(["validation-result", "structure-validation-result"]);
    } else {
      expect(result.type).toEqual(["validation-result"]);
      expect(result).not.toHaveProperty("entityPath");
    }
  }
  expect(validateSpecification("root", models)).toEqual(results);
  expect(models).toEqual(before);
});
