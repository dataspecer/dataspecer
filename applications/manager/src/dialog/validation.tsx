import { Modal, ModalBody, ModalContent, ModalDescription, ModalFooter, ModalHeader, ModalTitle } from "@/components/modal";
import { Translate } from "@/components/translate";
import { Button, LoadingButton } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getCMELink, ModelIcon } from "@/known-models";
import type { BetterModalProps } from "@/lib/better-modal";
import { ensurePackageWorksForDSE, requestLoadPackage, ResourcesContext } from "@/package";
import { V1, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import type { EntityRecord } from "@dataspecer/core/entity-model";
import { isStructureModelValidationResult } from "@dataspecer/structure-model/validation";
import type { ValidationResult } from "@dataspecer/validation";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Code, Info, Loader, Shapes, TriangleAlert } from "lucide-react";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

async function validate(iri: string, signal: AbortSignal) {
  const response = await fetch(import.meta.env.VITE_BACKEND + "/validate?iri=" + encodeURIComponent(iri), { signal });
  if (!response.ok) throw new Error((await response.json()).error ?? response.statusText);
  const results: EntityRecord<ValidationResult> = await response.json();
  await requestLoadPackage(iri);
  return Map.groupBy(Object.values(results), result => result.modelIdentifier);
}

function ModelHeading({ iri, modelId }: { iri: string; modelId?: string }) {
  const { t } = useTranslation();
  const resources = useContext(ResourcesContext);
  if (!modelId) return t("validation.specification");
  const model = resources[modelId];
  if (!model) return modelId;
  const structure = model.types.includes(V1.PSM);
  const label = t(structure ? "data specification button" : "conceptual editor button");
  const href = structure
    ? import.meta.env.VITE_DATA_SPECIFICATION_EDITOR + "/editor?data-specification=" + encodeURIComponent(iri)
      + "&data-psm-schema=" + encodeURIComponent(modelId)
    : model.types.includes(VISUAL_MODEL) ? getCMELink(iri, modelId)
      : import.meta.env.VITE_CME + "/diagram?package-id=" + encodeURIComponent(iri);

  async function openStructureEditor(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const url = event.currentTarget.href;
    /**
     * Open during the click so the browser permits the window while the
     * structure editor's configuration is being prepared.
     */
    const target = window.open("", "_blank");
    if (!target) {
      toast.error(t("editor popup blocked"));
      return;
    }
    target.opener = null;
    try {
      await ensurePackageWorksForDSE(iri);
      if (!target.closed) target.location.href = url;
    } catch (error) {
      target.close();
      toast.error(String(error));
    }
  }

  return (
    <>
      <ModelIcon className="size-5 shrink-0" type={model.types} source={model.userMetadata?.source} />
      <Translate text={model.userMetadata?.label} fallback={modelId} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button asChild variant="ghost" size="icon" className="shrink-0">
            <a href={href} target="_blank" rel="noopener" aria-label={label} onClick={structure ? openStructureEditor : undefined}>
              {structure ? <Code className="h-4 w-4" /> : <Shapes className="h-4 w-4" />}
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </>
  );
}

const severityIcons = {
  error: <CircleAlert className="size-4 text-destructive" />,
  warning: <TriangleAlert className="size-4 text-amber-600" />,
  info: <Info className="size-4 text-blue-500" />,
};

export function ValidationDialog({ iri, isOpen, resolve }: { iri: string } & BetterModalProps) {
  const { t } = useTranslation();
  const resources = useContext(ResourcesContext);
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ["validation", iri],
    queryFn: ({ signal }) => validate(iri, signal),
    enabled: isOpen,
    refetchOnWindowFocus: false,
    retry: false,
    gcTime: 0,
  });

  return (
    <Modal open={isOpen} onClose={() => resolve()}>
      <ModalContent className="max-h-[90dvh] sm:max-w-5xl md:flex md:w-[calc(100%-3rem)] md:flex-col">
        <ModalHeader>
          <ModalTitle>{t("validation.title")}</ModalTitle>
          <ModalDescription className="break-all">
            <Translate text={resources[iri]?.userMetadata?.label} fallback={iri} />
          </ModalDescription>
        </ModalHeader>
        <ModalBody className="min-h-0 overflow-y-auto space-y-10 text-sm [overflow-wrap:anywhere]">
          {isFetching ? (
            <p role="status" className="flex items-center gap-2"><Loader className="size-4 animate-spin" />{t("validation.loading")}</p>
          ) : error ? (
            <div role="alert" className="text-destructive">{t("validation.failed")} {error.message}</div>
          ) : data?.size === 0 ? (
            <p role="status" className="flex items-center gap-2"><CheckCircle2 className="size-4 text-green-600" />{t("validation.valid")}</p>
          ) : data && Array.from(data, ([modelId, findings]) => (
            <section key={modelId ?? ""}>
              <h3 className="flex items-center gap-2 text-base font-semibold"><ModelHeading iri={iri} modelId={modelId} /></h3>
              <ul className="divide-y border-y">
                {findings.map(result => (
                  <li key={result.id} className="flex gap-2 py-2">
                    <span className="mt-0.5 shrink-0" title={t(`validation.${result.severity}`)}>
                      {severityIcons[result.severity]}
                      <span className="sr-only">{t(`validation.${result.severity}`)}</span>
                    </span>
                    <div>
                      <strong className="block">
                        {isStructureModelValidationResult(result) && (
                          <span className="font-mono font-normal text-muted-foreground">/{result.entityPath.map(label => label + "/")}</span>
                        )}
                        <Translate text={result.entityLabel} />
                      </strong>
                      <Translate text={result.markdownMessage} fallback={result.validationResultType} />
                      {result.entityIdentifier && <code className="block text-xs text-muted-foreground">{result.entityIdentifier}</code>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </ModalBody>
        <ModalFooter>
          <Button variant="outline" onClick={() => resolve()}>{t("close")}</Button>
          <LoadingButton loading={isFetching} onClick={() => refetch()}>{t("validation.again")}</LoadingButton>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
