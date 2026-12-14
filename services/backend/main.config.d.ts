import type { AllConfiguration } from "@dataspecer/specification";

export interface MainConfiguration {
    /**
     * Public URL of the backend.
     * @deprecated Use baseName to serve the backend at baseName + "/api".
     */
    host?: string;

    /** Public URL of the whole application, without a trailing slash. */
    baseName?: string;

    /** Directory of static files served when baseName is set. */
    staticFilesPath?: string;

    /** Local port to listen on. Can also be set with PORT. */
    port?: number;

    /** Maximum payload size for store updates. Defaults to "64mb". */
    payloadSizeLimit?: string;

    /** Root used for local models. */
    localRootIri?: string;
    localRootMetadata?: object;

    /** Generator defaults inherited by specifications on this instance. */
    configuration?: AllConfiguration;

    /** Generator settings copied into new specifications during creation. */
    predefinedConfiguration?: AllConfiguration;
}

declare const configuration: MainConfiguration;
export default configuration;
