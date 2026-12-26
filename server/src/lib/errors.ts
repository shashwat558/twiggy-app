export type CommerceErrorCode =
  | "not_found"
  | "invalid_input"
  | "unauthorized"
  | "restaurant_closed"
  | "blocked_by_guardrail"
  | "cart_has_other_restaurant"
  | "cart_empty"
  | "invalid_confirmation"
  | "confirmation_expired"
  | "confirmation_used"
  | "cart_changed"
  | "high_value_ack_required"
  | "cannot_cancel"
  | "conflict";

const httpStatus: Record<CommerceErrorCode, number> = {
  not_found: 404,
  invalid_input: 400,
  unauthorized: 401,
  restaurant_closed: 409,
  blocked_by_guardrail: 422,
  cart_has_other_restaurant: 409,
  cart_empty: 409,
  invalid_confirmation: 403,
  confirmation_expired: 410,
  confirmation_used: 409,
  cart_changed: 409,
  high_value_ack_required: 428,
  cannot_cancel: 409,
  conflict: 409,
};

export class CommerceError extends Error {
  constructor(
    public code: CommerceErrorCode,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }

  get status() {
    return httpStatus[this.code];
  }

  toJSON() {
    return { error: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) };
  }
}
