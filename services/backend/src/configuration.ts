import configuration, { type MainConfiguration } from "../main.config.js";

const defaultConfiguration = {
    payloadSizeLimit: "64mb",
    localRootIri: "http://dataspecer.com/packages/local-root",
    localRootMetadata: {
        label: {
            cs: "Specifikace",
            en: "Specifications"
        },
    },
} satisfies MainConfiguration;

const envConfiguration: MainConfiguration = {};
if (process.env.HOST) {
    envConfiguration.host = process.env.HOST;
}
if (process.env.BASE_NAME) {
    envConfiguration.baseName = process.env.BASE_NAME;
}
if (process.env.STATIC_FILES_PATH) {
    envConfiguration.staticFilesPath = process.env.STATIC_FILES_PATH;
}
if (process.env.PORT) {
    envConfiguration.port = Number(process.env.PORT);
}

export default {
    ...defaultConfiguration,
    ...configuration,
    ...envConfiguration,
    configuration: configuration.configuration ?? {},
    predefinedConfiguration: configuration.predefinedConfiguration ?? {},
    inDocker: process.env.DOCKER === "1",
};
