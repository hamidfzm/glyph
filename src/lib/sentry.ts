// Only the calls telemetry makes. Lazy-importing `@sentry/react` itself keeps its
// whole namespace, so Session Replay and Feedback would ship in the chunk unused.
// The lazy chunk takes its `sentry-` name (and budget) from this file's name.
export { captureException, getClient, init } from "@sentry/react";
