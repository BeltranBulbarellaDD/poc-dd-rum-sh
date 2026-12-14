import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  // Throws a 401 response when the HMAC is invalid
  const { shop } = await authenticate.webhook(request);

  // Webhook requests can be retried after the app was already uninstalled:
  // deleteMany is a no-op when the sessions are already gone
  await db.session.deleteMany({ where: { shop } });

  return new Response();
};
