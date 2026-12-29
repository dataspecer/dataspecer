import { baseDefaultDocumentationConfiguration } from "@dataspecer/documentation";
import { expect, test } from "vitest";
import ofnGovCz, { OFN_GOV_CZ_SPECIFICATION } from "./ofn-gov-cz.ts";

test("the OFN preset replaces the default ReSpec script URL in the HTML head", () => {
  const defaultHead = baseDefaultDocumentationConfiguration.partials["html-head"];
  const ofnHead = ofnGovCz[OFN_GOV_CZ_SPECIFICATION].documentation.partials["html-head"];

  // Check that some replacement occurred

  expect(defaultHead?.length).toBeGreaterThan(0);
  expect(ofnHead?.length).toBeGreaterThan(0);
  expect(defaultHead).not.toEqual(ofnHead);
});
