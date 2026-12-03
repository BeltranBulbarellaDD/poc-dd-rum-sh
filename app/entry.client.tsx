import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";
import { datadogRum } from "@datadog/browser-rum";
import { reactPlugin } from "@datadog/browser-rum-react";

// Monitors App Home itself, in Datadog's own RUM application (not the merchant's)
datadogRum.init({
  applicationId: "166eace3-6899-4fd3-ab7e-f63256047f87",
  clientToken: "puba105c6cb7e895724451c7ac363d9203a",
  remoteConfiguration: {
    id: "f6e60432-db6e-46f9-9615-8e79d6273f0b",
  },
  site: "datadoghq.com",
  service: "shopify-app",
  env: import.meta.env.MODE, // "development" with `yarn dev`, "production" in the built app
  sessionSampleRate: 100,
  sessionReplaySampleRate: 100,
  trackResources: true,
  trackUserInteractions: true,
  trackLongTasks: true,
  // App Home runs in an iframe of admin.shopify.com, where the session cookie is a third-party cookie
  usePartitionedCrossSiteSessionCookie: true,
  // The React Router integration only supports createBrowserRouter, useRoutes and <Routes>, not
  // framework mode (HydratedRouter): views are named after their URL instead
  plugins: [reactPlugin({ router: false })],
});

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
