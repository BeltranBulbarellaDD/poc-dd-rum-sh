// Druids Select bundles Mousetrap, which needs `window` when imported. `.client` keeps it out of the
// server bundle: the setup page only renders in the browser (`clientLoader.hydrate`).
export { Select } from "@datadog/druids/form/Select";
