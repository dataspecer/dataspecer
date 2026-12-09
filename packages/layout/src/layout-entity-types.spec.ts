import { describe, expect, it } from "vitest";
import { SEMANTIC_MODEL_CLASS, type SemanticModelClass, type SemanticModelEntity } from "@dataspecer/core-v2/semantic-model/concepts";
import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import { isVisualNode } from "@dataspecer/visual-model";
import { getDefaultUserGivenAlgorithmConfigurationsFull, performLayoutOfSemanticModel } from "./index.ts";

describe("semantic model layout of entities that are not classes", () => {
  it("lays out only the classes of a model with a controlled vocabulary assignment", async () => {
    const classes = ["a", "b"].map((id): SemanticModelClass => ({
      id,
      type: [SEMANTIC_MODEL_CLASS],
      iri: `https://example.com/${id}`,
      name: { en: id },
      description: {},
    }));
    const assignment: Entity = { id: "assignment", type: ["controlled-vocabulary-assignment"] };
    const model = Object.fromEntries([...classes, assignment].map((entity) => [entity.id, entity])) as EntityRecord<SemanticModelEntity>;

    const configuration = getDefaultUserGivenAlgorithmConfigurationsFull();
    configuration.chosenMainAlgorithm = "elk_stress";
    configuration.main.elk_stress.interactive = false;
    configuration.main.elk_stress.number_of_new_algorithm_runs = 1;

    const result = await performLayoutOfSemanticModel(model, "model", configuration, {
      getWidth: () => 120,
      getHeight: () => 60,
    });

    const nodes = Object.values(result).map(({ visualEntity }) => visualEntity).filter(isVisualNode);
    expect(nodes.map((node) => node.representedEntity).sort()).toEqual(["a", "b"]);
  });
});
