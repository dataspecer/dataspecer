import { describe, expect, it, vi } from "vitest";
import { LOCAL_PACKAGE, V1 } from "@dataspecer/core-v2/model/known-models";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { createUpdateEntityOperation } from "@dataspecer/core/operation";
import { PROJECT_MODEL_MODEL_ENTITY, type PackageEntity } from "@dataspecer/core/project-model";
import { getDataSpecificationWithModels } from "./adapter.ts";

function models(): Record<string, EntityRecord> {
  const project: PackageEntity = {
    id: "project", type: [PROJECT_MODEL_MODEL_ENTITY], modelType: LOCAL_PACKAGE,
    projectId: "project", subModels: ["local", "second-local", "nested"], reusedProjects: [], label: {}, description: {},
  };
  const nested: PackageEntity = { ...project, id: "nested", subModels: ["foreign"] };
  return {
    _project_model: {
      project, nested,
      ...Object.fromEntries(["local", "second-local", "foreign"].map(id => [id, {
        id, type: [PROJECT_MODEL_MODEL_ENTITY], modelType: V1.PSM, projectId: "project", label: {}, description: {},
      }])),
    },
    project: { project: { id: "project", type: [] } },
    nested: { nested: { id: "nested", type: [] } },
    ...Object.fromEntries(["local", "second-local", "foreign"].map(id => [id, {
      [id]: { id, type: [] },
      [`${id}-class`]: { id: `${id}-class`, type: [] },
    }])),
  };
}

describe("structure ownership in the specification editor", () => {
  it("allows every structure owned by the current specification and rejects foreign writes", () => {
    const dispatch = vi.fn();
    const { store } = getDataSpecificationWithModels("project", models(), undefined, dispatch, vi.fn());
    for (const modelId of ["local", "second-local"]) {
      expect(store.isResourceEditable(`${modelId}-class`)).toBe(true);
      store.applyOperation(modelId, createUpdateEntityOperation(`${modelId}-class`, {}));
    }
    expect(store.readResource("foreign-class")).not.toBeNull();
    expect(store.isResourceEditable("foreign-class")).toBe(false);
    expect(store.isResourceEditable("missing")).toBe(false);
    expect(() => store.applyOperation("foreign", createUpdateEntityOperation("foreign-class", {}))).toThrow("read only");
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("allows editing the referenced structure when its own specification is opened", () => {
    const dispatch = vi.fn();
    const { store } = getDataSpecificationWithModels("nested", models(), undefined, dispatch, vi.fn());
    expect(store.isResourceEditable("foreign-class")).toBe(true);
    store.applyOperation("foreign", createUpdateEntityOperation("foreign-class", {}));
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("keeps generation contexts read-only even for locally owned structures", () => {
    const { store } = getDataSpecificationWithModels("project", models());
    expect(store.isResourceEditable("local-class")).toBe(false);
    expect(() => store.applyOperation("local", createUpdateEntityOperation("local-class", {}))).toThrow("read only");
  });
});
