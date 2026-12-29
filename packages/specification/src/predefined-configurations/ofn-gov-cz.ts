import type { AllConfiguration } from "../all-configuration.ts";
import { baseDefaultDocumentationConfiguration } from "@dataspecer/documentation"

/**
 * This is a pre-defined configuration for SDS that are created for ofn.gov.cz.
 */
export const OFN_GOV_CZ_SPECIFICATION = "https://schemas.dataspecer.com/configuration/presets/ofn-gov-cz/v1";

const configuration = {
  documentation: {
    partials: {
      // Covered by tests
      "html-head": baseDefaultDocumentationConfiguration.partials["html-head"]!.replace("https://www.w3.org/Tools/respec/respec-w3c", "https://ofn.gov.cz/static/js/respec-odcz.js"),
    }
  },
  "data-specification": {
    generatorsEnabledByDefault: false,
    useGenerators: {
      json: true,
    },
    renameArtifacts: {
      "http://example.com/generator/json-schema": "schéma.json",
      "http://dataspecer.com/generator/json-ld": "kontext.json",
    },
  },
} as const satisfies AllConfiguration;

export default { [OFN_GOV_CZ_SPECIFICATION]: configuration } as const;
