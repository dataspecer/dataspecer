import { useContext, type ReactNode } from "react";
import { useIsPsmEntityEditable } from "../../../hooks/use-is-psm-entity-editable";
import { DataPsmItemTreeContext } from "../data-psm-item-tree-context";

export function DataPsmEntityContent({ iri, children }: { iri: string; children: ReactNode }) {
  const editable = useIsPsmEntityEditable(iri);
  const { ignoreReadOnlyStyles } = useContext(DataPsmItemTreeContext);

  return <span style={{ opacity: editable || ignoreReadOnlyStyles ? 1 : 0.65 }}>{children}</span>;
}
