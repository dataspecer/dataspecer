import { expect, it } from "vitest";
import { validateVisualModels } from "./index.ts";

it("checks represented entities in their own model and edge endpoints in their own diagram", () => {
  const node = { id: "n", type: ["visual-node"], model: "v", representedEntity: "class" };
  const edge = {
    id: "e", type: ["visual-relationship"], model: "v", representedRelationship: "rel",
    visualSource: "n", visualTarget: "other",
  };
  const models = {
    v: { class: { id: "class", type: ["class"] } },
    diagram: { n: node, e: edge },
    otherDiagram: { other: { ...node, id: "other" }, rel: { ...edge, id: "rel" } },
  };
  const findings = Object.values(validateVisualModels(models, ["diagram"]));
  expect(findings).toHaveLength(2);
  expect(findings).toContainEqual(expect.objectContaining({ entityIdentifier: "e", property: "visualTarget" }));
  expect(findings).toContainEqual(expect.objectContaining({ entityIdentifier: "e", property: "representedRelationship" }));
});

it("reports each deleted property, linked diagram and group member while keeping cross-model properties", () => {
  const models = {
    v: { c: { id: "c", type: ["class"] } },
    other: { kept: { id: "kept", type: ["relationship"] } },
    diagram: {
      n: { id: "n", type: ["visual-node"], model: "v", representedEntity: "c", content: ["kept", "removed"], visualModels: ["d1", "d2"] },
      group: { id: "group", type: ["visual-group"], content: ["n", "old"] },
    },
  };
  const findings = Object.values(validateVisualModels(models, ["diagram"]));
  expect(findings.map(item => item.validationResultType).sort()).toEqual([
    "visual.missing-content", "visual.missing-diagram", "visual.missing-diagram", "visual.missing-group-member",
  ]);
});
