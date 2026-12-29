import { describe, expect, it, vi } from "vitest";
import { coreResourceToEntity } from "@dataspecer/core/core";
import { DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmClassReference, DataPsmContainer, DataPsmInclude, DataPsmOr } from "@dataspecer/core/data-psm/model";
import { FederatedObservableStore } from "@dataspecer/federated-observable-store/federated-observable-store";
import { AddSpecialization } from "./add-specialization";
import { MakeAbstract } from "./make-abstract";
import { MoveProperty } from "./move-property";
import { ReplaceStructuralClassWithReference } from "./replace-structural-class-with-reference";
import { SetOrder } from "./set-order";
import { canMoveProperty } from "../utils/property-movement";

function fixture() {
  const dispatch = vi.fn();
  const store = new FederatedObservableStore(dispatch, vi.fn(), modelId => modelId !== "foreign");
  const parent = new DataPsmClass("parent");
  parent.dataPsmParts = ["attribute", "association", "container"];
  const association = new DataPsmAssociationEnd("association");
  association.dataPsmPart = "reference";
  const reference = new DataPsmClassReference("reference");
  reference.dataPsmClass = "foreign-class";
  const localSpecialization = new DataPsmClass("local-specialization");
  localSpecialization.dataPsmParts = ["include"];
  const include = new DataPsmInclude("include");
  include.dataPsmIncludes = "foreign-class";
  const foreignClass = new DataPsmClass("foreign-class");
  foreignClass.dataPsmParts = ["foreign-attribute"];
  const or = new DataPsmOr("or");
  or.dataPsmChoices = ["foreign-class", "local-specialization"];
  store.addModel("local", Object.fromEntries([
    parent, association, reference, localSpecialization, include, or,
    new DataPsmAttribute("attribute"), new DataPsmContainer("container"),
  ].map(resource => [resource.iri!, coreResourceToEntity(resource)])));
  store.addModel("foreign", Object.fromEntries([
    foreignClass, new DataPsmAttribute("foreign-attribute"), new DataPsmOr("foreign-or"),
  ].map(resource => [resource.iri!, coreResourceToEntity(resource)])));
  store.addModel("second-local", { "second-class": coreResourceToEntity(new DataPsmClass("second-class")) });
  return { store, dispatch };
}

describe("structural edits across references", () => {
  it.each([
    ["parent", "attribute", "foreign-class"],
    ["foreign-class", "foreign-attribute", "parent"],
    ["parent", "attribute", "reference"],
    ["parent", "attribute", "second-class"],
    ["parent", "attribute", undefined],
  ])("rejects moving %s / %s into %s before enqueueing a write", (source, property, target) => {
    const { store, dispatch } = fixture();
    expect(canMoveProperty(store, source!, property!, target)).toBe(false);
    const operation = new MoveProperty(source!, property!, target!, 0);
    operation.setStore(store);
    expect(() => operation.execute()).toThrow();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("allows moving a local association whose target is foreign", () => {
    const { store, dispatch } = fixture();
    expect(canMoveProperty(store, "parent", "association", "container")).toBe(true);
    const operation = new MoveProperty("parent", "association", "container", 0);
    operation.setStore(store);
    operation.execute();
    expect(dispatch).toHaveBeenCalledWith([expect.objectContaining({ modelId: "local" })]);
  });

  it("keeps a local specialization and its include editable while its foreign base is read-only", () => {
    const { store, dispatch } = fixture();
    expect(store.isResourceEditable("local-specialization")).toBe(true);
    expect(store.isResourceEditable("include")).toBe(true);
    expect(store.isResourceEditable("foreign-class")).toBe(false);
    const operation = new MakeAbstract("or", "foreign-class");
    operation.setStore(store);
    operation.execute();
    expect(dispatch).toHaveBeenCalledWith([expect.objectContaining({ modelId: "local" })]);
  });

  it.each([
    new AddSpecialization("foreign-class", undefined, "semantic-class"),
    new AddSpecialization("local-specialization", "foreign-or", "semantic-class"),
    new ReplaceStructuralClassWithReference("foreign-class", "or", "target-schema"),
    new SetOrder("foreign-class", "foreign-attribute", 0),
    new SetOrder("parent", "foreign-attribute", 0),
  ])("preflights specialization, replacement and reordering before any writes", operation => {
    const { store, dispatch } = fixture();
    operation.setStore(store);
    expect(() => operation.execute()).toThrow();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
