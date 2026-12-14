import { describe, expect, it } from "vitest";
import {
  formatRumConfig,
  parseAttachedContext,
  parseRumConfig,
  parseTrackedEvents,
  rumApplicationUrl,
  rumListUrl,
} from "../../app/rum-config";

const VALID = {
  applicationId: "158f4f09-c41b-42ad-b6c5-b554f4159440",
  clientToken: "pub_test_token",
  site: "datadoghq.com",
};

const parse = (value: unknown) => parseRumConfig(JSON.stringify(value));

describe("parseRumConfig", () => {
  it("accepts a valid configuration and applies the schema defaults", () => {
    const { config, errors } = parse(VALID);
    expect(errors).toEqual([]);
    expect(config).toMatchObject({
      ...VALID,
      trackSessionAcrossSubdomains: false,
      sessionReplaySampleRate: 0,
      defaultPrivacyLevel: "mask",
    });
  });

  it("keeps the keys the schema does not know about", () => {
    const { config } = parse({
      ...VALID,
      service: "storefront",
      remoteConfiguration: { id: "abc" },
    });
    expect(config).toMatchObject({
      service: "storefront",
      remoteConfiguration: { id: "abc" },
    });
  });

  it("accepts the JavaScript object literal shown on the Datadog setup page", () => {
    const { config } = parseRumConfig(`{
      applicationId: '${VALID.applicationId}',
      clientToken: '${VALID.clientToken}',
      site: 'datadoghq.com',
    }`);
    expect(config).toMatchObject(VALID);
  });

  it("trims the required strings", () => {
    const { config } = parse({
      applicationId: ` ${VALID.applicationId} `,
      clientToken: ` ${VALID.clientToken}`,
      site: "datadoghq.com ",
    });
    expect(config).toMatchObject(VALID);
  });

  it.each([
    ["text that is not JSON", "DD_RUM.init({})"],
    ["a blank text", " "],
  ])("rejects %s", (_, text) => {
    const { config, errors } = parseRumConfig(text);
    expect(config).toBeNull();
    expect(errors).toEqual(["Enter valid JSON."]);
  });

  it.each([
    ["an array", []],
    ["null", null],
    ["a missing applicationId", { ...VALID, applicationId: undefined }],
    ["a missing clientToken", { ...VALID, clientToken: undefined }],
    ["a missing site", { ...VALID, site: undefined }],
    ["a site that is not a Datadog site", { ...VALID, site: "example.com" }],
    [
      "a replay sample rate above 100",
      { ...VALID, sessionReplaySampleRate: 101 },
    ],
    ["an unknown privacy level", { ...VALID, defaultPrivacyLevel: "other" }],
    [
      "a non-boolean subdomain flag",
      { ...VALID, trackSessionAcrossSubdomains: "yes" },
    ],
  ])("rejects %s", (_, value) => {
    const { config, errors } = parse(value);
    expect(config).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });

  it("measures the 16 KB limit on the stored compact JSON, not on the formatted text", () => {
    // Fits as compact JSON, exceeds 16 KB once indented
    const keys = Object.fromEntries(
      Array.from({ length: 1500 }, (_, index) => [`k${index}`, 1]),
    );
    const compact = JSON.stringify({ ...VALID, ...keys });
    const formatted = JSON.stringify({ ...VALID, ...keys }, null, 2);
    expect(compact.length).toBeLessThan(16384);
    expect(formatted.length).toBeGreaterThan(16384);
    expect(parseRumConfig(formatted).config).not.toBeNull();

    const tooLarge = JSON.stringify({ ...VALID, padding: "x".repeat(16384) });
    expect(parseRumConfig(tooLarge)).toEqual({
      config: null,
      errors: ["Configuration must be at most 16 KB."],
    });
  });
});

describe("formatRumConfig", () => {
  it("pretty-prints valid input and returns null for invalid input", () => {
    expect(formatRumConfig(JSON.stringify(VALID))).toBe(
      JSON.stringify(parse(VALID).config, null, 2),
    );
    expect(formatRumConfig("not json")).toBeNull();
  });
});

describe("parseTrackedEvents", () => {
  it("returns the defaults when the setting is missing or blank", () => {
    const defaults = parseTrackedEvents(undefined);
    expect(defaults).toContain("checkout_completed");
    expect(defaults).not.toContain("input_changed");
    expect(parseTrackedEvents("")).toEqual(defaults);
    expect(parseTrackedEvents("  ")).toEqual(defaults);
  });

  it("keeps known optional events and drops the rest", () => {
    expect(
      parseTrackedEvents("clicked,unknown,page_viewed,input_changed"),
    ).toEqual(["clicked", "input_changed"]);
  });

  it("reads the 'none' marker as an empty selection", () => {
    expect(parseTrackedEvents("none")).toEqual([]);
  });
});

describe("parseAttachedContext", () => {
  it("returns the defaults when the setting is missing", () => {
    expect(parseAttachedContext(undefined)).toEqual([
      "shop.name",
      "shop.myshopifyDomain",
      "checkout.token",
      "checkout.order.id",
      "checkout.totalPrice.amount",
      "checkout.currencyCode",
    ]);
  });

  it("keeps known keys, and reads 'none' as an empty selection", () => {
    expect(parseAttachedContext("shop.name,customer.email,bad.key")).toEqual([
      "shop.name",
      "customer.email",
    ]);
    expect(parseAttachedContext("none")).toEqual([]);
  });
});

describe("Datadog URLs", () => {
  it("links to the RUM application on the configured site", () => {
    const { config } = parse({ ...VALID, site: "datadoghq.eu" });
    expect(rumApplicationUrl(config)).toBe(
      `https://app.datadoghq.eu/rum/application/${VALID.applicationId}`,
    );
    expect(rumApplicationUrl(null)).toBeUndefined();
  });

  it("links to the RUM application list, on US1 by default", () => {
    expect(rumListUrl()).toBe("https://app.datadoghq.com/rum/list");
    expect(rumListUrl("us3.datadoghq.com")).toBe(
      "https://us3.datadoghq.com/rum/list",
    );
  });
});
