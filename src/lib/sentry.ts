// Named imports, so Replay and Feedback tree-shake out of the lazy `sentry-` chunk.
export { captureException, getClient, init } from "@sentry/react";
