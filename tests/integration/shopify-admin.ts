import "@shopify/shopify-api/adapters/node";
import { ApiVersion, Session, shopifyApi } from "@shopify/shopify-api";
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { inject } from "vitest";

/**
 * An `admin` context like the one `authenticate.admin` gives the routes: same Shopify library client,
 * so GraphQL errors throw `GraphqlQueryError` as in production. The store, credentials and token come
 * from `global-setup.ts`.
 */
export function createAdmin(): AdminApiContext {
  const { store, apiKey, apiSecret, accessToken } = inject("shopify");
  const api = shopifyApi({
    apiKey,
    apiSecretKey: apiSecret,
    apiVersion: ApiVersion.July26,
    hostName: "app.test",
    isEmbeddedApp: true,
  });
  const session = new Session({
    id: `offline_${store}`,
    shop: store,
    state: "",
    isOnline: false,
    accessToken,
  });
  const client = new api.clients.Graphql({ session });
  return {
    graphql: async (
      query: string,
      options?: { variables?: Record<string, unknown> },
    ) =>
      new Response(
        JSON.stringify(
          await client.request(query, { variables: options?.variables }),
        ),
      ),
  } as unknown as AdminApiContext;
}
