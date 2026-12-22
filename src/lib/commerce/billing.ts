import { createHash } from "crypto";
import {
  FLAT_DELIVERY_FEE_INR,
  FREE_DELIVERY_THRESHOLD_INR,
  HIGH_VALUE_THRESHOLD_INR,
  TAX_RATE,
} from "@/lib/constants";

export interface BillLineItem {
  dishId: string;
  quantity: number;
  unitPrice: number;
}

export interface BillBreakdown {
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  freeDeliveryApplied: boolean;
  requiresHighValueAck: boolean;
  highValueThreshold: number;
}

export function calculateBill(items: readonly BillLineItem[]): BillBreakdown {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const freeDeliveryApplied = subtotal === 0 || subtotal >= FREE_DELIVERY_THRESHOLD_INR;
  const deliveryFee = freeDeliveryApplied ? 0 : FLAT_DELIVERY_FEE_INR;
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + tax;
  return {
    subtotal,
    deliveryFee,
    tax,
    total,
    freeDeliveryApplied,
    requiresHighValueAck: total > HIGH_VALUE_THRESHOLD_INR,
    highValueThreshold: HIGH_VALUE_THRESHOLD_INR,
  };
}

/**
 * Computes a deterministic SHA-256 hash of the cart state.
 * Any change to restaurant, dish list, quantity, or unit price invalidates
 * a previously issued confirmation_id (prevents TOCTOU tampering).
 */
export function computeCartHash(
  restaurantId: string,
  items: readonly BillLineItem[],
): string {
  const canonicalItems = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPrice}`)
    .join("|");
  return createHash("sha256")
    .update(`${restaurantId}#${canonicalItems}`)
    .digest("hex");
}
