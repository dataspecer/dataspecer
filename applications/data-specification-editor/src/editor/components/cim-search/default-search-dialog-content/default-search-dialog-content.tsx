import { StoreContext } from "@dataspecer/federated-observable-store-react/store";
import InfoTwoToneIcon from '@mui/icons-material/InfoTwoTone';
import SearchIcon from '@mui/icons-material/Search';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { Alert, Box, CircularProgress, IconButton, List, ListItemButton, ListItemText, TextField, Typography } from "@mui/material";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DialogParameters, useDialog } from "../../../dialog";
import { useNewFederatedObservableStoreFromSemanticEntities } from "../../../hooks/use-new-federated-observable-store-from-semantic-entities";
import { SemanticModelSearchResult } from "@dataspecer/specification/hierarchical-semantic-aggregator";
import { ConfigurationContext } from "../../App";
import { PimClassDetailDialog } from "../../detail/pim-class-detail-dialog";
import { translateFrom } from "../../helper/LanguageStringComponents";
import { SearchResultAction } from "../search-result-action";

const MAX_RESULTS = 30;

export const DefaultSearchDialogContent: React.FC<DialogParameters & { selected: (cls: string) => void }> = ({ close, selected }) => {
  const { semanticModelAggregator } = React.useContext(ConfigurationContext);
  const [findResults, updateFindResults] = useState<SemanticModelSearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [isError, setError] = useState(false);
  const [selectionFailed, setSelectionFailed] = useState(false);
  const { t, i18n } = useTranslation("search-dialog");

  const [searchText, setSearchText] = useState("");

  const DetailDialog = useDialog(PimClassDetailDialog);

  const newStore = useNewFederatedObservableStoreFromSemanticEntities(findResults);

  useEffect(() => {
    let active = true;
    setError(false);
    setSelectionFailed(false);
    updateFindResults(null);
    setLoading(!!searchText);
    if (!searchText) {
      return;
    }
    const timeout = setTimeout(() => {
      semanticModelAggregator.search(searchText).then(results => {
        if (active) {
          updateFindResults(results.slice(0, MAX_RESULTS));
        }
      }).catch(error => {
        if (active) {
          console.error("Class search failed.", error);
          setError(true);
        }
      }).finally(() => { if (active) setLoading(false); });
    }, 100);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [searchText, semanticModelAggregator]);

  const selectResult = (result: SemanticModelSearchResult) => {
    setSelectionFailed(false);
    try {
      const entity = semanticModelAggregator.selectSearchResult(result);
      selected(entity.id);
      close();
    } catch (error) {
      console.error("Class selection failed.", error);
      setSelectionFailed(true);
    }
  };

  return (
    <>
      <Box display={"flex"}>
        <TextField
          placeholder={t("placeholder")}
          fullWidth
          autoFocus
          onChange={e => setSearchText(e.target.value)}
          error={isError}
          variant={"standard"}
          autoComplete="off"
          value={searchText}
        />
        <CircularProgress style={{ marginLeft: "1rem" }} size={30} value={0} variant={loading ? "indeterminate" : "determinate"} />
      </Box>
      {isError && <Alert severity="error" sx={{ mt: 2 }}>{t("search failed")}</Alert>}
      {selectionFailed && <Alert severity="error" sx={{ mt: 2 }}>{t("selection failed")}</Alert>}
      <List dense component="nav"
        sx={{
          overflow: 'auto',
          margin: theme => theme.spacing(2, 0, 0, 0),
        }}
      >
        {findResults && findResults.map((result, index) =>
          <ListItemButton key={index} disabled={loading} onClick={() => selectResult(result)} sx={{ alignItems: "flex-start" }}>
            <ListItemText
              primary={<Box component="span" sx={{ display: "flex", alignItems: "center" }}>
                <Box component="strong" sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {translateFrom(result.name, i18n.languages)}
                </Box>
                <SearchResultAction action={result.action} />
              </Box>}
              secondary={
                <Typography component="span" variant="body2" color="textSecondary" sx={{ display: "block" }}>
                  {translateFrom(result.description, i18n.languages)}
                </Typography>
              }
            />
            <IconButton onClick={e => {
              e.stopPropagation();
              DetailDialog.open({ iri: result.id as string })
            }} aria-label={t("show class details")}>
              <InfoTwoToneIcon />
            </IconButton>
          </ListItemButton>
        )}

        {!loading && !isError && (!findResults || findResults.length === 0) &&
          <Box sx={{
            height: 300,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: (theme) => theme.palette.grey[500],
            flexDirection: "column",
          }}>
            {!findResults && <><SearchIcon sx={{ display: "block", height: "4rem", width: "4rem" }} />{t('info panel start typing')}</>}
            {findResults && <><SearchOffIcon sx={{ display: "block", height: "4rem", width: "4rem" }} />{t('info panel nothing found')}</>}
          </Box>}
      </List>
      <StoreContext.Provider value={newStore}>
        <DetailDialog.Component />
      </StoreContext.Provider>
    </>
  );
}
