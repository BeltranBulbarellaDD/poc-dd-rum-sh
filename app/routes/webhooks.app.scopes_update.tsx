import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { payload, session } = await authenticate.webhook(request);
  const current = payload.current as string[];

  // Webhook retries can arrive after the session was deleted: updateMany is
  // a no-op then
  if (session) {
    await db.session.updateMany({
      where: { id: session.id },
      data: { scope: current.join(",") },
    });
  }

  return new Response();
};
