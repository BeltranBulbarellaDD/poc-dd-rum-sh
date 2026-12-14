import { describe, expect, it } from "vitest";
import {
  readRumConfig,
  readWebPixel,
  saveRumConfig,
  saveWebPixel,
} from "../../app/rum-config.server";
import { parseRumConfig, type RumConfig } from "../../app/rum-config";
import { fakeAdmin, graphqlQueryError, MISSING_WEB_PIXEL } from "./fake-admin";

const CONFIG = parseRumConfig(
  JSON.stringify({
    applicationId: "158f4f09-c41b-42ad-b6c5-b554f4159440",
    clientToken: "pub_test_token",
    site: "datadoghq.com",
  }),
).config as RumConfig;

const INSTALLATION_ID = "gid://shopify/AppInstallation/1";
const PIXEL_ID = "gid://shopify/WebPixel/1";

describe("readRumConfig", () => {
  it("reads the installation, the configuration and the attached context", async () => {
    const { admin } = fakeAdmin({
      RumConfiguration: () => ({
        data: {
          currentAppInstallation: {
            id: INSTALLATION_ID,
            rumConfig: { jsonValue: CONFIG },
            attachedContext: { value: "shop.name,customer.id" },
          },
        },
      }),
    });
    expect(await readRumConfig(admin)).toEqual({
      installationId: INSTALLATION_ID,
      config: CONFIG,
      attachedContext: ["shop.name", "customer.id"],
    });
  });

  it("reads a store that has not saved a configuration yet", async () => {
    const { admin } = fakeAdmin({
      RumConfiguration: () => ({
        data: {
          currentAppInstallation: {
            id: INSTALLATION_ID,
            rumConfig: null,
            attachedContext: null,
          },
        },
      }),
    });
    const { config, attachedContext } = await readRumConfig(admin);
    expect(config).toBeNull();
    expect(attachedContext).toContain("shop.name");
  });
});

describe("saveRumConfig", () => {
  it("writes the configuration and the attached context as installation metafields", async () => {
    const { admin, calls } = fakeAdmin({
      SaveRumConfiguration: () => ({
        data: { metafieldsSet: { metafields: [{ id: "1" }], userErrors: [] } },
      }),
    });
    expect(await saveRumConfig(admin, INSTALLATION_ID, CONFIG, [])).toEqual([]);
    expect(calls[0].variables?.metafields).toEqual([
      {
        ownerId: INSTALLATION_ID,
        namespace: "datadog",
        key: "rum_config",
        type: "json",
        value: JSON.stringify(CONFIG),
      },
      {
        ownerId: INSTALLATION_ID,
        namespace: "datadog",
        key: "attached_context",
        type: "single_line_text_field",
        // An empty selection is stored as "none", apart from a missing (default) setting
        value: "none",
      },
    ]);
  });

  it("returns the Shopify user errors", async () => {
    const { admin } = fakeAdmin({
      SaveRumConfiguration: () => ({
        data: {
          metafieldsSet: {
            metafields: [],
            userErrors: [{ field: ["value"], message: "Value is too long" }],
          },
        },
      }),
    });
    expect(await saveRumConfig(admin, INSTALLATION_ID, CONFIG, [])).toEqual([
      "Value is too long",
    ]);
  });
});

describe("readWebPixel", () => {
  it("reads the pixel and its JSON-encoded settings", async () => {
    const { admin } = fakeAdmin({
      RumWebPixel: () => ({
        data: {
          webPixel: {
            id: PIXEL_ID,
            settings: JSON.stringify({
              rumConfig: JSON.stringify(CONFIG),
              trackedEvents: "clicked,checkout_completed",
              attachedContext: "shop.name",
            }),
          },
        },
      }),
    });
    expect(await readWebPixel(admin)).toEqual({
      id: PIXEL_ID,
      trackedEvents: ["clicked", "checkout_completed"],
      rumConfig: JSON.stringify(CONFIG),
      attachedContext: "shop.name",
    });
  });

  it("returns null when the app has no web pixel yet", async () => {
    const { admin } = fakeAdmin({ RumWebPixel: MISSING_WEB_PIXEL });
    expect(await readWebPixel(admin)).toBeNull();
  });

  it("throws the other GraphQL errors, so a failed lookup is not mistaken for a missing pixel", async () => {
    const throttled = graphqlQueryError([
      { message: "Throttled", extensions: { code: "THROTTLED" } },
    ]);
    const { admin } = fakeAdmin({ RumWebPixel: () => throttled });
    await expect(readWebPixel(admin)).rejects.toBe(throttled);
  });

  it("throws the errors that are not GraphQL errors", async () => {
    const failure = new Error("network down");
    const { admin } = fakeAdmin({ RumWebPixel: () => failure });
    await expect(readWebPixel(admin)).rejects.toBe(failure);
  });
});

describe("saveWebPixel", () => {
  const SAVED = {
    data: { webPixelCreate: { webPixel: { id: PIXEL_ID }, userErrors: [] } },
  };

  it("creates the pixel when there is none, with every setting as a string", async () => {
    const { admin, calls } = fakeAdmin({ CreateRumWebPixel: () => SAVED });
    expect(
      await saveWebPixel(
        admin,
        null,
        CONFIG,
        ["clicked"],
        ["shop.name", "cart.id"],
      ),
    ).toEqual([]);
    expect(calls).toEqual([
      {
        operation: "CreateRumWebPixel",
        variables: {
          webPixel: {
            settings: {
              rumConfig: JSON.stringify(CONFIG),
              trackedEvents: "clicked",
              attachedContext: "shop.name,cart.id",
            },
          },
        },
      },
    ]);
  });

  it("updates the existing pixel, storing empty selections as 'none'", async () => {
    const { admin, calls } = fakeAdmin({
      UpdateRumWebPixel: () => ({
        data: {
          webPixelUpdate: { webPixel: { id: PIXEL_ID }, userErrors: [] },
        },
      }),
    });
    expect(await saveWebPixel(admin, PIXEL_ID, CONFIG, [], [])).toEqual([]);
    expect(calls[0]).toEqual({
      operation: "UpdateRumWebPixel",
      variables: {
        id: PIXEL_ID,
        webPixel: {
          settings: {
            rumConfig: JSON.stringify(CONFIG),
            trackedEvents: "none",
            attachedContext: "none",
          },
        },
      },
    });
  });

  it("returns the Shopify user errors", async () => {
    const { admin } = fakeAdmin({
      UpdateRumWebPixel: () => ({
        data: {
          webPixelUpdate: {
            webPixel: null,
            userErrors: [
              { field: ["settings"], message: "Settings are invalid" },
            ],
          },
        },
      }),
    });
    expect(await saveWebPixel(admin, PIXEL_ID, CONFIG, [], [])).toEqual([
      "Settings are invalid",
    ]);
  });
});
