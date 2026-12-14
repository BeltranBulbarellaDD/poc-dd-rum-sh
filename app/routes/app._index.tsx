import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { data } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  parseAttachedContext,
  parseRumConfig,
  parseTrackedEvents,
} from "../rum-config";
import {
  readRumConfig,
  readWebPixel,
  saveRumConfig,
  saveWebPixel,
} from "../rum-config.server";
import RumSetup from "../components/rum-setup";

// Nothing is caught here: the Shopify library throws Responses to retry or re-authenticate (ex: the
// stored token was revoked after a reinstall), and the ErrorBoundary of app.tsx handles them.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const [{ config, attachedContext }, webPixel] = await Promise.all([
    readRumConfig(admin),
    readWebPixel(admin),
  ]);
  return {
    configuration: config === null ? "" : JSON.stringify(config, null, 2),
    checkoutConnected: webPixel !== null,
    // The pixel settings can lag behind the saved configuration (ex: a rejected update):
    // surfaced so App Home can offer a retry instead of treating checkout as up to date.
    checkoutStale:
      webPixel !== null &&
      (webPixel.rumConfig !== JSON.stringify(config) ||
        webPixel.attachedContext !== (attachedContext.join(",") || "none")),
    trackedEvents: webPixel?.trackedEvents ?? parseTrackedEvents(undefined),
    attachedContext,
  };
};

// Saves the configuration, and the web pixel when it exists or `intent` is "connect-checkout"
export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  const parsed = parseRumConfig(String(form.get("configuration") ?? ""));
  if (!parsed.config) {
    return data(
      { saved: false, configuration: "", errors: parsed.errors },
      { status: 400 },
    );
  }
  const attachedContext = parseAttachedContext(form.get("attachedContext"));
  const [{ installationId }, webPixel] = await Promise.all([
    readRumConfig(admin),
    readWebPixel(admin),
  ]);
  const configErrors = await saveRumConfig(
    admin,
    installationId,
    parsed.config,
    attachedContext,
  );
  if (configErrors.length) {
    return data(
      { saved: false, configuration: "", errors: configErrors },
      { status: 422 },
    );
  }
  const errors: string[] = [];
  if (webPixel || form.get("intent") === "connect-checkout") {
    const pixelErrors = await saveWebPixel(
      admin,
      webPixel?.id ?? null,
      parsed.config,
      parseTrackedEvents(form.get("trackedEvents")),
      attachedContext,
    );
    if (pixelErrors.length) {
      errors.push(
        `Configuration saved, but checkout tracking could not be updated: ${pixelErrors.join(" ")}`,
      );
    }
  }
  return {
    saved: true,
    configuration: JSON.stringify(parsed.config, null, 2),
    errors,
  };
};

export default RumSetup;

export async function clientLoader({ serverLoader }: ClientLoaderFunctionArgs) {
  return serverLoader<typeof loader>();
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <s-page heading="RUM Setup">
      <s-spinner />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
