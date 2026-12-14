import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { SaveBar } from "@shopify/app-bridge-react";
import { DruidsEnvironment } from "@datadog/druids/layout/DruidsEnvironment";
import { Grid } from "@datadog/druids/layout/Grid";
import { HorizontalSeparator } from "@datadog/druids/layout/HorizontalSeparator";
import { MessageBox } from "./druids.client";
import { JsonEditor } from "./json-editor";
import { Select } from "./select.client";
import { Button } from "@datadog/druids/form/Button";
import { Badge } from "@datadog/druids/pills/Badge";
import { Text } from "@datadog/druids/typography/Text";
import { RumIcon } from "@datadog/druids/icons/Rum";
import { ExternalLinkIcon } from "@datadog/druids/icons/ExternalLink";
import { CheckCircledIcon } from "@datadog/druids/icons/CheckCircled";
import "@datadog/druids/styles.css";
import "./rum-setup.css";
import { useFetcher, useLoaderData } from "react-router";
import { datadogRum } from "@datadog/browser-rum";
import type { action, loader } from "../routes/app._index";
import {
  ALWAYS_TRACKED_EVENTS,
  CHECKOUT_EVENTS,
  CHECKOUT_ONLY_CONTEXT,
  CONTEXT_GROUPS,
  OPTIONAL_EVENTS,
  PERSONAL_DATA_CONTEXT,
  formatRumConfig,
  parseRumConfig,
  rumApplicationUrl,
  rumListUrl,
} from "../rum-config";

const DOCS_URL = "https://docs.datadoghq.com/integrations/rum-shopify/";

const EMBED_HANDLE = "datadog-rum";

const EVENT_OPTIONS = OPTIONAL_EVENTS.map((event) => ({
  value: event,
  label: event,
}));

type EmbedStatus = "checking" | "active" | "available" | "unavailable";

function useEmbedStatus() {
  const [status, setStatus] = useState<EmbedStatus>("checking");
  useEffect(() => {
    shopify.app.extensions().then(
      (extensions) => {
        const embed = extensions
          .filter((extension) => extension.type === "theme_app_extension")
          .flatMap(
            (extension) =>
              extension.activations as { handle: string; status: string }[],
          )
          .find((activation) => activation.handle === EMBED_HANDLE);
        setStatus(
          embed?.status === "active"
            ? "active"
            : embed
              ? "available"
              : "unavailable",
        );
      },
      () => setStatus("unavailable"),
    );
  }, []);
  return status;
}

function openThemeEditor() {
  open(
    `shopify://admin/themes/current/editor?context=apps&activateAppId=${shopify.config.apiKey}/${EMBED_HANDLE}`,
    "_top",
  );
}

function Step({
  number,
  isDone,
  title,
  description,
  action,
  children,
}: {
  number: number;
  isDone: boolean;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Grid columns={1} gapY="md">
      <Grid columns="1fr auto" alignItems="center" gap="md">
        <Grid columns="24px 1fr" alignItems="center" gap="md">
          {isDone ? (
            <CheckCircledIcon size="lg" level="success" />
          ) : (
            <span className="step-number">{number}</span>
          )}
          <Grid columns={1} gapY="none">
            <Text weight="bold">{title}</Text>
            <Text variant="secondary">{description}</Text>
          </Grid>
        </Grid>
        {action}
      </Grid>
      {children}
    </Grid>
  );
}

function sameItems(a: string[], b: string[]) {
  return a.length === b.length && a.every((item) => b.includes(item));
}

export default function RumSetup() {
  // Data
  const {
    configuration,
    checkoutConnected,
    checkoutStale,
    trackedEvents,
    attachedContext,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data;
  const saved = result?.saved ? result.configuration : configuration;
  // The loader reruns after each successful save, so `checkoutStale` is always current
  const error =
    result?.errors.join(" ") ||
    (checkoutStale
      ? "The checkout tracking settings are older than the saved configuration."
      : "");
  const embedStatus = useEmbedStatus();

  // The server reports its failures as banner messages: send each one to RUM
  useEffect(() => {
    if (error) {
      datadogRum.addError(new Error(error));
    }
  }, [error, result]);

  // State
  const [text, setText] = useState(configuration);
  const saving = fetcher.state !== "idle";
  const dirty = text !== saved;
  const [selectedEvents, setSelectedEvents] = useState(trackedEvents);
  const eventsDirty = !sameItems(selectedEvents, trackedEvents);
  const [selectedContext, setSelectedContext] = useState(attachedContext);
  const contextDirty = !sameItems(selectedContext, attachedContext);
  const hasChanges = dirty || eventsDirty || contextDirty;

  // Config
  const { config, errors } = parseRumConfig(text);
  const applicationUrl = rumApplicationUrl(config);

  // Converts a JavaScript object literal (what the Datadog setup page shows) to
  // formatted JSON, automatically. Plain JSON is just re-indented.
  function autoFormat(value: string) {
    const formatted = formatRumConfig(value);
    if (formatted !== null) setText(formatted);
  }

  // Activate saves first when needed, since the embed only runs with a saved configuration. The
  // theme editor replaces the admin page, so it is opened once the save is done.
  const activateAfterSave = useRef(false);
  // Split from the activation effect: reruns on fetcher.state changes would otherwise overwrite
  // the merchant's draft with the configuration of the previous, successful save.
  useEffect(() => {
    if (result?.saved) setText(result.configuration);
  }, [result]);
  useEffect(() => {
    if (activateAfterSave.current && fetcher.state === "idle") {
      activateAfterSave.current = false;
      // Stay in App Home on any error, so the merchant can act on it
      if (result?.saved && result.errors.length === 0) openThemeEditor();
    }
  }, [result, fetcher.state]);

  function save(intent?: "connect-checkout") {
    fetcher.submit(
      {
        configuration: text,
        attachedContext: selectedContext.join(",") || "none",
        trackedEvents: selectedEvents.join(",") || "none",
        ...(intent && { intent }),
      },
      { method: "post" },
    );
  }

  function activate() {
    if (hasChanges || !saved) {
      activateAfterSave.current = true;
      save();
    } else {
      openThemeEditor();
    }
  }

  function discard() {
    setText(saved);
    setSelectedEvents(trackedEvents);
    setSelectedContext(attachedContext);
  }

  return (
    <DruidsEnvironment>
      <s-page heading="RUM Setup">
        {/* Shown by Shopify at the top of the admin while there are unsaved changes */}
        <SaveBar id="rum-save-bar" open={hasChanges}>
          <button
            variant="primary"
            onClick={() => save()}
            disabled={saving || !config}
            loading={saving ? "" : undefined}
          />
          <button onClick={discard} disabled={saving} />
        </SaveBar>
        {error && (
          <MessageBox level="danger">
            {error}
            {checkoutStale && (
              <Button
                onClick={() => save()}
                isDisabled={saving || !config}
                label="Retry save"
                marginLeft="sm"
              />
            )}
          </MessageBox>
        )}
        <s-section>
          <Grid columns={1} gapY="none">
            <Grid columns="1fr auto" alignItems="center" gap="md">
              <Grid columns="auto 1fr" alignItems="center" gap="md">
                <RumIcon
                  size="xl"
                  style={{ color: "var(--ui-brand, #632ca6)" }}
                />
                <Grid columns={1} gapY="none">
                  <Text size="lg" weight="bold">
                    Datadog RUM
                  </Text>
                  <Text variant="secondary">
                    Monitor real user sessions on your storefront and checkout.
                  </Text>
                </Grid>
              </Grid>
              <Grid columns="auto auto" alignItems="center" gap="md">
                <Button
                  href={DOCS_URL}
                  isExternal
                  isBorderless
                  label="Documentation"
                />
                <Button
                  href={applicationUrl}
                  isExternal
                  isDisabled={!applicationUrl}
                  iconRight={ExternalLinkIcon}
                  isPrimary
                  label="Open in Datadog"
                />
              </Grid>
            </Grid>
            <HorizontalSeparator marginY="sm" />
            <Step
              number={1}
              isDone={!!saved}
              title="Add your RUM configuration"
              description={
                <>
                  Paste the configuration from your RUM application&apos;s setup
                  page in Datadog.
                </>
              }
              action={
                <Button
                  href={rumListUrl(config?.site)}
                  isExternal
                  isBorderless
                  label="Where do I find this?"
                />
              }
            >
              <Grid columns={1} gapY="md">
                <JsonEditor
                  id="rum-configuration"
                  label="RUM configuration JSON"
                  value={text}
                  placeholder='{ "applicationId": "…", "clientToken": "…", "site": "datadoghq.com" }'
                  isDisabled={saving}
                  onValueChange={setText}
                  onPaste={(event) => {
                    const pasted = event.clipboardData.getData("text");
                    if (formatRumConfig(pasted) !== null) {
                      event.preventDefault();
                      autoFormat(pasted);
                    }
                  }}
                  onBlur={() => autoFormat(text)}
                />
                {dirty && text.trim() && !config && (
                  <MessageBox level="danger" title="Invalid configuration">
                    {errors.join(" ")}
                  </MessageBox>
                )}
              </Grid>
            </Step>
            <HorizontalSeparator marginY="sm" />
            <Step
              number={2}
              isDone={embedStatus === "active"}
              title="Turn on storefront tracking"
              description={
                embedStatus === "active"
                  ? "RUM is running on your online store."
                  : "Activate the Datadog RUM app embed in your theme. It loads the Browser SDK on every storefront page, with Session Replay."
              }
              action={
                <Button
                  onClick={activate}
                  isDisabled={!config || saving || embedStatus === "checking"}
                  isPrimary={embedStatus !== "active"}
                  label={
                    embedStatus === "active" ? "Open theme editor" : "Activate"
                  }
                />
              }
            />
            <HorizontalSeparator marginY="sm" />
            <Step
              number={3}
              isDone={checkoutConnected}
              title="Track checkout"
              description="Capture checkout events with a Shopify web pixel. Choose which events are collected below. Session Replay isn't available on checkout pages."
              action={
                <Button
                  onClick={() => save("connect-checkout")}
                  isDisabled={!config || saving || checkoutConnected}
                  isPrimary={!checkoutConnected}
                  label={checkoutConnected ? "Connected" : "Connect"}
                />
              }
            >
              <Grid columns={1} gapY="md">
                {CHECKOUT_EVENTS.map(({ rumType, events }) => {
                  const optional = events.filter(
                    (event) => !ALWAYS_TRACKED_EVENTS.includes(event),
                  );
                  return (
                    <Grid
                      key={rumType}
                      columns="64px 1fr"
                      alignItems="center"
                      gapX="md"
                      gapY="xs"
                    >
                      <Text variant="secondary">{rumType}</Text>
                      {optional.length ? (
                        <Grid columns="1fr auto" alignItems="center" gap="md">
                          <Select
                            multi
                            clearable
                            isFullWidth
                            floatingLabel="Checkout events"
                            placeholder="No additional events"
                            disabled={!checkoutConnected || saving}
                            options={EVENT_OPTIONS}
                            value={EVENT_OPTIONS.filter(({ value }) =>
                              selectedEvents.includes(value),
                            )}
                            onChange={(
                              selected: { value: string }[] | null,
                            ) =>
                              setSelectedEvents(
                                (selected ?? []).map(({ value }) => value),
                              )
                            }
                          />
                          <Button
                            size="sm"
                            label="Select all"
                            isDisabled={saving || !checkoutConnected}
                            onClick={() => setSelectedEvents(OPTIONAL_EVENTS)}
                          />
                        </Grid>
                      ) : (
                        <s-stack direction="inline" gap="small-200">
                          {events.map((event) => (
                            <Fragment key={event}>
                              <s-clickable interestFor={`${event}-tooltip`}>
                                <Badge
                                  label={event}
                                  icon={CheckCircledIcon}
                                  isInteractive
                                  isActive
                                />
                              </s-clickable>
                              <s-tooltip id={`${event}-tooltip`}>
                                Always collected by the checkout pixel
                              </s-tooltip>
                            </Fragment>
                          ))}
                        </s-stack>
                      )}
                    </Grid>
                  );
                })}
              </Grid>
            </Step>
            <HorizontalSeparator marginY="sm" />
            <Grid columns={1} gapY="md">
              <Grid columns={1} gapY="none">
                <Text weight="bold">Attach Shopify context</Text>
                <Text variant="secondary">
                  Added to every storefront and checkout event under
                  context.shopify, and sent to your Datadog organization.
                </Text>
              </Grid>
              {CONTEXT_GROUPS.map(({ key: group, label, fields }) => {
                const options = fields.map((field) => {
                  const key = `${group}.${field}`;
                  const notes = [
                    CHECKOUT_ONLY_CONTEXT.includes(key) && "checkout only",
                    PERSONAL_DATA_CONTEXT.includes(key) && "personal data",
                  ].filter(Boolean);
                  return {
                    value: key,
                    label: notes.length
                      ? `${field} (${notes.join(", ")})`
                      : field,
                  };
                });
                const setGroupContext = (keys: string[]) =>
                  setSelectedContext((current) => [
                    ...current.filter((key) => !key.startsWith(`${group}.`)),
                    ...keys,
                  ]);
                return (
                  <Grid
                    key={group}
                    columns="1fr auto"
                    alignItems="center"
                    gap="md"
                  >
                    <Select
                      multi
                      clearable
                      isFullWidth
                      floatingLabel={label}
                      placeholder="Not attached"
                      disabled={saving}
                      options={options}
                      value={options.filter(({ value }) =>
                        selectedContext.includes(value),
                      )}
                      onChange={(selected: { value: string }[] | null) =>
                        setGroupContext(
                          (selected ?? []).map(({ value }) => value),
                        )
                      }
                    />
                    <Button
                      size="sm"
                      label="Select all"
                      isDisabled={saving}
                      onClick={() =>
                        setGroupContext(options.map(({ value }) => value))
                      }
                    />
                  </Grid>
                );
              })}
            </Grid>
          </Grid>
        </s-section>
      </s-page>
    </DruidsEnvironment>
  );
}
