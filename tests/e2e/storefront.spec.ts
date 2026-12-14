import { expect, test, type Page } from "@playwright/test";

// Dev stores gate every page behind a storefront password. It is not a secret: it only hides the
// store from the public.
const STORE_PASSWORD = process.env.SHOPIFY_STOREFRONT_PASSWORD ?? "sowpia";

// Cloudflare challenges the store after ~13 runs in a row with less than 15 s between them:
// https://datadoghq.atlassian.net/wiki/spaces/RUMP/pages/7071007082
const COOLDOWN_MS = 15_000;

type RumEvent = {
  type: string;
  session?: { id: string };
  view?: { url: string };
  context?: { shopify?: Record<string, unknown> };
};

type StorefrontWindow = {
  DD_RUM: {
    getInitConfiguration():
      { applicationId: string; trackingConsent?: string } | undefined;
    getInternalContext(): { session_id?: string } | undefined;
  };
  Shopify: {
    customerPrivacy?: { analyticsProcessingAllowed(): boolean };
  };
};

/**
 * Collects the RUM events the SDK sends, and answers the intake itself: test runs do not send data
 * to the Datadog organization of the store.
 */
async function captureRumEvents(page: Page) {
  const events: RumEvent[] = [];
  await page.route(/browser-intake-.*\/api\/v2\/rum/, async (route) => {
    for (const line of (route.request().postData() ?? "").split("\n")) {
      if (line.trim()) events.push(JSON.parse(line) as RumEvent);
    }
    await route.fulfill({ status: 202, body: "{}" });
  });
  return events;
}

async function openStorefront(page: Page, path = "/") {
  await page.goto(path);
  if (new URL(page.url()).pathname.replace(/\/$/, "") === "/password") {
    await page.getByRole("textbox", { name: /password/i }).fill(STORE_PASSWORD);
    await page.getByRole("button", { name: /enter/i }).click();
    await page.waitForURL((url) => !/\/password\/?$/.test(url.pathname));
    if (path !== "/") await page.goto(path);
  }
  await page.waitForFunction(() => {
    const ddRum = (window as unknown as Partial<StorefrontWindow>).DD_RUM;
    return (
      typeof ddRum?.getInitConfiguration === "function" &&
      !!ddRum.getInitConfiguration()
    );
  });
}

let firstTest = true;
test.beforeEach(async () => {
  if (!firstTest)
    await new Promise((resolve) => setTimeout(resolve, COOLDOWN_MS));
  firstTest = false;
});

test("the embed starts the SDK once, without consent until Shopify grants it", async ({
  page,
}) => {
  const sdkWarnings: string[] = [];
  page.on("console", (message) => {
    if (/loaded more than once|already initialized/.test(message.text())) {
      sdkWarnings.push(message.text());
    }
  });
  await captureRumEvents(page);
  await openStorefront(page);

  const initConfiguration = await page.evaluate(() =>
    (window as unknown as StorefrontWindow).DD_RUM.getInitConfiguration(),
  );
  // The embed always starts not-granted, then follows the Customer Privacy API
  expect(initConfiguration).toMatchObject({
    applicationId: expect.any(String),
    trackingConsent: "not-granted",
  });
  expect(sdkWarnings).toEqual([]);
});

test("sends views with the attached Shopify context once analytics are allowed", async ({
  page,
}) => {
  const events = await captureRumEvents(page);
  await openStorefront(page);

  const analyticsAllowed = await page.evaluate(() =>
    (
      window as unknown as StorefrontWindow
    ).Shopify.customerPrivacy?.analyticsProcessingAllowed(),
  );
  test.skip(!analyticsAllowed, "the dev store requires consent in this region");

  // Leaving the page flushes the pending events
  await page.goto("/collections/all");

  // The first `view` event can start before the embed sets the context: the context arrives in a
  // later `view_update`, which only carries what changed. Datadog merges them into the view.
  const homeViewContext = () =>
    events.find(
      (event) =>
        (event.type === "view" || event.type === "view_update") &&
        new URL(event.view!.url).pathname === "/" &&
        event.context?.shopify,
    )?.context?.shopify;
  await expect.poll(homeViewContext).toBeDefined();

  const host = new URL(page.url()).host;
  expect(homeViewContext()).toMatchObject({
    // Global context from the merchant's selection (the default selection includes both)
    shop: { name: expect.any(String), myshopifyDomain: host },
    // View context set by the embed
    pageType: "index",
  });
  // Shopper contact details are never rendered on the storefront
  expect(JSON.stringify(homeViewContext())).not.toMatch(
    /"(email|phone|firstName|lastName)"/,
  );
});

test("stops collecting when the visitor withdraws analytics consent", async ({
  page,
}) => {
  await captureRumEvents(page);
  await openStorefront(page);
  test.skip(
    !(await page.evaluate(() =>
      (window as unknown as StorefrontWindow).DD_RUM.getInternalContext(),
    )),
    "no session was started, so there is nothing to withdraw",
  );

  // Simulates the cookie banner: the embed rereads the permission on Shopify's consent event
  await page.evaluate(() => {
    const { Shopify } = window as unknown as StorefrontWindow;
    Shopify.customerPrivacy!.analyticsProcessingAllowed = () => false;
    document.dispatchEvent(new CustomEvent("visitorConsentCollected"));
  });

  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as StorefrontWindow).DD_RUM.getInternalContext(),
      ),
    )
    .toBeUndefined();
});
