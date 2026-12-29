import { Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, ModalTitle } from "@/components/modal";
import { Button, LoadingButton } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BetterModalProps } from "@/lib/better-modal";
import { LOCAL_ROOT_IRI, requestLoadPackage } from "@/package";
import type { LanguageString } from "@dataspecer/core/core/core-resource";
import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

export const CloneProjectDialog = ({ iri, label, isOpen, resolve }: { iri: string; label?: LanguageString } & BetterModalProps<boolean>) => {
  const { t, i18n } = useTranslation();
  const [names, setNames] = useState<LanguageString>(() => {
    const original = label && Object.keys(label).length ? label : { [i18n.language]: iri };
    return Object.fromEntries(Object.entries(original).map(([lng, name]) => [lng, t("clone-project.copy-name", { lng, name })]));
  });
  const [includeHistory, setIncludeHistory] = useState(true);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const clone = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setFailed(false);
    try {
      const response = await fetch(import.meta.env.VITE_BACKEND + "/resources/clone-project?iri=" + encodeURIComponent(iri), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeHistory, label: names }),
      });
      if (!response.ok) {
        throw new Error(await response.text());
      }
    } catch (error) {
      console.error(error);
      setFailed(true);
      setLoading(false);
      return;
    }
    resolve(true);
    toast.success(t("clone-project.success"));
    await requestLoadPackage(LOCAL_ROOT_IRI, true);
  };

  return (
    <Modal open={isOpen} onClose={() => loading ? null : resolve(false)}>
      <ModalContent disableClose={loading}>
        <ModalHeader>
          <ModalTitle>{t("clone-project.title")}</ModalTitle>
        </ModalHeader>
        <form className="contents" onSubmit={clone}>
          <ModalBody className="grid gap-4 max-h-[60vh]">
            {Object.entries(names).map(([lng, name]) => (
              <div key={lng} className="grid gap-2">
                <Label htmlFor={`clone-name-${lng}`}>{t("rename-resource.name")} ({lng})</Label>
                <Input id={`clone-name-${lng}`} value={name} disabled={loading} required
                  onChange={event => setNames({ ...names, [lng]: event.target.value })} />
              </div>
            ))}
             <Field orientation="horizontal">
              <Checkbox id="include-id-checkbox" checked={includeHistory} disabled={loading} onCheckedChange={val => setIncludeHistory(val === true)} />
              <Label htmlFor="include-id-checkbox">{t("clone-project.include-history")}</Label>
            </Field>
            {failed && <p role="alert" className="text-sm text-destructive">{t("clone-project.error")}</p>}
          </ModalBody>
          <ModalFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={() => resolve(false)}>{t("rename-resource.cancel")}</Button>
            <LoadingButton type="submit" loading={loading}>{t("clone-project.clone")}</LoadingButton>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
};
