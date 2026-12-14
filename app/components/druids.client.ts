// Druids MessageBox transitively imports a Mousetrap subclass (→ chunks), which needs
// `window` when evaluated: at SSR module load it throws
// "Class extends value #<Object> is not a constructor or null". `.client` keeps it out of
// the server bundle: the setup page only renders in the browser (`clientLoader.hydrate`).
export { MessageBox } from "@datadog/druids/misc/MessageBox";
