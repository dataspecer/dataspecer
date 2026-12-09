import { useContext } from "react";
import { useFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import { useResource } from "@dataspecer/federated-observable-store-react/use-resource";
import { DataPsmItemTreeContext } from "../components/data-psm/data-psm-item-tree-context";

export function useIsPsmEntityEditable(iri: string | null | undefined): boolean {
  const store = useFederatedObservableStore();
  const { resource } = useResource(iri ?? null);
  const { readonly } = useContext(DataPsmItemTreeContext);
  return !readonly && !!resource && store.isResourceEditable(iri);
}
