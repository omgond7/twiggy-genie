import {
  CANCELLABLE_STATUSES,
  SIMULATOR_STAGE_SECONDS,
  type OrderStatus,
} from "@/lib/constants";

export interface OrderTimestamps {
  status: OrderStatus;
  placedAt: Date;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
}

export interface ComputedOrderState {
  status: OrderStatus;
  changed: boolean;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  elapsedSeconds: number;
  nextStageInSeconds: number | null;
}

/**
 * Serverless-safe deterministic order status simulator.
 * Computes exact lifecycle status from elapsed wall-clock seconds since placedAt,
 * so orders advance reliably even across serverless cold starts without timers.
 */
export function computeSimulatedOrderState(
  order: OrderTimestamps,
  now: Date = new Date(),
): ComputedOrderState {
  const elapsedSeconds = Math.max(
    0,
    Math.floor((now.getTime() - order.placedAt.getTime()) / 1000),
  );

  // Terminal states never move forward
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    return {
      status: order.status,
      changed: false,
      acceptedAt: order.acceptedAt,
      preparingAt: order.preparingAt,
      outForDeliveryAt: order.outForDeliveryAt,
      deliveredAt: order.deliveredAt,
      cancelledAt: order.cancelledAt,
      elapsedSeconds,
      nextStageInSeconds: null,
    };
  }

  let status: OrderStatus = "PLACED";
  let nextStageInSeconds: number | null =
    Math.max(0, SIMULATOR_STAGE_SECONDS.ACCEPTED - elapsedSeconds);

  const stageTime = (offsetSec: number) =>
    new Date(order.placedAt.getTime() + offsetSec * 1000);

  let acceptedAt = order.acceptedAt;
  let preparingAt = order.preparingAt;
  let outForDeliveryAt = order.outForDeliveryAt;
  let deliveredAt = order.deliveredAt;

  if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.ACCEPTED) {
    status = "ACCEPTED";
    acceptedAt = acceptedAt ?? stageTime(SIMULATOR_STAGE_SECONDS.ACCEPTED);
    nextStageInSeconds = Math.max(0, SIMULATOR_STAGE_SECONDS.PREPARING - elapsedSeconds);
  }
  if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.PREPARING) {
    status = "PREPARING";
    preparingAt = preparingAt ?? stageTime(SIMULATOR_STAGE_SECONDS.PREPARING);
    nextStageInSeconds = Math.max(0, SIMULATOR_STAGE_SECONDS.OUT_FOR_DELIVERY - elapsedSeconds);
  }
  if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.OUT_FOR_DELIVERY) {
    status = "OUT_FOR_DELIVERY";
    outForDeliveryAt = outForDeliveryAt ?? stageTime(SIMULATOR_STAGE_SECONDS.OUT_FOR_DELIVERY);
    nextStageInSeconds = Math.max(0, SIMULATOR_STAGE_SECONDS.DELIVERED - elapsedSeconds);
  }
  if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.DELIVERED) {
    status = "DELIVERED";
    deliveredAt = deliveredAt ?? stageTime(SIMULATOR_STAGE_SECONDS.DELIVERED);
    nextStageInSeconds = null;
  }

  const changed =
    status !== order.status ||
    acceptedAt?.getTime() !== order.acceptedAt?.getTime() ||
    preparingAt?.getTime() !== order.preparingAt?.getTime() ||
    outForDeliveryAt?.getTime() !== order.outForDeliveryAt?.getTime() ||
    deliveredAt?.getTime() !== order.deliveredAt?.getTime();

  return {
    status,
    changed,
    acceptedAt,
    preparingAt,
    outForDeliveryAt,
    deliveredAt,
    cancelledAt: order.cancelledAt,
    elapsedSeconds,
    nextStageInSeconds,
  };
}

export function canCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.includes(status);
}
