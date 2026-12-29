import { defineConfig } from "i18next-cli";

export default defineConfig({
  locales: ["en", "cs"],
  extract: {
    keySeparator: false,
    removeUnusedKeys: false,
    input: ["src/**/*.{ts,tsx}"],
    output: "locales/{{language}}/{{namespace}}.json",
    sort: true,
    defaultNS: "default",
    defaultValue: (locale, namespace) => `${namespace}.${locale}`,
  },
});
