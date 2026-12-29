import { ModalBody, ModalContent, ModalDescription, ModalFooter, ModalHeader, ModalTitle } from "@/components/modal";
import { LoadingButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FormEventHandler, ReactNode } from "react";
import { useTranslation } from "react-i18next";

type ProjectWizardFormProps = {
  title: string;
  description?: string;
  expanded?: boolean;
  loading: boolean;
  submitDisabled?: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  children: ReactNode;
};

export function ProjectWizardForm({ title, description, expanded, loading, submitDisabled, onSubmit, children }: ProjectWizardFormProps) {
  const { t } = useTranslation();

  return (
    <ModalContent className={cn(
      "flex max-h-dvh flex-col md:max-h-[90dvh] md:px-0 [--wizard-form-width:calc(var(--container-lg)-3rem-2px)]",
      expanded && "md:max-w-[min(64rem,calc(100%-2rem))]",
    )}>
      <ModalHeader className="md:px-6">
        <ModalTitle>{title}</ModalTitle>
        {description && <ModalDescription>{description}</ModalDescription>}
      </ModalHeader>
      <form className="flex min-h-0 flex-col" onSubmit={onSubmit}>
        <ModalBody className="grid gap-4 overflow-y-auto overscroll-contain p-4 md:px-6">
          {children}
        </ModalBody>
        <ModalFooter className="shrink-0 md:justify-start md:px-6">
          <LoadingButton className="w-full md:max-w-(--wizard-form-width)" type="submit" loading={loading} disabled={submitDisabled}>
            {t("form.create-button.name")}
          </LoadingButton>
        </ModalFooter>
      </form>
    </ModalContent>
  );
}
