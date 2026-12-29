import { PROJECT_MODEL_ID } from "@dataspecer/core/project-model";
import { z } from "zod";
import { modelRepository } from "../main.ts";
import { asyncHandler } from "../utils/async-handler.ts";
import { getModelsForPackage } from "../utils/backend-model-store.ts";
import { validateSpecification } from "../utils/validate-specification.ts";

export const validate = asyncHandler(async (request, response) => {
  const { iri } = z.object({ iri: z.string().min(1) }).parse(request.query);
  const models = await getModelsForPackage(iri, modelRepository);
  if (!models[PROJECT_MODEL_ID]?.[iri]) {
    response.status(404).json({ error: "Package does not exist." });
    return;
  }
  response.json(validateSpecification(iri, models));
});
