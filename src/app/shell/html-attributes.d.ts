// Attributes newer than @types/react: invoker commands and focusgroup.
export {};

declare module "react" {
  interface ButtonHTMLAttributes<T> {
    /** The id of the element `command` acts on (invoker commands). */
    commandfor?: string | undefined;
    command?: "toggle-popover" | "show-popover" | "hide-popover" | undefined;
  }
  interface HTMLAttributes<T> {
    /** Arrow-key focus among the children, e.g. "menu nomemory". */
    focusgroup?: string | undefined;
  }
}
