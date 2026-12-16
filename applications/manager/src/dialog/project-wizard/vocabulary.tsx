import { Modal } from "@/components/modal";
import { InstanceConfigurationContext } from "@/configuration";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getCMELink } from "@/known-models";
import { BetterModalProps } from "@/lib/better-modal";
import { packageService } from "@/package";
import { LOCAL_SEMANTIC_MODEL, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import { generateEntityId, type Entity } from "@dataspecer/core/entity-model";
import { createSetEntityOperation, createUpdateEntityOperation, generateOperationId, type OperationInModel } from "@dataspecer/core/operation";
import { createCreateModelOperation, createCreateProjectOperation } from "@dataspecer/core/project-model";
import { createSetLabelOperation } from "@dataspecer/visual-model";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { TagField, parseTags } from "@/components/tag-field";
import { ProjectWizardForm } from "./project-wizard-form";
import { useNameAndIri } from "./use-project-name-and-base-iri";

/**
 * Model id the backend uses to address operations that change the project
 * structure itself (creating/removing models), as opposed to a specific
 * model's own content.
 */
const PROJECT_MODEL_ID = "_project_model";

/**
 * Creates a new project for a vocabulary with a semantic model and a view.
 * The location of a project is fixed, hence the parent package is not used.
 */
export const Vocabulary = ({ isOpen, resolve, defaultTag }: { iri: string; defaultTag?: string } & BetterModalProps<boolean>) => {
  const {t, i18n} = useTranslation();
  const instanceConfiguration = useContext(InstanceConfigurationContext);
  const [loading, setLoading] = useState(false);
  const { name, setName, baseIri, setBaseIri } = useNameAndIri(t("project-wizard:projects.vocabulary.title"), "https://example.com/vocabulary/{slug}#");
  const [tags, setTags] = useState(defaultTag ?? "");

  const formSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (loading || instanceConfiguration === null) return;
    setLoading(true);

    try {
      const description = (event.target as any)["description"].value;
      const selectedTags = parseTags(tags);

      const projectId = generateEntityId();

      const createProject = createCreateProjectOperation(projectId);
      createProject.label = {[i18n.language]: name};
      createProject.description = {[i18n.language]: description};

      const createSemanticModel = createCreateModelOperation(projectId, LOCAL_SEMANTIC_MODEL);
      createSemanticModel.label = {en: name};
      createSemanticModel.description = {en: "Semantic model for the vocabulary"};

      const createVisualModel = createCreateModelOperation(projectId, VISUAL_MODEL);
      createVisualModel.label = {en: "Main view"};
      createVisualModel.description = {en: "View model for the vocabulary"};

      // The models and their initial content are created by a single transaction.
      const operations: OperationInModel[] = [
        { modelId: PROJECT_MODEL_ID, operation: createProject },
        { modelId: projectId, operation: createUpdateEntityOperation(projectId, { configuration: instanceConfiguration.predefinedConfiguration }) },
        { modelId: PROJECT_MODEL_ID, operation: createUpdateEntityOperation(projectId, { tags: selectedTags }) },
        { modelId: PROJECT_MODEL_ID, operation: createSemanticModel },
        { modelId: PROJECT_MODEL_ID, operation: createVisualModel },
        {
          modelId: createSemanticModel.modelId,
          operation: createSetEntityOperation({
            id: createSemanticModel.modelId,
            type: [LOCAL_SEMANTIC_MODEL],
            label: { en: name },
            baseIri,
          } as Entity),
        },
        {
          modelId: createVisualModel.modelId,
          operation: createSetLabelOperation({en: "Main view"}),
        },
      ];

      await packageService.applyTransactions(projectId, [{ id: generateOperationId(), operations }]);

      // Redirect to url
      window.location.href = getCMELink(projectId, createVisualModel.modelId);

      // Never resolve as we need to redirect!
      // resolve(true);
    } catch (error) {
      console.error(error);
      toast.error(String(error));
      setLoading(false);
    }
  }

  return (
    <Modal open={isOpen} onOpenChange={(value: boolean) => value ? null : resolve(false)}>
      <ProjectWizardForm
        title={t("project-wizard:projects.vocabulary.create-title")}
        loading={loading || instanceConfiguration === null}
        onSubmit={formSubmit}
      >
        <div className="grid gap-2">
          <Label htmlFor="name">{t("form.name.name")}<span className="text-red-500">*</span></Label>
          <Input id="name" placeholder={t("form.name.instruction")} value={name} onChange={(event) => setName(event.target.value)} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="description">{t("form.description.name")}</Label>
          <Textarea id="description" placeholder={t("form.description.instruction")} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="base-url">{t("form.base-iri.name")}</Label>
          <Input id="base-url" placeholder={t("form.base-iri.instruction")} value={baseIri} onChange={(event) => setBaseIri(event.target.value)} />
        </div>
        <TagField value={tags} onChange={setTags} />
        {/* <div className="grid gap-2">
          <Label htmlFor="documentation-url">{t("form.documentation-base-url.name")}</Label>
          <Input id="documentation-url" placeholder={t("form.documentation-base-url.instruction")} defaultValue="https://example.com/" />
        </div> */}
        {/* <div className="grid gap-2">
          <Label htmlFor="authors">{t("form.authors.name")}</Label>
          <Textarea id="authors" placeholder={t("form.authors.instruction")} />
        </div> */}
      </ProjectWizardForm>
    </Modal>
  );
};
