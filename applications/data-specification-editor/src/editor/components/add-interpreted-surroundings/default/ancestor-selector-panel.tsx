import InfoTwoToneIcon from '@mui/icons-material/InfoTwoTone';
import { IconButton, List, ListItem, ListItemText, Tooltip, Typography } from "@mui/material";
import React from "react";
import { useTranslation } from "react-i18next";
import { useDialog } from "../../../hooks/use-dialog";
import { PimClassDetailDialog } from "../../detail/pim-class-detail-dialog";
import { LanguageStringFallback, LanguageStringText } from "../../helper/LanguageStringComponents";
import { LoadingDialog } from "../../helper/LoadingDialog";
import { SlovnikGovCzGlossary } from "../../slovnik.gov.cz/SlovnikGovCzGlossary";
import type { ClassHierarchyGroup } from "@dataspecer/specification/hierarchical-semantic-aggregator";

interface AncestorSelectorPanelParameters {
    selectedClassId: string;
    selectClass: (classId: string) => void;
    groups: ClassHierarchyGroup[] | null;
}

export const AncestorSelectorPanel: React.FC<AncestorSelectorPanelParameters> = ({selectedClassId, selectClass, groups}) => {
    const {t} = useTranslation("interpretedSurrounding");
    const ClassDetailDialog = useDialog(PimClassDetailDialog, ["iri"]);

    return <>
        <Typography variant="subtitle1" component="h2">{t('ancestors title')}</Typography>
        {(groups === null) ? <LoadingDialog /> :
            <List component="nav" aria-label="main mailbox folders" dense>
                {groups.map(({ entity: ancestor }) =>
                    <Tooltip open={(ancestor.description && Object.values(ancestor.description).some(s => s.length > 0)) ? undefined : false} title={<LanguageStringText from={ancestor.description} />} placement="left" key={ancestor.id}>
                        <ListItem button selected={ancestor.id === selectedClassId} onClick={() => selectClass(ancestor.id)}>
                            <ListItemText
                                primary={<LanguageStringFallback from={ancestor.name} fallback={<i>unnamed</i>} />}
                                secondary={<SlovnikGovCzGlossary cimResourceIri={ancestor.iri as string}/>}
                            />
                           <IconButton size="small" onClick={(event) => {ClassDetailDialog.open({iri: ancestor.id}); event.stopPropagation();}}><InfoTwoToneIcon fontSize="inherit" /></IconButton>
                        </ListItem>
                    </Tooltip>
                )}
            </List>
        }

        <ClassDetailDialog.Component />
    </>;
};
