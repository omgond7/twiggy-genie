import { getGroupOrderSummary } from "@/lib/commerce/groups";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Live SSE stream pushing group order updates whenever friends join or edit items.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const initial = await getGroupOrderSummary(code);

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
          } catch {
            // closed
          }
        };

        send("group", initial);
        let lastStamp = `${initial.updated_at}:${initial.item_count}:${initial.member_count}`;
        let ticks = 0;

        const interval = setInterval(async () => {
          ticks += 1;
          try {
            const latest = await getGroupOrderSummary(code);
            const stamp = `${latest.updated_at}:${latest.item_count}:${latest.member_count}`;
            if (stamp !== lastStamp) {
              lastStamp = stamp;
              send("group", latest);
            }
            if (ticks >= 25 || latest.status === "CHECKED_OUT" || latest.status === "CANCELLED") {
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
