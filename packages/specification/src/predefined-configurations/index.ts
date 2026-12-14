import { type ConfigurationRegistry } from "@dataspecer/core/configuration";
import type { AllConfiguration } from "../all-configuration.ts";
import dataStructureSpecificationOnly from "./data-structure-specification-only.ts";
import ofnGovCzSpecification from "./ofn-gov-cz.ts";

export { DATA_STRUCTURE_SPECIFICATION_ONLY } from "./data-structure-specification-only.ts";
export { OFN_GOV_CZ_SPECIFICATION } from "./ofn-gov-cz.ts";

export const predefinedConfigurations = {
  ...dataStructureSpecificationOnly,
  ...ofnGovCzSpecification,
} as const satisfies ConfigurationRegistry<AllConfiguration>;
