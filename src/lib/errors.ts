export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "DISH_NOT_FOUND"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "INVALID_QUANTITY"
  | "CROSS_RESTAURANT_CART"
  | "EMPTY_CART"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CONFIRMATION_STALE"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "MIXED_RESTAURANT_CART"
  | "RATE_LIMITED"
  | "ORDER_NOT_FOUND"
  | "CANCEL_NOT_ALLOWED"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
