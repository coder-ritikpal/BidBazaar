import config from "../config/config.js";

export const MIN_AUCTION_DURATION_MS = (config.MIN_AUCTION_DURATION_MINUTES || 5) * 60 * 1000;
export const OVERDUE_REVIEW_MS = 7 * 24 * 60 * 60 * 1000;
const PENDING_PLACEHOLDER_LEAD_MS = 60 * 1000;

export const toDurationMs = (duration, unit = "days") => {
  const parsedDuration = Number(duration || 0);
  switch (unit) {
    case "minutes":
      return parsedDuration * 60 * 1000;
    case "hours":
      return parsedDuration * 60 * 60 * 1000;
    default: // days
      return parsedDuration * 24 * 60 * 60 * 1000;
  }
};

export const getAuctionEndTime = (product) => {
  const durationInMs = toDurationMs(product.auctionDuration, product.auctionDurationUnit);
  return new Date(new Date(product.startAuctionAt).getTime() + durationInMs);
};

export const getAuctionStatus = (product, now = Date.now()) => {
  if (product.cancelledAt) return "cancelled";
  if (product.reviewStatus === "rejected") return "rejected";
  if (product.reviewStatus !== "approved") return "under_review";

  const startAuctionAtTime = new Date(product.startAuctionAt).getTime();
  const endAuctionAtTime = getAuctionEndTime(product).getTime();

  if (now >= endAuctionAtTime) return "ended";
  if (now >= startAuctionAtTime) return "live";
  return "upcoming";
};

export const toProductResponse = (product, now = Date.now()) => {
  const productObject = product.toObject ? product.toObject() : product;
  const reviewStatus = productObject.reviewStatus || "under_review";
  const submittedAtTime = new Date(
    productObject.submittedAt || productObject.createdAt || now,
  ).getTime();

  return {
    ...productObject,
    reviewStatus,
    canEdit:
      !productObject.cancelledAt &&
      (reviewStatus === "under_review" || reviewStatus === "rejected"),
    isOverdue:
      reviewStatus === "under_review" &&
      now - submittedAtTime >= OVERDUE_REVIEW_MS,
    status: getAuctionStatus(productObject, now),
    endAuctionAt: getAuctionEndTime(productObject),
  };
};

export const resolveReviewTimeline = ({ startOption, startAuctionAt: requestedStart }) => {
  const placeholderStart = new Date(Date.now() + PENDING_PLACEHOLDER_LEAD_MS);

  if (startOption === "later" && requestedStart) {
    const requestedDate = new Date(requestedStart);
    const reviewEndsAt = new Date(
      Math.min(requestedDate.getTime(), placeholderStart.getTime()),
    );
    return { reviewEndsAt, startAuctionAt: requestedDate };
  }

  return { reviewEndsAt: placeholderStart, startAuctionAt: placeholderStart };
};

