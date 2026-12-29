import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/modal";
import { LoadingButton } from "@/components/ui/button";
import { CardDescription } from "@/components/ui/card";
import { Dropzone } from "@/components/ui/dropzone";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BetterModalProps } from "@/lib/better-modal";
import { LOCAL_ROOT_IRI, requestLoadPackage } from "@/package";
import { AlertCircleIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";

export interface AddImportedProps {
  id: string;
  urlOnly?: boolean;
}

export const AddImported = ({ id, urlOnly, isOpen, resolve }: AddImportedProps & BetterModalProps<boolean>) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preserveIds, setPreserveIds] = useState(false);

  const formSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setLoading(true);
    setError(null);

    try {
      const urls = (event.target as any)["url"].value
        .split("\n")
        .map((url: string) => url.trim())
        .filter((url: string) => url.length > 0);

      if (urls.length === 0) {
        setLoading(false);
        return;
      }

      // Import

      const importResults = [];
      for (const url of urls) {
        importResults.push(
          await fetch(import.meta.env.VITE_BACKEND + "/resources/import?parentIri=" + encodeURIComponent(id) + "&url=" + encodeURIComponent(url), {
            method: "POST",
          })
        );
      }

      await requestLoadPackage(id, true);

      if (importResults.every((r) => r.ok)) {
        toast.success(t("add-imported.success"));
        resolve(true);
        return;
      }

      const errors = (
        await Promise.all(
          importResults
            .filter((r) => !r.ok)
            .map(async (r) => {
              const data = (await r.json().catch(() => null)) as { error?: string } | null;
              return data?.error;
            })
        )
      ).filter(Boolean);
      setError(errors.length > 0 ? errors.join("\n") : t("add-imported.error"));
      setLoading(false);
    } catch (error) {
      console.error(error);
      setError(t("add-imported.error"));
      setLoading(false);
    }
  };

  const fileSubmit = async (file: File) => {
    setLoading(true);
    setFileError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append("useNewIris", String(!preserveIds));

      const result = await fetch(import.meta.env.VITE_BACKEND + "/resources/import-zip", {
        method: "POST",
        body: formData,
      });

      if (result.ok) {
        toast.success(t("add-imported.success"));
        requestLoadPackage(LOCAL_ROOT_IRI, true);
        resolve(true);
      } else {
        const data = await result.json().catch(() => null) as { code?: unknown } | null;
        setFileError(data?.code === "BACKUP_VERSION_TOO_NEW"
          ? t("add-imported.backup-version-too-new")
          : t("add-imported.error"));
      }
    } catch (error) {
      console.error(error);
      setFileError(t("add-imported.error"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={isOpen} onClose={() => (loading ? null : resolve(false))}>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("add-imported.title")}</ModalTitle>
        </ModalHeader>
        <ModalBody className="mt-auto flex flex-col gap-2 p-4">
          {urlOnly ? (
            <form className="grid gap-4" onSubmit={formSubmit}>
              <div className="grid gap-2">
                <Label htmlFor="url">
                  {t("form.url.name")}
                  <span className="text-red-500">*</span>
                </Label>
                <Textarea id="url" placeholder={t("form.url.instruction")} required />
              </div>

              {error && (
                <Alert variant="destructive">
                  <AlertCircleIcon />
                  <AlertTitle>{t("add-imported.error-title")}</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <LoadingButton type="submit" loading={loading}>
                {t("add-imported.import")}
              </LoadingButton>
            </form>
          ) : (
          <Tabs defaultValue="account">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="URL">{t("add-imported.tab-url")}</TabsTrigger>
              <TabsTrigger value="file">{t("add-imported.tab-file")}</TabsTrigger>
            </TabsList>
            <TabsContent value="URL">
              <form className="grid gap-4 mt-4" onSubmit={formSubmit}>
                <div className="grid gap-2">
                  <Label htmlFor="url">
                    {t("form.url.name")}
                    <span className="text-red-500">*</span>
                  </Label>
                  <Textarea id="url" placeholder={t("form.url.instruction")} required />
                </div>

                {error && (
                  <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertTitle>{t("add-imported.error-title")}</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <LoadingButton type="submit" loading={loading}>
                  {t("add-imported.import")}
                </LoadingButton>
              </form>
            </TabsContent>
            <TabsContent value="file">
              <CardDescription className="">{t("add-imported.file-description")}</CardDescription>
              <Field orientation="horizontal" className="my-3 flex items-center gap-2">
                <Checkbox id="preserve-ids-checkbox" checked={preserveIds} disabled={loading} onCheckedChange={val => setPreserveIds(val === true)} />
                <Label htmlFor="preserve-ids-checkbox">{t("add-imported.preserve-ids")}</Label>
              </Field>
              <Dropzone
                accept={{
                  "application/zip": [],
                  "application/x-zip-compressed": [],
                }}
                isLoading={loading}
                disabled={loading}
                maxFiles={1}
                onDrop={(files) => { if (files[0]) void fileSubmit(files[0]); }}
              />
              {fileError && (
                <Alert variant="destructive" className="mt-4">
                  <AlertCircleIcon />
                  <AlertTitle>{t("add-imported.error-title")}</AlertTitle>
                  <AlertDescription>{fileError}</AlertDescription>
                </Alert>
              )}
            </TabsContent>
          </Tabs>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
