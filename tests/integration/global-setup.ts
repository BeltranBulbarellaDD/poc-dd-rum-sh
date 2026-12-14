import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    shopify: {
      store: string;
      apiKey: string;
      apiSecret: string;
      accessToken: string;
    };
  }
}

const DEV_STORE = "devstore-vlkpbg9v.myshopify.com";

/**
 * The credentials of an app installed on the dev store, in the same Shopify organization. CI sets
 * them as environment variables (from Vault); locally, the Shopify CLI reads them for the linked app.
 */
function readCredentials() {
  const { SHOPIFY_API_KEY, SHOPIFY_API_SECRET } = process.env;
  if (SHOPIFY_API_KEY && SHOPIFY_API_SECRET) {
    return { apiKey: SHOPIFY_API_KEY, apiSecret: SHOPIFY_API_SECRET };
  }
  const config = existsSync("shopify.app.local.toml")
    ? ["--config", "shopify.app.local.toml"]
    : [];
  let output: string;
  try {
    output = execFileSync("shopify", ["app", "env", "show", ...config], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    throw new Error(
      "Integration tests need the app credentials: set SHOPIFY_API_KEY and SHOPIFY_API_SECRET, " +
        "or log in to the Shopify CLI (`shopify app env show` must work).",
      { cause: error },
    );
  }
  const read = (name: string) =>
    new RegExp(`^\\s*${name}=(.+)$`, "m").exec(output)?.[1].trim();
  const apiKey = read("SHOPIFY_API_KEY");
  const apiSecret = read("SHOPIFY_API_SECRET");
  if (!apiKey || !apiSecret) {
    throw new Error("`shopify app env show` did not print the app credentials");
  }
  return { apiKey, apiSecret };
}

/**
 * Exchanges the app credentials for a 24 hour Admin API token, with the client credentials grant.
 * Requested on every run, so the token never expires mid-suite.
 * https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant
 */
async function requestAccessToken(
  store: string,
  apiKey: string,
  apiSecret: string,
) {
  const response = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: apiKey,
      client_secret: apiSecret,
    }),
  });
  // Shopify answers OAuth errors (ex: unknown client ID) with an HTML page, not JSON
  const text = await response.text();
  let token: string | undefined;
  try {
    token = (JSON.parse(text) as { access_token?: string }).access_token;
  } catch {
    // Not JSON: reported below
  }
  if (!response.ok || !token) {
    const reason =
      /<title>([^<]*)<\/title>/.exec(text)?.[1].trim() ?? text.slice(0, 200);
    throw new Error(
      `Client credentials grant failed for ${store} (${response.status}): ${reason}`,
    );
  }
  return token;
}

// Fails the run when the store cannot be reached, instead of skipping the suite
export default async function setup(project: TestProject) {
  const store = process.env.SHOPIFY_STORE ?? DEV_STORE;
  const { apiKey, apiSecret } = readCredentials();
  const accessToken = await requestAccessToken(store, apiKey, apiSecret);
  project.provide("shopify", { store, apiKey, apiSecret, accessToken });
}
