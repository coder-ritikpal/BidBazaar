export const ORDER_PAYMENT_WINDOW_DAYS = 7;
export const ORDER_PAYMENT_WINDOW_MS = ORDER_PAYMENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * Returns the Date when an unpaid order becomes eligible for expiration (1 week / 7 days).
 */
export const getOrderPaymentExpiresAt = (from = Date.now()) =>
  new Date(from + ORDER_PAYMENT_WINDOW_MS);

/**
 * Returns the cutoff Date before which legacy unpaid orders without paymentExpiresAt are expired.
 */
export const getOrderPaymentCutoffDate = (from = Date.now()) =>
  new Date(from - ORDER_PAYMENT_WINDOW_MS);
