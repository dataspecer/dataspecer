import { expect, it } from "vitest";
import { MODEL_HIERARCHY_ID } from "@dataspecer/model-hierarchy";
import { validateProfileModels } from "./index.ts";

const hierarchy = {
  v: { id: "v", type: ["vocabulary"] },
  p: { id: "p", type: ["application-profile"] },
  other: { id: "other", type: ["application-profile"] },
};
const classProfile = (id: string, ...profiling: string[]) => ({ id, profiling, type: ["class-profile"] });
const vocabulary = {
  c: { id: "c", type: ["class"] },
  a: { id: "a", type: ["relationship"], ends: [{ iri: null, concept: "c" }, { iri: "a", concept: "http://www.w3.org/2001/XMLSchema#string" }] },
  r: { id: "r", type: ["relationship"], ends: [{ iri: "r", concept: "c" }, { iri: null, concept: "c" }] },
};

it("checks targets and usage notes on class profiles and both relationship ends", () => {
  const p = {
    bad: { ...classProfile("bad", "a", "x", "y"), usageNoteFromProfiled: "c" },
    empty: classProfile("empty"),
    property: { id: "property", type: ["relationship-profile"], ends: [
      { profiling: ["r", "c"], usageNoteFromProfiled: "r" }, { profiling: ["a"] },
    ] },
    valid: { ...classProfile("valid", "upstream"), usageNoteFromProfiled: "upstream" },
  };
  const other = { upstream: classProfile("upstream", "c") };
  const results = validateProfileModels({ [MODEL_HIERARCHY_ID]: hierarchy, p, v: vocabulary, other }, ["p"]);
  expect(Object.values(results).map(item => item.validationResultType).sort()).toEqual([
    "profile.empty", "profile.invalid-class-target", "profile.invalid-relationship-target",
    "profile.invalid-usage-note-source", "profile.invalid-usage-note-source",
    "profile.missing-target", "profile.missing-target", "profile.mixed-relationships",
  ]);
  expect(() => validateProfileModels({}, [])).toThrow("Model hierarchy");
});

it("reports direct and transitive cycles only for participants in the requested models", () => {
  const p = {
    self: classProfile("self", "self"), local: classProfile("local", "remote"),
    outside: classProfile("outside", "local"),
  };
  const other = { remote: classProfile("remote", "local") };
  const results = validateProfileModels({ [MODEL_HIERARCHY_ID]: hierarchy, p, other }, ["p"]);
  expect(Object.values(results).map(item => item.entityIdentifier).sort()).toEqual(["local", "self"]);
  expect(Object.values(results).every(item => item.validationResultType === "profile.cycle")).toBe(true);
});
