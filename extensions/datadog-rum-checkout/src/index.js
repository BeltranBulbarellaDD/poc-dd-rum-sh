// The SDK plugin reads the `trackedEvents` and `attachedContext` pixel settings saved by App Home.

// Run yarn dev in browser-sdk. Update the port if the dev server uses another one.
self.importScripts("https://www.datad0g-browser-agent.com/datadog-rum-shopify-shopify-test-deploy.js");
// Staging CDN build, once it contains the `attachedContext` support:
// self.importScripts("https://www.datad0g-browser-agent.com/datadog-rum-shopify-app-pixel.js");
self.DD_RUM._setDebug(true); // Log SDK internal errors to the worker console
self.DD_RUM.init({ plugins: [self.DD_RUM.shopifyAppPixelPlugin()] });
