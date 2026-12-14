import { GraphqlQueryError } from "@shopify/shopify-api";
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  parseAttachedContext,
  parseTrackedEvents,
  type RumConfig,
} from "./rum-config";

export const RUM_CONFIG_QUERY = `#graphql
  query RumConfiguration {
    currentAppInstallation {
      id
      rumConfig: metafield(namespace: "datadog", key: "rum_config") {
        jsonValue
      }
      attachedContext: metafield(namespace: "datadog", key: "attached_context") {
        value
      }
    }
  }
`;

export const RUM_CONFIG_MUTATION = `#graphql
  mutation SaveRumConfiguration($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

export async function readRumConfig(admin: AdminApiContext) {
  // GraphQL and HTTP errors throw. HTTP errors throw a Response that the Shopify library uses to
  // retry or re-authenticate (ex: token revoked after a reinstall), so they are never caught here.
  const result = await (await admin.graphql(RUM_CONFIG_QUERY)).json();
  const installation = result.data.currentAppInstallation;
  return {
    installationId: installation.id as string,
    config: (installation.rumConfig?.jsonValue ?? null) as unknown,
    attachedContext: parseAttachedContext(installation.attachedContext?.value),
  };
}

function userErrorMessages(payload: { userErrors: { message: string }[] }) {
  return payload.userErrors.map((error) => error.message);
}

/** Returns the Shopify user errors, empty when saved. */
export async function saveRumConfig(
  admin: AdminApiContext,
  installationId: string,
  config: RumConfig,
  attachedContext: string[],
) {
  const response = await admin.graphql(RUM_CONFIG_MUTATION, {
    variables: {
      metafields: [
        {
          ownerId: installationId,
          namespace: "datadog",
          key: "rum_config",
          type: "json",
          value: JSON.stringify(config),
        },
        {
          // Read by the storefront embed
          ownerId: installationId,
          namespace: "datadog",
          key: "attached_context",
          type: "single_line_text_field",
          value: attachedContext.join(",") || "none",
        },
      ],
    },
  });
  const result = await response.json();
  return userErrorMessages(result.data.metafieldsSet);
}

export const WEB_PIXEL_QUERY = `#graphql
  query RumWebPixel {
    webPixel {
      id
      settings
    }
  }
`;

export const WEB_PIXEL_CREATE_MUTATION = `#graphql
  mutation CreateRumWebPixel($webPixel: WebPixelInput!) {
    webPixelCreate(webPixel: $webPixel) {
      webPixel { id }
      userErrors { field message }
    }
  }
`;

export const WEB_PIXEL_UPDATE_MUTATION = `#graphql
  mutation UpdateRumWebPixel($id: ID!, $webPixel: WebPixelInput!) {
    webPixelUpdate(id: $id, webPixel: $webPixel) {
      webPixel { id }
      userErrors { field message }
    }
  }
`;

export async function readWebPixel(admin: AdminApiContext) {
  let result;
  try {
    result = await (await admin.graphql(WEB_PIXEL_QUERY)).json();
  } catch (error) {
    // Shopify answers "No web pixel was found for this app." when the app has no web pixel yet.
    // The error message is the first GraphQL error. Other errors surface.
    if (
      error instanceof GraphqlQueryError &&
      error.message.includes("No web pixel was found")
    ) {
      return null;
    }
    throw error;
  }
  const { id, settings } = result.data.webPixel;
  // A JSON-encoded string: https://shopify.dev/docs/api/admin-graphql/latest/queries/webPixel
  const { rumConfig, attachedContext, trackedEvents } = JSON.parse(
    settings,
  ) as {
    rumConfig?: string;
    attachedContext?: string;
    trackedEvents?: string;
  };
  return {
    id: id as string,
    trackedEvents: parseTrackedEvents(trackedEvents),
    rumConfig,
    attachedContext,
  };
}

/** Creates the web pixel when `id` is null. Returns the Shopify user errors, empty when saved. */
export async function saveWebPixel(
  admin: AdminApiContext,
  id: string | null,
  config: RumConfig,
  trackedEvents: string[],
  attachedContext: string[],
) {
  const webPixel = {
    settings: {
      rumConfig: JSON.stringify(config),
      // "none" keeps an empty selection apart from a blank (default) setting
      trackedEvents: trackedEvents.join(",") || "none",
      attachedContext: attachedContext.join(",") || "none",
    },
  };
  const response = id
    ? await admin.graphql(WEB_PIXEL_UPDATE_MUTATION, {
        variables: { id, webPixel },
      })
    : await admin.graphql(WEB_PIXEL_CREATE_MUTATION, {
        variables: { webPixel },
      });
  const result = await response.json();
  return userErrorMessages(
    id ? result.data.webPixelUpdate : result.data.webPixelCreate,
  );
}
