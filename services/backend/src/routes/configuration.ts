import {asyncHandler} from "../utils/async-handler.ts";
import express from "express";
import configuration from "../configuration.ts";

export const getConfiguration = asyncHandler(async (_request: express.Request, response: express.Response) => {
    response.json({
        defaultConfiguration: configuration.configuration,
        predefinedConfiguration: configuration.predefinedConfiguration,
    });
});
