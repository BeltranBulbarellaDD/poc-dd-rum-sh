import {
  validateAndBuildConfiguration,
  type InferredConfig,
} from "@datadog/js-core/configuration";
import {
  INTAKE_SITE_US1,
  INTAKE_SITE_EU1,
  INTAKE_SITE_STAGING,
  INTAKE_SITE_US1_FED,
  type Site,
} from "@datadog/js-core/transport";
import JSON5 from "json5";
import { originalConsoleMethods } from "@datadog/js-core/util";

const schema = {
  applicationId: { type: "string", required: true },
  clientToken: { type: "string", required: true },
  site: { type: "site", required: true },
  trackSessionAcrossSubdomains: { type: "boolean", default: false },
  sessionReplaySampleRate: { type: "percentage", default: 0 },
  defaultPrivacyLevel: {
    type: "enum",
    values: ["mask", "mask-user-input", "allow"],
    default: "mask",
  },
} as const;

export type RumConfig = InferredConfig<typeof schema> & Record<string, unknown>;

function appHost(site: Site) {
  switch (site) {
    case INTAKE_SITE_STAGING:
      return `dd.${site}`;
    case INTAKE_SITE_US1:
    case INTAKE_SITE_EU1:
    case INTAKE_SITE_US1_FED:
      return `app.${site}`;
    default:
      return site;
  }
}

export function rumApplicationUrl(config: RumConfig | null) {
  if (!config) return undefined;
  try {
    return new URL(
      `/rum/application/${encodeURIComponent(config.applicationId)}`,
      `https://${appHost(config.site)}`,
    ).href;
  } catch {
    return undefined;
  }
}

export function rumListUrl(site: Site = INTAKE_SITE_US1) {
  return `https://${appHost(site)}/rum/list`;
}

// Shopify events the checkout web pixel can turn into RUM events, by RUM event type. Mirrors
// `shopifyAppPixelPlugin` in the Browser SDK.
// https://shopify.dev/docs/api/web-pixels-api/standard-events
// https://shopify.dev/docs/api/web-pixels-api/dom-events
export const CHECKOUT_EVENTS = [
  { rumType: "Views", events: ["page_viewed"] },
  {
    rumType: "Actions",
    events: [
      "clicked",
      "checkout_started",
      "checkout_contact_info_submitted",
      "checkout_address_info_submitted",
      "checkout_shipping_info_submitted",
      "payment_info_submitted",
      "checkout_completed",
      "alert_displayed",
      "form_submitted",
      "input_focused",
      "input_blurred",
      "input_changed",
    ],
  },
  { rumType: "Errors", events: ["ui_extension_errored"] },
];

// Always collected by the pixel, whatever the selection.
export const ALWAYS_TRACKED_EVENTS = ["page_viewed", "ui_extension_errored"];

export const OPTIONAL_EVENTS = CHECKOUT_EVENTS.flatMap(({ events }) => events).filter(
  (event) => !ALWAYS_TRACKED_EVENTS.includes(event),
);

// Collected when the pixel `trackedEvents` setting is not set. The form and input events fire often.
const DEFAULT_TRACKED_EVENTS = OPTIONAL_EVENTS.filter(
  (event) =>
    ![
      "form_submitted",
      "input_focused",
      "input_blurred",
      "input_changed",
    ].includes(event),
);

/**
 * Parses the comma-separated pixel `trackedEvents` setting, dropping unknown events (like the
 * "none" marker of an empty selection). A missing or blank setting means the defaults.
 */
export function parseTrackedEvents(setting: unknown): string[] {
  return typeof setting === "string" && setting.trim()
    ? setting.split(",").filter((event) => OPTIONAL_EVENTS.includes(event))
    : DEFAULT_TRACKED_EVENTS;
}

// Shopify data the merchant can attach to every storefront and checkout event, as
// `context.shopify.<path>` global context. Fields are paths in the Web Pixel data: the pixel plugin of
// the Browser SDK copies the value at each selected path. The storefront embed maps them to Liquid.
// https://shopify.dev/docs/api/web-pixels-api/standard-api/init
// https://shopify.dev/docs/api/liquid/objects
export const CONTEXT_GROUPS = [
  {
    key: "shop",
    label: "Shop",
    fields: [
      "name",
      "myshopifyDomain",
      "countryCode",
      "paymentSettings.currencyCode",
      "storefrontUrl",
    ],
  },
  {
    key: "customer",
    label: "Customer",
    fields: ["id", "email", "firstName", "lastName", "phone", "ordersCount"],
  },
  {
    key: "purchasingCompany",
    label: "B2B company",
    fields: [
      "company.id",
      "company.name",
      "company.externalId",
      "location.id",
      "location.name",
      "location.externalId",
    ],
  },
  {
    key: "cart",
    label: "Cart",
    fields: [
      "id",
      "totalQuantity",
      "cost.totalAmount.amount",
      "cost.totalAmount.currencyCode",
      "attributes",
    ],
  },
  {
    key: "checkout",
    label: "Checkout (checkout pages only)",
    fields: [
      "token",
      "order.id",
      "order.customer.isFirstOrder",
      "totalPrice.amount",
      "subtotalPrice.amount",
      "totalTax.amount",
      "discountsAmount.amount",
      "shippingLine.price.amount",
      "currencyCode",
      "discountApplications",
      "lineItems",
      "attributes",
      "email",
      "phone",
      "buyerAcceptsEmailMarketing",
      "buyerAcceptsSmsMarketing",
      "localization.country.isoCode",
      "localization.language.isoCode",
      "localization.market.handle",
      "transactions",
      "shippingAddress",
      "billingAddress",
    ],
  },
];

// Not attached on the storefront: missing from the Liquid objects, or shopper contact details
// that the embed keeps out of the page HTML
export const CHECKOUT_ONLY_CONTEXT = [
  "cart.id",
  "cart.cost.totalAmount.amount",
  "customer.email",
  "customer.firstName",
  "customer.lastName",
  "customer.phone",
];

// Personal data of the shopper: flagged in App Home so merchants opt in knowingly
export const PERSONAL_DATA_CONTEXT = [
  "customer.email",
  "customer.firstName",
  "customer.lastName",
  "customer.phone",
  "checkout.email",
  "checkout.phone",
  "checkout.shippingAddress",
  "checkout.billingAddress",
];

const CONTEXT_KEYS = CONTEXT_GROUPS.flatMap(({ key, fields }) =>
  fields.map((field) => `${key}.${field}`),
);

// Attached when the setting is not saved yet. Keep in sync with the storefront embed and the SDK.
const DEFAULT_ATTACHED_CONTEXT = [
  "shop.name",
  "shop.myshopifyDomain",
  "checkout.token",
  "checkout.order.id",
  "checkout.totalPrice.amount",
  "checkout.currencyCode",
];

/** Parses the comma-separated `attachedContext` setting, like `parseTrackedEvents`. */
export function parseAttachedContext(setting: unknown): string[] {
  return typeof setting === "string" && setting.trim()
    ? setting.split(",").filter((key) => CONTEXT_KEYS.includes(key))
    : DEFAULT_ATTACHED_CONTEXT;
}

// The Datadog RUM setup page shows the config as a JavaScript object literal (unquoted
// keys, single quotes, trailing commas), which JSON.parse rejects. JSON5 is a superset of
// JSON built around ES5 object literal syntax, so it accepts both.

/**
 * Parses the configuration: strict JSON first, then the JavaScript object literal shown on
 * the Datadog setup page. Returns the full config (including keys the schema doesn't know
 * about, like `remoteConfiguration`) plus validation errors for the fields we require.
 */
export function parseRumConfig(text: string): {
  config: RumConfig | null;
  errors: string[];
} {
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    try {
      config = JSON5.parse(text);
    } catch {
      return { config: null, errors: ["Enter valid JSON."] };
    }
  }
  for (const key of ["applicationId", "clientToken", "site"])
    if (typeof config?.[key] === "string") config[key] = config[key].trim();
  const errors: string[] = [];
  const validated = validateAndBuildConfiguration(config, schema, {
    ...originalConsoleMethods,
    error: (message) => errors.push(String(message)),
  });
  const normalized = validated ? { ...config, ...validated } : null;
  // The metafield stores compact JSON: measure the value that is stored, so the editor's
  // formatting cannot make a configuration that fits fail to save.
  if (normalized && JSON.stringify(normalized).length > 16384)
    return { config: null, errors: ["Configuration must be at most 16 KB."] };
  return { config: normalized, errors };
}

/** Pretty-prints the configuration as JSON, normalizing JavaScript-style input. */
export function formatRumConfig(text: string): string | null {
  const { config } = parseRumConfig(text);
  return config === null ? null : JSON.stringify(config, null, 2);
}
