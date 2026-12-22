import { streamHandle } from "@hono/aws-lambda";
import type { Hono } from "hono";

declare const awslambda: {
  streamifyResponse<H>(handler: H): H;
};

// Hono types its streaming handler like a buffered one, so restate what the
// Lambda runtime really passes.
export type StreamingHandler = (
  event: unknown,
  responseStream: NodeJS.WritableStream,
  context: unknown,
) => Promise<void>;

/**
 * Streams the app's response, then holds the invocation open until every
 * `waitUntil` promise settles. Lambda freezes the process when the handler
 * returns, so anything still pending would stall or be lost.
 */
export function createStreamingHandler(
  buildApp: (waitUntil: (done: Promise<void>) => void) => Hono,
): StreamingHandler {
  const pending = new Set<Promise<void>>();
  const waitUntil = (done: Promise<void>) => {
    pending.add(done);
    const forget = () => pending.delete(done);
    void done.then(forget, forget);
  };
  const respond = streamHandle(
    buildApp(waitUntil),
  ) as unknown as StreamingHandler;

  return awslambda.streamifyResponse<StreamingHandler>(
    async (event, responseStream, context) => {
      try {
        await respond(event, responseStream, context);
      } finally {
        await Promise.allSettled([...pending]);
      }
    },
  );
}
