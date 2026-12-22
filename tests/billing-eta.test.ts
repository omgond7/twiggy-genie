import { describe, expect, it } from "vitest";
import { calculateBill, computeCartHash } from "@/lib/commerce/billing";
import { estimateDeliveryEtaMinutes, haversineKm } from "@/lib/geo";

describe("billing & cart hash", () => {
  it("charges ₹29 delivery below ₹199 subtotal and waives it at ≥ ₹199", () => {
    const small = calculateBill([{ dishId: "D0001", quantity: 1, unitPrice: 100 }]);
    expect(small.deliveryFee).toBe(29);
    expect(small.tax).toBe(5);
    expect(small.total).toBe(134);
    expect(small.freeDeliveryApplied).toBe(false);

    const free = calculateBill([{ dishId: "D0001", quantity: 1, unitPrice: 200 }]);
    expect(free.deliveryFee).toBe(0);
    expect(free.tax).toBe(10);
    expect(free.total).toBe(210);
    expect(free.freeDeliveryApplied).toBe(true);
  });

  it("requires high-value acknowledgement above ₹2,000", () => {
    const bulk = calculateBill([{ dishId: "D0001", quantity: 10, unitPrice: 250 }]);
    expect(bulk.subtotal).toBe(2500);
    expect(bulk.total).toBe(2625);
    expect(bulk.requiresHighValueAck).toBe(true);
  });

  it("produces order-independent deterministic SHA-256 cart hashes that change on any mutation", () => {
    const h1 = computeCartHash("R001", [
      { dishId: "D0001", quantity: 2, unitPrice: 100 },
      { dishId: "D0002", quantity: 1, unitPrice: 200 },
    ]);
    const h2 = computeCartHash("R001", [
      { dishId: "D0002", quantity: 1, unitPrice: 200 },
      { dishId: "D0001", quantity: 2, unitPrice: 100 },
    ]);
    const hQtyChanged = computeCartHash("R001", [
      { dishId: "D0001", quantity: 3, unitPrice: 100 },
      { dishId: "D0002", quantity: 1, unitPrice: 200 },
    ]);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hQtyChanged);
  });
});

describe("geo & ETA calculation", () => {
  it("computes realistic Haversine distance and ETA = prep + travel", () => {
    const dist = haversineKm(12.96801, 77.5871, 13.04221, 77.61355);
    expect(dist).toBeGreaterThan(7);
    expect(dist).toBeLessThan(10);

    const eta = estimateDeliveryEtaMinutes(10, 12.96801, 77.5871, 13.04221, 77.61355);
    expect(eta.eta_minutes).toBe(eta.prep_minutes + eta.travel_minutes);
    expect(eta.eta_minutes).toBeGreaterThan(15);
  });
});
