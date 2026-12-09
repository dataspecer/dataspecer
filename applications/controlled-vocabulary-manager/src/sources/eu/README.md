# EU Vocabularies source (Reference Data Catalogue)

Finds vocabularies of the EU Vocabularies Reference Data Catalogue (Publications Office) and prefills the vocabulary form from them.

## Endpoint: why data.europa.eu
`https://data.europa.eu/sparql` 
- European Data Portal - Virtuoso, GET. It supports CORS, so the browser can call it.
- **Not usable:** the Cellar endpoint `https://publications.europa.eu/webapi/rdf/sparql` has the raw SKOS schemes and concepts, but sends **no CORS headers**, so a browser blocks it. Using it would need a backend proxy.
- **Download files have no CORS either.** - The distribution files therefore cannot be read and metadata is derived without them.
- Same Virtuoso cost limit as NKD. A pattern that selects a title of one language directly on a single record, e.g. `FILTER(lang(?t)='en')`, is rejected as too expensive (a filter inside the query that lists all vocabularies is fine).
- **The whole catalogue is read once and paged locally.** - same as NKD


## What is a controlled vocabulary here
The catalogue is `http://data.europa.eu/88u/catalogue/publ`: 387 `dcat:Dataset` records.

Vocabularies are the records with `dct:type` (`…/authority/dataset-type/…`) **NAL, CODE_LIST, TAXONOMY or THESAURUS: 243 records** (176 NAL, 49 TAXONOMY, 10 THESAURUS, 8 CODE_LIST). Other types (IEPD 47, ENVIRONMENTAL 14, …) are left out.

A named authority list (NAL) is an EU authority table such as countries or languages.

The group of a vocabulary is its `dct:creator` if that is an IRI (named by its `skos:prefLabel`), else `dct:publisher`.

Search covers the English and Czech titles only, since only those are loaded for the listing.

## Distributions
The user does not choose a distribution: `chooseDistribution` (`detail.ts`) picks the best one.
- Rank: RDF/XML, Turtle, generic `RDF`, CSV, XML, JSON, then others (ZIP, XLS, …). Among files of one format the title decides: `SKOS_CORE`, `SKOS_AP_EU`, `SKOS_AP_ACT`, then others, then by IRI. The catalogue writes the variant with underscores in most titles and with spaces in others (`SKOS CORE`, and `SKOS AP` for the profile for acts), so underscores are read as spaces. The XML file of a vocabulary is typed RDF/XML like its SKOS files but has no variant in its title, so it ranks after them. So the chosen one is usually the `SKOS_CORE` RDF/XML file. A distribution without any address is not chosen; a record with none gets the `noDistribution` warning (a named authority list still gets its scheme IRI and pattern).
- Only RDF/XML, Turtle and RDF carry SKOS (`conformsToSkos` true). Any other format gives false and the vocabulary is referenced by the file address.
- Nothing is read from the file; only its addresses are taken.

### Addresses of the SKOS files are built, not taken from the catalogue
The catalogue addresses of the files (`https://op.europa.eu/o/opportal-service/euvoc-download-handler?cellarURI=…&fileName=…`) are often dead: 56 of 1310 handler addresses return 404 (50 of them with an empty `cellarURI`), among them the chosen file of 12 of 243 vocabularies, e.g. `planned-availability`. Those with a filled `cellarURI` name one version of the file.

So `withStableUrls` replaces the addresses of the chosen distribution with the stable address of the Publications Office, built by:

`https://publications.europa.eu/resource/distribution/<identifier>/<folder>/<fileName>`

- `<identifier>` is the `dct:identifier` of the record, `<fileName>` the `fileName` parameter of the catalogue address. The name cannot be derived from the identifier (`country` has `countries-skos.rdf`), which is why the distributions are still loaded: they give the file name and the format. The catalogue addresses themselves are not used for these files.
- `<folder>` follows the ending of the file name: `-skos.rdf` -> `rdf/skos_core`, `-skos-ap-act.rdf` -> `rdf/skos_ap_act`, `-skos-ap-eu.rdf` -> `rdf/skos_ap_eu`.
- It does not name a version, so it is not tied to one, unlike an address with `cellarURI`. It redirects to a file in Cellar (the Publications Office store), which says the two are the same resource with `owl:sameAs`. Its content equalled the dated catalogue files in all 82 cases compared.
- It is built only for an RDF distribution whose file name has one of the endings above. Any other file (XML, CSV, a SKOS file with a different name) keeps the catalogue addresses, as does a record without an identifier. The download address is replaced only when the distribution has one.
- The address is **not checked**: a browser cannot request these files (no CORS headers), and the backend has no endpoint for it. Of 408 SKOS files tested, the built address worked for 405; it fails for `com-internal-consultation-type` (`-skos.rdf`, `-skos-ap-act.rdf`) and `euroscivoc-the-european-science-vocabulary` (`-skos-ap-eu.rdf`).

To go back to the catalogue addresses, make `buildRecord` use `chooseDistribution(distributionRows)` without `withStableUrls`; everything else is unchanged.

## How metadata are derived (`metadata.ts`, `deriveMetadata`)
| Form field | From |
|---|---|
| Name | all record `dct:title` (about 24 languages; untagged ones go under the UI language). The listing reads English and Czech only; the record read for the form has all of them. Only English and a few Czech ones are real, most others are machine translations tagged like `cs-t-en-t0-mtec`; `toLanguageString` (`../sparql-utils.ts`) cuts the tag to its primary subtag, and a bare tag (`cs`) wins over a derived one. |
| Documentation | `foaf:page`, else `dcat:landingPage` (both point to the vocabulary page on op.europa.eu) |
| Distribution | the best of `dcat:distribution` -> `dct:title`, `dct:format` (EU file-type IRI, always present), `dcat:accessURL`, `dcat:downloadURL` (always present). A record has 1 to 29, many are XML schema files, not vocabularies. |
| Access / download URL | for a SKOS file named `*-skos.rdf`, `*-skos-ap-act.rdf` or `*-skos-ap-eu.rdf`: the built stable address (see above, download checkbox on when the distribution has a `downloadURL`). Otherwise distribution `accessURL` / `downloadURL`. |
| `conformsToSkos` | by format, see above |
| Scheme IRI | not in the record. **NAL only:** `http://publications.europa.eu/resource/authority/<dct:identifier>`, e.g. `country` (must match `[A-Za-z0-9._-]+`). Other types: empty + `noSchemeIri` warning. Non-SKOS distribution: the file address. |
| Regex | **NAL only:** from up to 200 values found with `?v skos:inScheme <scheme>` on data.europa.eu (`buildIriPattern`), plus 5 sample IRIs; the value `OP_DATPRO` ("Provisional data", present in about 30 lists) is left out of the pattern and the samples. If the catalogue has no values: the convention `^<scheme IRI>/.*$`, no samples, and the `patternByConvention` note (the form says no values were found). If the endpoint fails: the convention regex + `valuesNotLoaded` warning. |

### Why only NALs
- **NAL (176):** the scheme exists for 172 of 176. The IRIs of the values are always `<scheme IRI>/<code>`. But data.europa.eu holds the **values of only 22 of the 176** (the DCAT-AP-related ones, e.g. country, language, file-type, data-theme); for the other 154 the regex comes from the convention.
- **TAXONOMY / THESAURUS / CODE_LIST:** no usable convention. Scheme IRIs have per-dataset opaque namespaces (geonom2024 -> `data.europa.eu/4j8/geonom/geonom2024`, prodcom2024 -> `…/qw1/prodcom2024/prodcom2024`, nace2.1 -> `…/ux2/nace2.1/nace2.1`, cpa22 -> `…/ehl/cpa22/cpa22`, lucas2022 -> `…/oxm/lucas2022/lucas`, eurovoc -> `eurovoc.europa.eu/100141`, nuts -> `data.europa.eu/nuts`). 

## Known gaps and ideas
- Taxonomies, thesauri and code lists need manual scheme IRI and regex. A backend proxy to Cellar (or CORS on the Publications Office side) would allow looking the scheme up; a mapping table could cover the common ones.
- Czech titles are mostly machine translations.
- Distributions of other formats (CSV, XML) are listed but give no scheme IRI; the XML ones are often technical schema files.
