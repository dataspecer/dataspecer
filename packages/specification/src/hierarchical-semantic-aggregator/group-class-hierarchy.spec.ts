import { describe, expect, it } from "vitest";
import { SEMANTIC_MODEL_CLASS, SEMANTIC_MODEL_GENERALIZATION, type SemanticModelClass, type SemanticModelGeneralization } from "@dataspecer/core-v2/semantic-model/concepts";
import { SEMANTIC_MODEL_CLASS_PROFILE } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import type { ExternalSemanticEntity } from "./interfaces.ts";
import { groupClassHierarchy } from "./group-class-hierarchy.ts";

function classEntity(id: string, profiling?: string[]): ExternalSemanticEntity<SemanticModelClass> {
  return {
    ...{
      id, iri: `https://example.com/${id}`, name: { en: id }, description: {},
      type: profiling ? [SEMANTIC_MODEL_CLASS, SEMANTIC_MODEL_CLASS_PROFILE] : [SEMANTIC_MODEL_CLASS],
      ...(profiling ? { profiling } : {}),
    } as SemanticModelClass,
    originatingModel: [],
  };
}

function generalization(child: string, parent: string): ExternalSemanticEntity<SemanticModelGeneralization> {
  return {
    id: `${child}-${parent}`, type: [SEMANTIC_MODEL_GENERALIZATION], iri: null, child, parent,
    originatingModel: [],
  };
}

describe("groupClassHierarchy", () => {
  it("merges a profiled source into its local class while keeping genuine ancestors", () => {
    const local = classEntity("local", ["source"]);
    const source = classEntity("source");
    const parent = classEntity("parent");
    const hierarchy = [local, source, parent, generalization("source", "parent")];
    const before = structuredClone(hierarchy);
    const groups = groupClassHierarchy("local", hierarchy, { local });
    expect(groups.map(group => group.classIds)).toEqual([["local", "source"], ["parent"]]);
    expect(groups[0]!.entity).toBe(local);
    expect(groups[1]!.entity).toBe(parent);
    expect(hierarchy).toEqual(before);
  });

  it("groups multiple immediate sources and their upstream profiling chains", () => {
    const local = classEntity("local", ["upstream", "second"]);
    const hierarchy = [local, classEntity("upstream", ["source"]), classEntity("source"), classEntity("second")];
    expect(groupClassHierarchy("local", hierarchy, { local }).map(group => group.classIds))
      .toEqual([["local", "upstream", "second", "source"]]);
  });

  it("keeps distinct local profiles separate even when they share a source", () => {
    const first = classEntity("first", ["source"]);
    const second = classEntity("second", ["source"]);
    const hierarchy = [first, second, classEntity("source"), generalization("first", "second")];
    const groups = groupClassHierarchy("first", hierarchy, { first, second });
    expect(groups.map(group => group.classIds)).toEqual([["first", "source"], ["second", "source"]]);
  });

  it("does not request sources absent from a read-only hierarchy", () => {
    const local = classEntity("local", ["source"]);
    expect(groupClassHierarchy("local", [local], { local }).map(group => group.classIds))
      .toEqual([["local"]]);
  });

  it("does not merge classes by their IRI", () => {
    const local = classEntity("local");
    const parent = classEntity("parent");
    parent.iri = local.iri;
    expect(groupClassHierarchy("local", [local, parent, generalization("local", "parent")], { local })
      .map(group => group.classIds)).toEqual([["local"], ["parent"]]);
  });

  it("handles cycles and shared ancestors without duplicating entries", () => {
    const local = classEntity("local", ["source"]);
    const hierarchy = [local, classEntity("source"), classEntity("left"), classEntity("right"), classEntity("top"),
      generalization("source", "local"), generalization("source", "left"), generalization("source", "right"),
      generalization("left", "top"), generalization("right", "top"), generalization("top", "source")];
    expect(groupClassHierarchy("local", hierarchy, { local }).map(group => group.classIds))
      .toEqual([["local", "source"], ["left"], ["right"], ["top"]]);
  });

  it("keeps local profiling links as separate entries in legacy data", () => {
    const child = classEntity("child", ["parent"]);
    const parent = classEntity("parent", ["source"]);
    expect(groupClassHierarchy("child", [child, parent, classEntity("source")], {
      child, parent,
    }).map(group => group.classIds)).toEqual([["child"], ["parent", "source"]]);
  });
});
