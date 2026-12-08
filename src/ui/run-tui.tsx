import { render } from "ink";
import { bootstrapSession, type ChatSessionOptions } from "../core/session-bootstrap.js";
import { App } from "./App.js";

/** Launch the Ink TUI chat experience. */
export async function runChatTui(options: ChatSessionOptions = {}): Promise<void> {
  const session = bootstrapSession(options, async () => false);
  const instance = render(<App session={session} />, {
    exitOnCtrlC: false,
    // Required while streaming: without this, each live redraw is left in scrollback
    // and one answer looks like hundreds of copies.
    alternateScreen: true,
    // So Cmd+Delete reports key.super (terminals that support kitty keyboard protocol)
    kittyKeyboard: {
      mode: "auto",
      flags: ["disambiguateEscapeCodes", "reportAlternateKeys"],
    },
  });
  await instance.waitUntilExit();
}
