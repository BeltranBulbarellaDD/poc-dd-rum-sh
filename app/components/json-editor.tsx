import type {
  ClipboardEvent,
  FocusEventHandler,
} from "react";
import Editor from "react-simple-code-editor";
import Prism from "prismjs";
import "./json-editor.css";

type JsonEditorProps = {
  /** Used as the textarea's id, with a visually hidden label pointing at it. */
  id: string;
  label: string;
  value: string;
  isDisabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  onValueChange: (value: string) => void;
  onPaste?: (event: ClipboardEvent<HTMLDivElement>) => void;
  // react-simple-code-editor types onBlur as both a div and textarea handler.
  onBlur?: FocusEventHandler<HTMLTextAreaElement> &
    FocusEventHandler<HTMLDivElement>;
};

/**
 * A syntax-highlighted code editor for JSON configuration, with a line-number
 * gutter. Editing mechanics (highlight overlay, alignment, autosize, tab
 * handling) come from react-simple-code-editor; tokenizing from Prism's
 * JavaScript grammar, which covers both strict JSON and the JavaScript object
 * literal the Datadog setup page shows, before it is normalized to JSON.
 */
export function JsonEditor({
  id,
  label,
  value,
  isDisabled = false,
  placeholder,
  maxLength = 16384,
  onValueChange,
  onPaste,
  onBlur,
}: JsonEditorProps) {
  return (
    <div
      className={`dd-json-editor${isDisabled ? " dd-json-editor--disabled" : ""}`}
    >
      <label htmlFor={id} className="dd-json-editor__label">
        {label}
      </label>
      <div className="dd-json-editor__inner">
        <div className="dd-json-editor__gutter" aria-hidden="true">
          {value === ""
            ? null
            : Array.from(
                { length: value.split("\n").length },
                (_, line) => <span key={line}>{line + 1}</span>,
              )}
        </div>
        <Editor
          textareaId={id}
          value={value}
          onValueChange={onValueChange}
          onPaste={onPaste}
          onBlur={onBlur}
          highlight={(code) =>
            Prism.highlight(code, Prism.languages.javascript, "javascript")
          }
          padding={{ top: 12, right: 16, bottom: 12, left: 60 }}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={isDisabled}
          insertSpaces
          ignoreTabKey
        />
      </div>
    </div>
  );
}
