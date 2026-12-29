/** @satisfies {import("./main.config.d.ts").MainConfiguration} */
export default {
  // Server's public URL. Must not end with a slash
  host: "http://localhost:3100",
  // Local port to listen on
  port: 3100,
  // Max payload limit for stores PUSH operation
  payloadSizeLimit: "64mb",

  // Configuration that will be copied into newly create specification. Use this to set instance defaults.
  // predefinedConfiguration: {
  //   json: { jsonIdKeyAlias: "id" },
  //   documentation: {
  //     partials: {
  //       // Replaces the whole documentation partial. Copy its built-in value
  //       // from packages/documentation/src/default-configuration.ts to
  //       // preserve the standard scripts and styles when customizing it.
  //     },
  //   },
  // },

  // Instance default configuration. This will be inherited automatically by all specifications on this instance.
  // Preferably, use the predefinedConfiguration which will be copied into new specifications and survives export/import.
  // configuration: {
  //   // Same content as predefinedConfiguration
  // },
};
