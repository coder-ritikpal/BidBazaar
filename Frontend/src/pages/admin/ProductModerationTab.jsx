import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Eye,
  Trash2,
  AlertTriangle,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
  Package,
  ShieldAlert,
} from 'lucide-react';
import {
  adminGetProducts,
  adminApproveProduct,
  adminRejectProduct,
  adminRemoveProduct,
} from '@/data/api';
import { formatDateTime as formatStandardDateTime } from '@/lib/auctionStatus';

const PRODUCT_CATEGORIES = [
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

const REJECTION_PRESETS = [
  'Unclear or insufficient product photos',
  'Incomplete or misleading description',
  'Suspected counterfeit or prohibited item',
  'Unrealistic or invalid starting price',
];

const formatRelativeTime = (value) => {
  if (!value) return '—';
  const diffMs = Math.max(0, Date.now() - new Date(value).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

const formatDateTime = (value) => formatStandardDateTime(value) || '—';

const getSellerDisplay = (product) => {
  const seller = product?.seller;
  if (!seller) {
    return {
      name: product?.sellerId ? `User ${String(product.sellerId).slice(-6)}` : 'Unknown Seller',
      email: product?.sellerId ? String(product.sellerId) : '—',
    };
  }
  const name = `${seller.fullName?.firstName || ''} ${seller.fullName?.lastName || ''}`.trim() || 'Unnamed Seller';
  return {
    name,
    email: seller.email || String(product.sellerId),
  };
};

const ProductModerationTab = ({ isDark, cardBg, inputBg, onStatsUpdate }) => {
  const [products, setProducts] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    under_review: 0,
    approved: 0,
    rejected: 0,
    overdue: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Modal states
  const [inspectProduct, setInspectProduct] = useState(null);
  const [inspectImageIdx, setInspectImageIdx] = useState(0);
  const [approveModalProduct, setApproveModalProduct] = useState(null);
  const [rejectModalProduct, setRejectModalProduct] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [removeModalProduct, setRemoveModalProduct] = useState(null);
  const [removeReason, setRemoveReason] = useState('');
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  const fetchProducts = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        const response = await adminGetProducts({
          page,
          limit: 15,
          search: appliedSearch,
          status: statusFilter,
          category: categoryFilter,
        });
        const nextProducts = response.data?.products || [];
        const nextStats = response.data?.stats || {
          total: 0,
          under_review: 0,
          approved: 0,
          rejected: 0,
          overdue: 0,
        };
        setProducts(nextProducts);
        setStats(nextStats);
        setPagination(
          response.data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 },
        );
        if (onStatsUpdate) {
          onStatsUpdate(nextStats);
        }
      } catch (error) {
        toast.error(error.response?.data?.message || 'Failed to load listed products.');
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, statusFilter, categoryFilter, onStatsUpdate],
  );

  useEffect(() => {
    fetchProducts(1);
  }, [fetchProducts]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setStatusFilter('');
    setCategoryFilter('');
  };

  const openInspectModal = (product) => {
    setInspectProduct(product);
    setInspectImageIdx(0);
  };

  const handleConfirmApprove = async () => {
    if (!approveModalProduct) return;
    setSubmittingAction(true);
    try {
      const response = await adminApproveProduct(approveModalProduct._id);
      toast.success(response.data?.message || 'Product approved and published.');
      setApproveModalProduct(null);
      setInspectProduct(null);
      await fetchProducts(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to approve product.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectModalProduct) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      toast.error('Please enter a reason so the seller knows what to fix.');
      return;
    }

    setSubmittingAction(true);
    try {
      const response = await adminRejectProduct(rejectModalProduct._id, trimmed);
      toast.success(response.data?.message || 'Product rejected.');
      setRejectModalProduct(null);
      setRejectReason('');
      setInspectProduct(null);
      await fetchProducts(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to reject product.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmRemove = async (e) => {
    e.preventDefault();
    if (!removeModalProduct) return;
    const trimmed = removeReason.trim();
    if (!permanentDelete && !trimmed) {
      toast.error('Please provide a reason for removing this listing.');
      return;
    }

    setSubmittingAction(true);
    try {
      const response = await adminRemoveProduct(removeModalProduct._id, {
        reason: trimmed || 'Removed by administrator',
        permanent: permanentDelete,
      });
      toast.success(response.data?.message || 'Listing removed.');
      setRemoveModalProduct(null);
      setRemoveReason('');
      setPermanentDelete(false);
      setInspectProduct(null);
      await fetchProducts(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to remove listing.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const getReviewBadge = (product) => {
    if (product.reviewStatus === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
          <CheckCircle2 size={12} />
          Approved
        </span>
      );
    }
    if (product.reviewStatus === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
          <XCircle size={12} />
          Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
        <Clock size={12} />
        Under Review
      </span>
    );
  };

  const getAuctionStateBadge = (product) => {
    if (product.reviewStatus === 'under_review') {
      return (
        <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
          Hidden (Pending)
        </span>
      );
    }
    if (product.reviewStatus === 'rejected') {
      return (
        <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400">
          Hidden (Rejected)
        </span>
      );
    }
    if (product.status === 'live') {
      return (
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
          Live
        </span>
      );
    }
    if (product.status === 'upcoming') {
      return (
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30">
          Upcoming
        </span>
      );
    }
    return (
      <span className={`text-xs px-2 py-0.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-200 text-slate-600'}`}>
        Ended
      </span>
    );
  };

  const getStartScheduleLabel = (product) => {
    if (product.reviewStatus === 'approved') {
      return `Starts: ${formatDateTime(product.startAuctionAt)}`;
    }
    if (product.startOption === 'later' && product.startAuctionAt) {
      return `Scheduled: ${formatDateTime(product.startAuctionAt)}`;
    }
    return 'Starts upon approval';
  };

  const inspectImages = inspectProduct?.images || [];
  const activeInspectImage =
    inspectImages[inspectImageIdx]?.url ||
    inspectImages[inspectImageIdx]?.thumbnailUrl ||
    'https://via.placeholder.com/400x300';

  return (
    <div className="space-y-6">
      {/* Overdue Warning Banner */}
      {stats.overdue > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-400">
            <AlertTriangle size={18} className="shrink-0" />
            <span>
              <strong>{stats.overdue}</strong> listing{stats.overdue > 1 ? 's have' : ' has'} been waiting for review for more than 7 days.
            </span>
          </div>
          {statusFilter !== 'under_review' && (
            <button
              type="button"
              onClick={() => setStatusFilter('under_review')}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors self-start sm:self-auto"
            >
              View Pending Queue
            </button>
          )}
        </div>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Total Listings
          </p>
          <p className="text-2xl font-bold mt-1">{stats.total}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Pending Review
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <p className="text-2xl font-bold text-amber-400">{stats.under_review}</p>
            {stats.overdue > 0 && (
              <span className="text-[11px] font-semibold text-rose-400">
                ({stats.overdue} &gt;7d)
              </span>
            )}
          </div>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Approved
          </p>
          <p className="text-2xl font-bold mt-1 text-emerald-500">{stats.approved}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Rejected
          </p>
          <p className="text-2xl font-bold mt-1 text-rose-500">{stats.rejected}</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <form onSubmit={handleSearchSubmit} className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              size={16}
              className={`absolute left-3 top-1/2 -translate-y-1/2 ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by product title, brand, seller name, or email..."
              className={`w-full pl-9 pr-4 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by review status"
            className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
          >
            <option value="">All Statuses</option>
            <option value="under_review">Under Review (Pending)</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
          >
            <option value="">All Categories</option>
            {PRODUCT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-purple-600 hover:bg-purple-500 text-white transition-colors"
          >
            Search
          </button>

          {(appliedSearch || statusFilter || categoryFilter) && (
            <button
              type="button"
              onClick={handleClearFilters}
              className={`px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
                isDark
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-200 hover:bg-slate-100 text-slate-600'
              }`}
            >
              Clear
            </button>
          )}

          <button
            type="button"
            onClick={() => fetchProducts(pagination.page)}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
            }`}
            title="Refresh listings"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </form>
      </div>

      {/* Products Table */}
      <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className={`border-b text-xs font-semibold uppercase tracking-wider ${
                  isDark
                    ? 'border-slate-800 bg-[#0b0b1a] text-slate-400'
                    : 'border-slate-200 bg-slate-100/70 text-slate-600'
                }`}
              >
                <th className="py-3.5 px-4">Product</th>
                <th className="py-3.5 px-4">Seller</th>
                <th className="py-3.5 px-4">Price & Schedule</th>
                <th className="py-3.5 px-4">Review Status</th>
                <th className="py-3.5 px-4">Auction State</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    Loading product listings...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    No product listings match your current filters.
                  </td>
                </tr>
              ) : (
                products.map((product) => {
                  const seller = getSellerDisplay(product);
                  const thumb =
                    product.images?.[0]?.thumbnailUrl ||
                    product.images?.[0]?.url ||
                    'https://via.placeholder.com/80';

                  return (
                    <tr
                      key={product._id}
                      className={`transition-colors ${
                        isDark ? 'hover:bg-slate-800/35' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={thumb}
                            alt={product.title}
                            className="w-12 h-12 rounded-xl object-cover border border-slate-700/40 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm truncate max-w-52">
                                {product.title}
                              </span>
                              {product.isOverdue && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
                                  Overdue &gt;7d
                                </span>
                              )}
                            </div>
                            <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {product.category} • {product.condition}
                              {product.brand ? ` • ${product.brand}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-sm font-medium">{seller.name}</p>
                        <p className={`text-xs truncate max-w-48 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {seller.email}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-sm font-semibold">Rs. {product.price}</p>
                        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {product.auctionDuration} {product.auctionDurationUnit} •{' '}
                          {product.startOption === 'later' ? 'Scheduled' : 'On approval'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <div>
                          {getReviewBadge(product)}
                          <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Submitted {formatRelativeTime(product.submittedAt || product.createdAt)}
                          </p>
                          {product.reviewStatus === 'rejected' && product.rejectionReason && (
                            <p
                              className="text-[11px] text-rose-400/90 mt-0.5 max-w-48 truncate"
                              title={product.rejectionReason}
                            >
                              {product.rejectionReason}
                            </p>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          {getAuctionStateBadge(product)}
                          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {getStartScheduleLabel(product)}
                          </p>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openInspectModal(product)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              isDark
                                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                            }`}
                            title="Inspect product details"
                          >
                            <Eye size={13} />
                            <span>Inspect</span>
                          </button>

                          {product.reviewStatus !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => setApproveModalProduct(product)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors"
                              title="Approve and publish auction"
                            >
                              <CheckCircle2 size={13} />
                              <span>Approve</span>
                            </button>
                          )}

                          {product.reviewStatus === 'under_review' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectModalProduct(product);
                                setRejectReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors"
                              title="Reject with reason"
                            >
                              <XCircle size={13} />
                              <span>Reject</span>
                            </button>
                          )}

                          {product.reviewStatus === 'approved' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRemoveModalProduct(product);
                                setRemoveReason('');
                                setPermanentDelete(false);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors"
                              title="Take down suspicious listing"
                            >
                              <ShieldAlert size={13} />
                              <span>Remove</span>
                            </button>
                          )}

                          {product.reviewStatus === 'rejected' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRemoveModalProduct(product);
                                setRemoveReason(product.rejectionReason || '');
                                setPermanentDelete(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors"
                              title="Permanently delete rejected listing"
                            >
                              <Trash2 size={13} />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div
          className={`px-4 py-3 border-t flex items-center justify-between text-xs ${
            isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
          }`}
        >
          <span>
            Showing {products.length} of {pagination.total} • Page {pagination.page} of{' '}
            {Math.max(1, pagination.totalPages || 1)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => fetchProducts(pagination.page - 1)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
              }`}
            >
              <ChevronLeft size={14} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={pagination.page >= (pagination.totalPages || 1) || loading}
              onClick={() => fetchProducts(pagination.page + 1)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Inspect Product Modal */}
      {inspectProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-4 mb-5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-purple-500/15 text-purple-400 shrink-0">
                  <Package size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold truncate">{inspectProduct.title}</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Seller: {getSellerDisplay(inspectProduct).name} ({getSellerDisplay(inspectProduct).email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close inspection modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Photos */}
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden border border-slate-700/40 bg-black/20 aspect-4/3">
                  <img
                    src={activeInspectImage}
                    alt={inspectProduct.title}
                    className="w-full h-full object-contain"
                  />
                </div>
                {inspectImages.length > 1 && (
                  <div className="flex gap-2">
                    {inspectImages.map((img, idx) => (
                      <button
                        type="button"
                        key={img.id || idx}
                        onClick={() => setInspectImageIdx(idx)}
                        className={`w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                          idx === inspectImageIdx
                            ? 'border-purple-500'
                            : 'border-transparent opacity-65 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={img.thumbnailUrl || img.url}
                          alt={`Thumb ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Metadata & Specs */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {getReviewBadge(inspectProduct)}
                  {getAuctionStateBadge(inspectProduct)}
                  {inspectProduct.isOverdue && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
                      Waiting &gt; 7 days
                    </span>
                  )}
                </div>

                {inspectProduct.reviewStatus === 'rejected' && inspectProduct.rejectionReason && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                    <strong>Rejection Reason:</strong> {inspectProduct.rejectionReason}
                  </div>
                )}

                <div>
                  <p className={`text-xs font-semibold uppercase tracking-wider mb-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Description
                  </p>
                  <p className={`text-sm whitespace-pre-line ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                    {inspectProduct.description}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Starting Price</span>
                    <span className="font-bold text-sm">Rs. {inspectProduct.price}</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Duration</span>
                    <span className="font-semibold">{inspectProduct.auctionDuration} {inspectProduct.auctionDurationUnit}</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Category</span>
                    <span className="font-semibold">{inspectProduct.category}</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Condition</span>
                    <span className="font-semibold">{inspectProduct.condition}</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Size & Weight</span>
                    <span className="font-semibold">
                      {inspectProduct.size || '—'} {inspectProduct.sizeUnit || ''} • {inspectProduct.weight} {inspectProduct.weightUnit}
                    </span>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${isDark ? 'border-slate-800 bg-[#0b0b1a]' : 'border-slate-200 bg-slate-50'}`}>
                    <span className="opacity-60 block">Color / Material</span>
                    <span className="font-semibold">{inspectProduct.color} • {inspectProduct.material}</span>
                  </div>
                </div>

                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {getStartScheduleLabel(inspectProduct)} • Submitted {formatDateTime(inspectProduct.submittedAt || inspectProduct.createdAt)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 mt-6 pt-4 border-t border-slate-800/60">
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                  isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                }`}
              >
                Close
              </button>

              {inspectProduct.reviewStatus === 'under_review' && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectModalProduct(inspectProduct);
                    setRejectReason('');
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                >
                  Reject with Reason
                </button>
              )}

              {inspectProduct.reviewStatus !== 'approved' && (
                <button
                  type="button"
                  onClick={() => setApproveModalProduct(inspectProduct)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  Approve Listing
                </button>
              )}

              {inspectProduct.reviewStatus === 'approved' && (
                <button
                  type="button"
                  onClick={() => {
                    setRemoveModalProduct(inspectProduct);
                    setRemoveReason('');
                    setPermanentDelete(false);
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                >
                  Remove Suspicious Listing
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Approve Confirmation Modal */}
      {approveModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
                  <CheckCircle2 size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Approve Product Listing</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {approveModalProduct.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApproveModalProduct(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close approve modal"
              >
                <X size={18} />
              </button>
            </div>

            <p className={`text-sm mb-3 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Approving this item will lock seller edits and make its auction visible to buyers on BidBazaar.
            </p>
            <div className={`text-xs rounded-xl border p-3 mb-5 ${isDark ? 'border-slate-800 bg-[#0b0b1a] text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
              <strong>Auction Start:</strong>{' '}
              {approveModalProduct.startOption === 'later' &&
              new Date(approveModalProduct.startAuctionAt).getTime() > Date.now()
                ? `Scheduled for ${formatDateTime(approveModalProduct.startAuctionAt)}`
                : 'Starts live immediately upon approval'}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveModalProduct(null)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                  isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={handleConfirmApprove}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
              >
                {submittingAction ? 'Approving...' : 'Confirm Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/15 text-rose-500">
                  <XCircle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Reject Product Listing</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {rejectModalProduct.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalProduct(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close reject modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="space-y-4">
              <div>
                <p className="text-xs font-semibold mb-2">Quick Reasons</p>
                <div className="flex flex-wrap gap-1.5">
                  {REJECTION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectReason(preset)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        rejectReason === preset
                          ? 'border-purple-500 bg-purple-500/15 text-purple-400'
                          : isDark
                            ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                            : 'border-slate-200 hover:bg-slate-100 text-slate-600'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5" htmlFor="reject-reason-input">
                  Rejection Reason (Required)
                </label>
                <textarea
                  id="reject-reason-input"
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Explain clearly what needs to be fixed..."
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                />
                <p className={`text-xs mt-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  The listing stays hidden from buyers. The seller will see this reason and can edit and resubmit for review.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectModalProduct(null)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                    isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
                >
                  {submittingAction ? 'Rejecting...' : 'Confirm Reject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Force Remove / Takedown Modal */}
      {removeModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/15 text-rose-500">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {permanentDelete ? 'Permanently Delete Listing' : 'Remove Listing from Marketplace'}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {removeModalProduct.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRemoveModalProduct(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close remove modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmRemove} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5" htmlFor="remove-reason-input">
                  Moderation Reason {permanentDelete ? '(Optional)' : '(Required)'}
                </label>
                <input
                  id="remove-reason-input"
                  type="text"
                  value={removeReason}
                  onChange={(e) => setRemoveReason(e.target.value)}
                  placeholder="e.g., Counterfeit item or policy violation"
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={permanentDelete}
                  onChange={(e) => setPermanentDelete(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600"
                />
                <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>
                  Permanently delete product &amp; photos (if unchecked, the live auction is cancelled and the seller sees the reason and can edit &amp; resubmit).
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRemoveModalProduct(null)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                    isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
                >
                  {submittingAction
                    ? 'Processing...'
                    : permanentDelete
                      ? 'Confirm Delete'
                      : 'Confirm Remove'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductModerationTab;
