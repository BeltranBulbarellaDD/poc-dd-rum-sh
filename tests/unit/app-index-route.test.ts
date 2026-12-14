import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { parseRumConfig, type RumConfig } from "../../app/rum-config";
import { fakeAdmin, MISSING_WEB_PIXEL } from "./fake-admin";

const { authenticateAdmin } = vi.hoisted(() => ({
  authenticateAdmin: vi.fn(),
}));

// The real module connects to Prisma and needs the app credentials
vi.mock("../../app/shopify.server", () => ({
  authenticate: { admin: authenticateAdmin },
}));
// Only the server functions of the route are tested here
vi.mock("../../app/components/rum-setup", () => ({ default: () => null }));

const { action, loader } = await import("../../app/routes/app._index");

const CONFIG = parseRumConfig(
  JSON.stringify({
    applicationId: "158f4f09-c41b-42ad-b6c5-b554f4159440",
    clientToken: "pub_test_token",
    site: "datadoghq.com",
  }),
).config as RumConfig;

const INSTALLATION_ID = "gid://shopify/AppInstallation/1";
const PIXEL_ID = "gid://shopify/WebPixel/1";

function installation(config: unknown, attachedContext: string | null) {
  return () => ({
    data: {
      currentAppInstallation: {
        id: INSTALLATION_ID,
        rumConfig: config === null ? null : { jsonValue: config },
        attachedContext:
          attachedContext === null ? null : { value: attachedContext },
      },
    },
  });
}

function webPixel(settings: Record<string, string>) {
  return () => ({
    data: { webPixel: { id: PIXEL_ID, settings: JSON.stringify(settings) } },
  });
}

const METAFIELDS_SAVED = () => ({
  data: { metafieldsSet: { metafields: [{ id: "1" }], userErrors: [] } },
});

function signIn(admin: AdminApiContext) {
  authenticateAdmin.mockResolvedValue({ admin });
}

function runLoader() {
  return loader({
    request: new Request("https://app.test/app"),
    params: {},
    context: {},
  } as unknown as LoaderFunctionArgs);
}

function post(fields: Record<string, string>) {
  return action({
    request: new Request("https://app.test/app", {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
    params: {},
    context: {},
  } as unknown as ActionFunctionArgs);
}

// `data(body, { status })` results carry their status, plain objects are 200
function unwrap(result: unknown) {
  if (
    result &&
    typeof result === "object" &&
    "type" in result &&
    result.type === "DataWithResponseInit"
  ) {
    const { data, init } = result as unknown as {
      data: unknown;
      init: ResponseInit | null;
    };
    return { status: init?.status ?? 200, body: data };
  }
  return { status: 200, body: result };
}

beforeEach(() => {
  authenticateAdmin.mockReset();
});

describe("loader", () => {
  it("shows checkout as not connected when the app has no web pixel", async () => {
    signIn(
      fakeAdmin({
        RumConfiguration: installation(CONFIG, "shop.name"),
        RumWebPixel: MISSING_WEB_PIXEL,
      }).admin,
    );
    const result = await runLoader();
    expect(result).toMatchObject({
      configuration: JSON.stringify(CONFIG, null, 2),
      checkoutConnected: false,
      checkoutStale: false,
      attachedContext: ["shop.name"],
    });
    expect(result.trackedEvents).toContain("checkout_completed");
  });

  it("shows checkout as up to date when the pixel matches the saved configuration", async () => {
    signIn(
      fakeAdmin({
        RumConfiguration: installation(CONFIG, "shop.name,cart.id"),
        RumWebPixel: webPixel({
          rumConfig: JSON.stringify(CONFIG),
          attachedContext: "shop.name,cart.id",
          trackedEvents: "clicked",
        }),
      }).admin,
    );
    expect(await runLoader()).toMatchObject({
      checkoutConnected: true,
      checkoutStale: false,
      trackedEvents: ["clicked"],
    });
  });

  it("flags checkout as stale when the pixel has an older configuration", async () => {
    signIn(
      fakeAdmin({
        RumConfiguration: installation(CONFIG, "shop.name"),
        RumWebPixel: webPixel({
          rumConfig: JSON.stringify({ ...CONFIG, sessionReplaySampleRate: 50 }),
          attachedContext: "shop.name",
        }),
      }).admin,
    );
    expect(await runLoader()).toMatchObject({ checkoutStale: true });
  });

  it("flags checkout as stale when the pixel has an older context selection", async () => {
    signIn(
      fakeAdmin({
        RumConfiguration: installation(CONFIG, "shop.name"),
        RumWebPixel: webPixel({
          rumConfig: JSON.stringify(CONFIG),
          attachedContext: "shop.name,customer.email",
        }),
      }).admin,
    );
    expect(await runLoader()).toMatchObject({ checkoutStale: true });
  });

  it("compares an empty context selection through its 'none' marker", async () => {
    signIn(
      fakeAdmin({
        RumConfiguration: installation(CONFIG, "none"),
        RumWebPixel: webPixel({
          rumConfig: JSON.stringify(CONFIG),
          attachedContext: "none",
        }),
      }).admin,
    );
    expect(await runLoader()).toMatchObject({
      attachedContext: [],
      checkoutStale: false,
    });
  });
});

describe("action", () => {
  const FORM = {
    configuration: JSON.stringify(CONFIG),
    attachedContext: "shop.name",
    trackedEvents: "clicked",
  };

  it("rejects an invalid configuration without writing anything", async () => {
    const { admin, calls } = fakeAdmin({});
    signIn(admin);
    const { status, body } = unwrap(
      await post({ ...FORM, configuration: "{" }),
    );
    expect(status).toBe(400);
    expect(body).toEqual({
      saved: false,
      configuration: "",
      errors: ["Enter valid JSON."],
    });
    expect(calls).toEqual([]);
  });

  it("does not touch the pixel when the configuration fails to save", async () => {
    const { admin, calls } = fakeAdmin({
      RumConfiguration: installation(null, null),
      RumWebPixel: webPixel({ rumConfig: "{}" }),
      SaveRumConfiguration: () => ({
        data: {
          metafieldsSet: {
            metafields: [],
            userErrors: [{ message: "Rejected" }],
          },
        },
      }),
    });
    signIn(admin);
    const { status, body } = unwrap(await post(FORM));
    expect(status).toBe(422);
    expect(body).toEqual({
      saved: false,
      configuration: "",
      errors: ["Rejected"],
    });
    expect(calls.map(({ operation }) => operation)).not.toContain(
      "UpdateRumWebPixel",
    );
  });

  it("saves only the storefront configuration while checkout is not connected", async () => {
    const { admin, calls } = fakeAdmin({
      RumConfiguration: installation(null, null),
      RumWebPixel: MISSING_WEB_PIXEL,
      SaveRumConfiguration: METAFIELDS_SAVED,
    });
    signIn(admin);
    const { status, body } = unwrap(await post(FORM));
    expect(status).toBe(200);
    expect(body).toEqual({
      saved: true,
      configuration: JSON.stringify(CONFIG, null, 2),
      errors: [],
    });
    expect(calls.map(({ operation }) => operation)).not.toContain(
      "CreateRumWebPixel",
    );
  });

  it("creates the pixel when the merchant connects checkout", async () => {
    const { admin, calls } = fakeAdmin({
      RumConfiguration: installation(null, null),
      RumWebPixel: MISSING_WEB_PIXEL,
      SaveRumConfiguration: METAFIELDS_SAVED,
      CreateRumWebPixel: () => ({
        data: {
          webPixelCreate: { webPixel: { id: PIXEL_ID }, userErrors: [] },
        },
      }),
    });
    signIn(admin);
    const { body } = unwrap(
      await post({ ...FORM, intent: "connect-checkout" }),
    );
    expect(body).toMatchObject({ saved: true, errors: [] });
    expect(
      calls.find(({ operation }) => operation === "CreateRumWebPixel")
        ?.variables,
    ).toEqual({
      webPixel: {
        settings: {
          rumConfig: JSON.stringify(CONFIG),
          trackedEvents: "clicked",
          attachedContext: "shop.name",
        },
      },
    });
  });

  it("updates a connected pixel with the same configuration", async () => {
    const { admin, calls } = fakeAdmin({
      RumConfiguration: installation(CONFIG, "shop.name"),
      RumWebPixel: webPixel({ rumConfig: "{}" }),
      SaveRumConfiguration: METAFIELDS_SAVED,
      UpdateRumWebPixel: () => ({
        data: {
          webPixelUpdate: { webPixel: { id: PIXEL_ID }, userErrors: [] },
        },
      }),
    });
    signIn(admin);
    const { body } = unwrap(await post(FORM));
    expect(body).toMatchObject({ saved: true, errors: [] });
    expect(
      calls.find(({ operation }) => operation === "UpdateRumWebPixel")
        ?.variables,
    ).toMatchObject({
      id: PIXEL_ID,
    });
  });

  it("reports a rejected pixel update after the configuration saved", async () => {
    const { admin } = fakeAdmin({
      RumConfiguration: installation(CONFIG, "shop.name"),
      RumWebPixel: webPixel({ rumConfig: "{}" }),
      SaveRumConfiguration: METAFIELDS_SAVED,
      UpdateRumWebPixel: () => ({
        data: {
          webPixelUpdate: {
            webPixel: null,
            userErrors: [{ message: "Settings are invalid" }],
          },
        },
      }),
    });
    signIn(admin);
    const { status, body } = unwrap(await post(FORM));
    // A 200 makes React Router rerun the loader, which then flags the stale checkout
    expect(status).toBe(200);
    expect(body).toMatchObject({
      saved: true,
      errors: [
        "Configuration saved, but checkout tracking could not be updated: Settings are invalid",
      ],
    });
  });
});
