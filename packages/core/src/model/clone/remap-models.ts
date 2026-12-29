import type { EntityRecord } from "../../entity-model/entity.ts";
import type { Transaction } from "../../operation/operation.ts";
import type { ModelIdentifier } from "../model.ts";
import { remapIds } from "./remap-ids.ts";

/**
 * Returns independent copies of the models and optional history using a
 * shared ID mapping. References to IDs outside the mapping stay unchanged.
 * Additional transaction data such as recorded entity changes is copied too.
 */
export function remapModels<T extends Transaction[] | undefined = undefined>(
  mapping: ReadonlyMap<string, string>,
  models: Record<ModelIdentifier, EntityRecord>,
  transactions?: T,
): { models: Record<ModelIdentifier, EntityRecord>; transactions: T } {
  return {
    models: remapIds(mapping, models) as Record<ModelIdentifier, EntityRecord>,
    transactions: remapIds(mapping, transactions) as T,
  };
}
