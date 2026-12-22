import { describe, expect, it } from "vitest";
import {
  canCancelOrder,
  computeSimulatedOrderState,
} from "@/lib/commerce/simulator";

describe("deterministic order lifecycle simulator", () => {
  const placedAt = new Date("2026-12-22T10:00:00.000Z");
  const baseOrder = {
    status: "PLACED" as const,
    placedAt,
    acceptedAt: null,
    preparingAt: null,
    outForDeliveryAt: null,
    deliveredAt: null,
    cancelledAt: null,
  };

  it("progresses through all 5 stages based on elapsed seconds", () => {
    expect(
      computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 5_000)).status,
    ).toBe("PLACED");
    expect(
      computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 16_000)).status,
    ).toBe("ACCEPTED");
    expect(
      computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 35_000)).status,
    ).toBe("PREPARING");
    expect(
      computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 75_000)).status,
    ).toBe("OUT_FOR_DELIVERY");
    expect(
      computeSimulatedOrderState(baseOrder, new Date(placedAt.getTime() + 130_000)).status,
    ).toBe("DELIVERED");
  });

  it("never moves CANCELLED orders forward", () => {
    const cancelled = {
      ...baseOrder,
      status: "CANCELLED" as const,
      cancelledAt: new Date(placedAt.getTime() + 5_000),
    };
    expect(
      computeSimulatedOrderState(cancelled, new Date(placedAt.getTime() + 300_000)).status,
    ).toBe("CANCELLED");
  });

  it("allows cancellation only up to PREPARING", () => {
    expect(canCancelOrder("PLACED")).toBe(true);
    expect(canCancelOrder("ACCEPTED")).toBe(true);
    expect(canCancelOrder("PREPARING")).toBe(true);
    expect(canCancelOrder("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrder("DELIVERED")).toBe(false);
    expect(canCancelOrder("CANCELLED")).toBe(false);
  });
});
