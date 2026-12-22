import { authenticateRequest } from "@/lib/auth";
import { trackOrder } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * G3: Live order tracking pushed over Server-Sent Events (SSE).
 * Safely compatible with serverless by streaming short polling ticks against
 * the deterministic timestamp-driven status simulator.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await authenticateRequest(req);
    const { id } = await context.params;

    // Validate ownership immediately before opening SSE stream
    const initial = await trackOrder(user, id);

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        };

        send("order", initial);

        if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
          controller.close();
          return;
        }

        let lastStatus = initial.status;
        let ticks = 0;
        const maxTicks = 24; // ~48s per connection; client reconnects automatically if still active

        const interval = setInterval(async () => {
          ticks += 1;
          try {
            const latest = await trackOrder(user, id);
            if (latest.status !== lastStatus || ticks % 2 === 0) {
              lastStatus = latest.status;
              send("order", latest);
            }
            if (
              latest.status === "DELIVERED" ||
              latest.status === "CANCELLED" ||
              ticks >= maxTicks
            ) {
              clearInterval(interval);
              controller.close();
            }
          } catch {
            clearInterval(interval);
            controller.close();
          }
        }, 2000);

        req.signal.addEventListener("abort", () => {
          clearInterval(interval);
          try {
            controller.close();
          } catch {
            // already closed
          }
        });
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
