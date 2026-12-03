import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

/**
 * Mandatory compliance webhooks: customers/data_request, customers/redact and shop/redact.
 * https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance
 *
 * The app stores no customer data: the RUM configuration lives in the store's AppInstallation
 * metafield and web pixel settings, and the database only holds the store's auth sessions.
 * So the customer requests have nothing to return or delete, and shop/redact deletes the sessions.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  // Throws a 401 response when the HMAC is invalid
  const { shop, topic } = await authenticate.webhook(request);

  if (topic === "SHOP_REDACT") {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
