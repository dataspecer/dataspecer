# Controlled Vocabulary Manager

The Controlled Vocabulary Manager (CVM) is a graphical interface component responsible for identifying, storing, and managing controlled vocabulary metadata within a specification project.

It allows searching for commonly used controlled vocabularies by accessing the Czech National Data Catalog and EU Vocabularies through their SPARQL endpoints.

Like the other front-end components, the CVM communicates with the Storage Backend to persist controlled vocabulary metadata. The stored metadata is referenced by the [Conceptual Model Editor](../conceptual-model-editor) when linking class and relationship profiles to controlled vocabularies, and it is consumed by the Validation Schema Generator and the Documentation Generator when producing output artifacts.

## Opening the application

The application always works on one package of a specification project, given by the last segment of the URL path:

```
/controlled-vocabulary-manager/<package-iri>
```

Optional query parameters:

- `language` - interface language (`en` or `cs`).
- `theme` - `light`, `dark` or `system`.
- `returnTo` - address to go back to after saving or cancelling the form. Only addresses on the origin of `VITE_MANAGER` are accepted.

## Architecture

### Data

Each controlled vocabulary is stored as a separate model in the package, with the vocabulary as its only entity. The entity and its persistence are defined in [controlled-vocabulary-model](../../packages/controlled-vocabulary-model) package. The application reads and changes the vocabularies through the frontend model store from `@dataspecer/model-store` (`src/hooks/use-vocabularies.ts`), which saves the changes to the backend.

### Adding vocabularies from external sources

The "Add from source" wizard finds a vocabulary in the Czech National Data Catalog or in the EU Vocabularies catalogue, reads what it can about it and prefills the vocabulary form. The sources are plain TypeScript with no dependency on React. How they work, the contract a source implements and how to add a new one is described in [src/sources/README.md](src/sources/README.md).

### Source code layout

- `src/sources/` - reading metadata from external catalogues (see above).
- `src/hooks/` - state and data access.
- `src/contexts/` - configuration (URLs, `returnTo`) and the vocabularies shared by the screens.
- `src/components/` - screens and their parts, grouped by screen. `ui` holds [shadcn/ui](https://ui.shadcn.com) primitives.
- `src/lib/` - small shared helpers.
- `locales/` - translations.

### Routing

Screens are selected by the URL hash (`#/`, `#/source-selection`, `#/search`, `#/form-prefilled`, `#/form-empty`, `#/view/:id`, `#/edit/:id`). The routes are listed in `src/hooks/use-hash-route.ts`; a new screen needs an entry there, in the `Screen` type in `src/App.tsx` and a case in `App`.

### Translations

The interface is in English and Czech, with strings in `locales/en/default.json` and `locales/cs/default.json`. Every new text needs both. `npm run i18n` extracts the translation keys from the code. The explanations of how a source derives metadata are translated in the source registry.

## Development

This application is part of the Dataspecer monorepo, managed by [npm workspaces](https://docs.npmjs.com/cli/v10/using-npm/workspaces). It uses React, Vite, Tailwind CSS, react-hook-form with zod, and i18next. From the repository root:

- Run `npm install` to install dependencies and link local packages.
- Run `npm run build` to build the packages this application depends on (only needed once, or after changing a dependency).

### Configuration

CVM is installed and deployed as a part of Dataspecer, but it needs configuration. Provide it in the `.env` file:

```
VITE_MANAGER=http://localhost:5174
VITE_BACKEND=http://localhost:3100
```

- `VITE_MANAGER` - URL of the [Package Manager](../manager) application, used to link back to it. If empty, the origin of the current page is used.
- `VITE_BACKEND` - URL of the Storage Backend REST API.

### Running

From this directory (`applications/controlled-vocabulary-manager`), or from the root using `npm run dev --workspace=controlled-vocabulary-manager`:

- `npm run dev` - start the local development server with hot reload.
- `npm run build` - type-check and build the application for production.
- `npm run lint` - run ESLint.
- `npm test` - run the tests once (`npm run test:watch` to keep them running).
