import React from "react";
import { render } from "ink";
import {
  bootstrapSession,
  type ChatSessionOptions,
} from "../core/session-bootstrap.js";
import { App } from "./App.js";

/** Launch the Ink TUI chat experience. */
export async function runChatTui(
  options: ChatSessionOptions = {},
): Promise<void> {
  const session = bootstrapSession(options, async () => false);
  const instance = render(<App session={session} />, {
    exitOnCtrlC: false,
    // Required while streaming: without this, each live redraw is left in scrollback
    // and one answer looks like hundreds of copies.
    alternateScreen: true,
  });
  await instance.waitUntilExit();
}
