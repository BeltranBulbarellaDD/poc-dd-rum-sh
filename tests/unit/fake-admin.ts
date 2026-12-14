import { GraphqlQueryError } from "@shopify/shopify-api";
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";

export type GraphqlCall = {
  operation: string;
  variables: Record<string, unknown> | undefined;
};

/**
 * Answers each GraphQL operation (by name, ex: "RumWebPixel") with a response body, or throws the
 * returned error, like `admin.graphql` does. Records every call.
 */
export function fakeAdmin(
  responses: Record<string, (variables?: Record<string, unknown>) => unknown>,
) {
  const calls: GraphqlCall[] = [];
  const admin = {
    graphql: async (
      query: string,
      options?: { variables?: Record<string, unknown> },
    ) => {
      const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
      calls.push({ operation, variables: options?.variables });
      const respond = responses[operation];
      if (!respond)
        throw new Error(`Unexpected GraphQL operation ${operation}`);
      const body = respond(options?.variables);
      if (body instanceof Error) throw body;
      // `admin.graphql` returns a Response wrapping the client result
      return new Response(JSON.stringify(body));
    },
  } as unknown as AdminApiContext;
  return { admin, calls };
}

/** Builds the error `admin.graphql` throws for a response with GraphQL errors. */
export function graphqlQueryError(
  graphQLErrors: { message: string; extensions?: Record<string, unknown> }[],
  data: unknown = null,
) {
  return new GraphqlQueryError({
    message: graphQLErrors[0].message,
    response: {},
    body: {
      data,
      errors: {
        networkStatusCode: 200,
        message:
          "GraphQL Client: An error occurred while fetching from the API. Review 'graphQLErrors' for details.",
        graphQLErrors,
      },
    },
  });
}

// Shopify's answer when the app has no web pixel, as returned by the 2026-07 Admin API
export const MISSING_WEB_PIXEL = () =>
  graphqlQueryError(
    [
      {
        message: "No web pixel was found for this app.",
        extensions: { code: "RESOURCE_NOT_FOUND" },
      },
    ],
    { webPixel: null },
  );
