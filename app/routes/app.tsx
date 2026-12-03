import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useEffect } from "react";
import { Link, Outlet, useLoaderData, useRouteError } from "react-router";
import { datadogRum } from "@datadog/browser-rum";
import { ErrorBoundary as DatadogErrorBoundary } from "@datadog/browser-rum-react";
import { NavMenu } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "", shop: session.shop };
};

export default function App() {
  const { apiKey, shop } = useLoaderData<typeof loader>();

  // Lets the RUM events of App Home be filtered by store
  useEffect(() => {
    datadogRum.setGlobalContextProperty("shop", shop);
  }, [shop]);

  return (
    <AppProvider apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">
          RUM Setup
        </Link>
      </NavMenu>
      {/* Reports rendering errors of the pages with their React component stack */}
      <DatadogErrorBoundary fallback={PageErrorFallback}>
        <Outlet />
      </DatadogErrorBoundary>
    </AppProvider>
  );
}

function PageErrorFallback({ resetError }: { resetError: () => void }) {
  return (
    <s-banner tone="critical">
      Something went wrong. <s-button onClick={resetError}>Retry</s-button>
    </s-banner>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  const error = useRouteError();

  // Thrown responses are Shopify auth redirects, not errors
  useEffect(() => {
    if (error instanceof Error) {
      datadogRum.addError(error);
    }
  }, [error]);

  return boundary.error(error);
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
