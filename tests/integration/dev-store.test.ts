import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LoaderFunctionArgs } from "react-router";
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  readRumConfig,
  readWebPixel,
  saveWebPixel,
  WEB_PIXEL_QUERY,
} from "../../app/rum-config.server";
import {
  parseAttachedContext,
  parseTrackedEvents,
  type RumConfig,
} from "../../app/rum-config";
import { createAdmin } from "./shopify-admin";

const { authenticateAdmin } = vi.hoisted(() => ({
  authenticateAdmin: vi.fn(),
}));
vi.mock("../../app/shopify.server", () => ({
  authenticate: { admin: authenticateAdmin },
}));
vi.mock("../../app/components/rum-setup", () => ({ default: () => null }));

const WEB_PIXEL_DELETE_MUTATION = `#graphql
  mutation DeleteRumWebPixel($id: ID!) {
    webPixelDelete(id: $id) {
      deletedWebPixelId
      userErrors { field message }
    }
  }
`;

type PixelSettings = {
  rumConfig: string;
  trackedEvents?: string;
  attachedContext?: string;
};

async function readPixelSettings(admin: AdminApiContext) {
  const pixel = await readWebPixel(admin);
  if (!pixel) return null;
  const result = await (await admin.graphql(WEB_PIXEL_QUERY)).json();
  return {
    id: pixel.id,
    settings: JSON.parse(result.data.webPixel.settings) as PixelSettings,
  };
}

// Recreates the pixel with these settings, through the same code path as App Home
async function writePixel(
  admin: AdminApiContext,
  id: string | null,
  settings: PixelSettings,
) {
  return saveWebPixel(
    admin,
    id,
    JSON.parse(settings.rumConfig) as RumConfig,
    parseTrackedEvents(settings.trackedEvents),
    parseAttachedContext(settings.attachedContext),
  );
}

// Changes the store: runs one test at a time and restores the pixel settings at the end
describe("dev store Admin API", () => {
  let admin: AdminApiContext;
  let original: NonNullable<Awaited<ReturnType<typeof readPixelSettings>>>;

  beforeAll(async () => {
    admin = createAdmin();
    authenticateAdmin.mockResolvedValue({ admin });
    // A run that stopped halfway can leave the store without a pixel: connect it again from the
    // saved configuration, as App Home does, so every run starts from a connected checkout
    if (!(await readWebPixel(admin))) {
      const { config, attachedContext } = await readRumConfig(admin);
      if (!config) {
        throw new Error(
          "Save a RUM configuration in App Home on the dev store first",
        );
      }
      expect(
        await saveWebPixel(
          admin,
          null,
          config as RumConfig,
          parseTrackedEvents(undefined),
          attachedContext,
        ),
      ).toEqual([]);
    }
    original = (await readPixelSettings(admin))!;
  });

  afterAll(async () => {
    const current = await readWebPixel(admin);
    expect(
      await writePixel(admin, current?.id ?? null, original.settings),
    ).toEqual([]);
  });

  it("reads the installation and its saved RUM configuration", async () => {
    const { installationId, config } = await readRumConfig(admin);
    expect(installationId).toMatch(/^gid:\/\/shopify\/AppInstallation\/\d+$/);
    expect(config).toMatchObject({ applicationId: expect.any(String) });
  });

  it("reads a store without a web pixel as not connected, and creates the pixel on connect", async () => {
    const { settings } = original;

    const current = await readWebPixel(admin);
    if (current) {
      const deleted = await (
        await admin.graphql(WEB_PIXEL_DELETE_MUTATION, {
          variables: { id: current.id },
        })
      ).json();
      expect(deleted.data.webPixelDelete.userErrors).toEqual([]);
    }

    // Shopify answers a GraphQL error, not null, when the app has no pixel
    expect(await readWebPixel(admin)).toBeNull();

    expect(await writePixel(admin, null, settings)).toEqual([]);
    const created = await readPixelSettings(admin);
    expect(created?.settings).toEqual({
      rumConfig: JSON.stringify(JSON.parse(settings.rumConfig)),
      trackedEvents:
        parseTrackedEvents(settings.trackedEvents).join(",") || "none",
      attachedContext:
        parseAttachedContext(settings.attachedContext).join(",") || "none",
    });
  });

  it("flags checkout as stale until the pixel matches the saved configuration", async () => {
    const { loader } = await import("../../app/routes/app._index");
    const runLoader = () =>
      loader({
        request: new Request("https://app.test/app"),
        params: {},
        context: {},
      } as unknown as LoaderFunctionArgs);
    const { config, attachedContext } = await readRumConfig(admin);
    const pixel = await readPixelSettings(admin);
    expect(pixel).not.toBeNull();

    // In sync: the pixel carries what the storefront metafields hold
    expect(
      await writePixel(admin, pixel!.id, {
        ...pixel!.settings,
        rumConfig: JSON.stringify(config),
        attachedContext: attachedContext.join(",") || "none",
      }),
    ).toEqual([]);
    expect(await runLoader()).toMatchObject({
      checkoutConnected: true,
      checkoutStale: false,
    });

    // Out of sync, as after a rejected pixel update
    const otherContext = attachedContext.includes("shop.name")
      ? "shop.myshopifyDomain"
      : "shop.name";
    expect(
      await writePixel(admin, pixel!.id, {
        ...pixel!.settings,
        attachedContext: otherContext,
      }),
    ).toEqual([]);
    expect(await runLoader()).toMatchObject({ checkoutStale: true });
  });
});
