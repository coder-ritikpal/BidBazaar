import { formatDateTime as formatStandardDateTime } from '@/lib/auctionStatus';

export const ADMIN_PRODUCT_CATEGORIES = [
  'Art',
  'Music',
  'Electronics',
  'Books',
  'Fashion',
  'Collectibles',
  'Sports',
  'Home Decor',
  'Jewelry',
  'Antiques',
  'Toys & Models',
  'Wine & Spirits',
  'Automobiles & Motorcycles',
  'Archaeology & Fossils',
  'Asian & Tribal Art',
  'Other',
  'Home',
  'Toys',
  'Beauty',
  'Automotive',
];

export const formatAdminDateTime = (value, options) =>
  formatStandardDateTime(value, options) || '—';

export const getUserDisplay = (userObj, fallbackId, unknownLabel = 'Unknown User') => {
  if (!userObj) {
    return {
      name: fallbackId ? `User ${String(fallbackId).slice(-6)}` : unknownLabel,
      email: fallbackId ? String(fallbackId) : '—',
      isBanned: false,
      id: fallbackId ? String(fallbackId) : null,
    };
  }

  const name =
    `${userObj.fullName?.firstName || ''} ${userObj.fullName?.lastName || ''}`.trim() ||
    unknownLabel;

  return {
    name,
    email: userObj.email || (fallbackId ? String(fallbackId) : '—'),
    isBanned: Boolean(userObj.isBanned),
    id: userObj.id ? String(userObj.id) : fallbackId ? String(fallbackId) : null,
  };
};
