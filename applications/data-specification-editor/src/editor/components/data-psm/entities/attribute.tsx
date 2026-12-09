import { DataPsmEntityContent } from "../common/entity-content";
import React, {memo, useMemo} from "react";
import {Span, sxStyles} from "../styles";
import {useResource} from "@dataspecer/federated-observable-store-react/use-resource";
import {DataPsmAttribute} from "@dataspecer/core/data-psm/model";
import {DataPsmGetLabelAndDescription} from "../common/DataPsmGetLabelAndDescription";
import {Datatype} from "../common/Datatype";
import {getCardinalityFromResource} from "../common/cardinality";
import {DataPsmBaseRow, RowSlots} from "../base-row";
import RemoveIcon from "@mui/icons-material/Remove";
import { SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { ProfileInformation } from "../profiling/profile-information";

export const DataPsmAttributeItem: React.FC<{iri: string} & RowSlots> = memo((props) => {
  const {resource: dataPsmAttribute} = useResource<DataPsmAttribute>(props.iri);
  const {resource: pimAttribute} = useResource<SemanticModelRelationship>(dataPsmAttribute?.dataPsmInterpretation ?? null);

  const thisStartRow = <DataPsmEntityContent iri={props.iri}>
    <DataPsmGetLabelAndDescription dataPsmResourceIri={props.iri}>
      {(label, description) =>
        <Span title={description} sx={sxStyles.attribute}>{label}</Span>
      }
    </DataPsmGetLabelAndDescription>

    {!!(dataPsmAttribute?.dataPsmTechnicalLabel && dataPsmAttribute.dataPsmTechnicalLabel.length) &&
      <> (<Span sx={sxStyles.technicalLabel}>{dataPsmAttribute.dataPsmTechnicalLabel}</Span>)</>
    }

    {dataPsmAttribute?.dataPsmDatatype && dataPsmAttribute.dataPsmDatatype.length && <>
      {' : '}
      <Datatype iri={dataPsmAttribute.dataPsmDatatype} sx={sxStyles.type} />
    </>}

    {pimAttribute && (" " + getCardinalityFromResource(dataPsmAttribute, pimAttribute))}

    <ProfileInformation id={props.iri} />
  </DataPsmEntityContent>;

  const startRow = props.startRow ? [...props.startRow, thisStartRow] : [thisStartRow];

  const iris = useMemo(() => [...props.iris ?? [], props.iri as string], [props.iris, props.iri]);

  return <>
    <DataPsmBaseRow
      {...props}
      icon={<DataPsmEntityContent iri={props.iri}><RemoveIcon style={{verticalAlign: "middle"}} /></DataPsmEntityContent>}
      startRow={startRow}
      iris={iris}
    />
  </>;
});
