import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Search,
  RefreshCw,
  Gavel,
  Eye,
  Ban,
  CheckCircle2,
  ExternalLink,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
  Users,
  ShieldAlert,
  RotateCcw,
} from 'lucide-react';
import {
  adminGetAuctions,
  adminGetAuctionBids,
  adminCancelAuction,
  adminRetryUnresolvedOrders,
  adminToggleUserBan,
} from '@/data/api';
import {
  ADMIN_PRODUCT_CATEGORIES,
  formatAdminDateTime,
  getUserDisplay,
} from './adminUtils';

const CANCEL_PRESETS = [
  'Shill bidding or suspicious bid activity detected',
  'Counterfeit or prohibited item reported',
  'Listing violates marketplace pricing or policy rules',
  'Technical issue or duplicate auction',
];

const getStatusBadgeClasses = (status) => {
  if (status === 'live') {
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  }
  if (status === 'upcoming') {
    return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
  }
  if (status === 'cancelled') {
    return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  }
  return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
};

const getStatusLabel = (status) => {
  if (status === 'live') return 'Live';
  if (status === 'upcoming') return 'Upcoming';
  if (status === 'cancelled') return 'Cancelled';
  return 'Ended';
};

const AuctionControlTab = ({
  isDark,
  cardBg,
  inputBg,
  currentAdminId,
  onStatsUpdate,
  onUserStatusChange,
}) => {
  const [auctions, setAuctions] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    live: 0,
    upcoming: 0,
    ended: 0,
    cancelled: 0,
    unresolvedOrders: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Bid Inspector state
  const [inspectAuction, setInspectAuction] = useState(null);
  const [inspectBids, setInspectBids] = useState([]);
  const [inspectBidderSummary, setInspectBidderSummary] = useState([]);
  const [inspectPagination, setInspectPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });
  const [loadingBids, setLoadingBids] = useState(false);

  // Action modal state
  const [cancelModalAuction, setCancelModalAuction] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [allowResubmit, setAllowResubmit] = useState(false);
  const [banTargetBidder, setBanTargetBidder] = useState(null);
  const [banReason, setBanReason] = useState('');
  const [retryingOrders, setRetryingOrders] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  const fetchAuctions = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        const response = await adminGetAuctions({
          page,
          limit: 15,
          search: appliedSearch,
          status: statusFilter,
          category: categoryFilter,
        });
        const nextAuctions = response.data?.auctions || [];
        const nextStats = response.data?.stats || {
          total: 0,
          live: 0,
          upcoming: 0,
          ended: 0,
          cancelled: 0,
          unresolvedOrders: 0,
        };
        setAuctions(nextAuctions);
        setStats(nextStats);
        setPagination(
          response.data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 },
        );
        if (onStatsUpdate) {
          onStatsUpdate(nextStats);
        }
      } catch (error) {
        toast.error(error.response?.data?.message || 'Failed to load auctions.');
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, statusFilter, categoryFilter, onStatsUpdate],
  );

  useEffect(() => {
    fetchAuctions(1);
  }, [fetchAuctions]);

  const loadBidInspector = useCallback(async (auctionId, page = 1) => {
    setLoadingBids(true);
    try {
      const response = await adminGetAuctionBids(auctionId, { page, limit: 50 });
      setInspectAuction(response.data?.auction || null);
      setInspectBids(response.data?.bids || []);
      setInspectBidderSummary(response.data?.bidderSummary || []);
      setInspectPagination(
        response.data?.pagination || { page, limit: 50, total: 0, totalPages: 1 },
      );
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to load unmasked bid history.');
    } finally {
      setLoadingBids(false);
    }
  }, []);

  const openInspectorModal = (auction) => {
    setInspectAuction(auction);
    setInspectBids([]);
    setInspectBidderSummary([]);
    loadBidInspector(auction._id, 1);
  };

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

  const handleConfirmForceCancel = async (e) => {
    e.preventDefault();
    if (!cancelModalAuction) return;
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      toast.error('Please enter a cancellation reason.');
      return;
    }

    setSubmittingAction(true);
    try {
      const response = await adminCancelAuction(cancelModalAuction._id, trimmed, allowResubmit);
      toast.success(response.data?.message || 'Auction force-cancelled.');
      const cancelledId = cancelModalAuction._id;
      setCancelModalAuction(null);
      setCancelReason('');
      setAllowResubmit(false);
      await fetchAuctions(pagination.page);
      if (inspectAuction && String(inspectAuction._id) === String(cancelledId)) {
        await loadBidInspector(cancelledId, inspectPagination.page);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to cancel auction.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmBidderBanToggle = async (e) => {
    e.preventDefault();
    if (!banTargetBidder?.id) return;

    const nextBanState = !banTargetBidder.isBanned;
    setSubmittingAction(true);
    try {
      const response = await adminToggleUserBan(banTargetBidder.id, {
        isBanned: nextBanState,
        reason: nextBanState ? banReason.trim() : undefined,
      });
      toast.success(response.data?.message || 'User status updated.');
      setBanTargetBidder(null);
      setBanReason('');
      if (inspectAuction?._id) {
        await loadBidInspector(inspectAuction._id, inspectPagination.page);
      }
      await fetchAuctions(pagination.page);
      if (onUserStatusChange) {
        onUserStatusChange();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update account status.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRetryUnresolved = async () => {
    setRetryingOrders(true);
    try {
      const response = await adminRetryUnresolvedOrders();
      toast.success(response.data?.message || 'Triggered order creation retry.');
      await fetchAuctions(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to retry unresolved orders.');
    } finally {
      setRetryingOrders(false);
    }
  };

  const inspectSeller = inspectAuction
    ? getUserDisplay(inspectAuction.seller, inspectAuction.sellerId, 'Unknown Seller')
    : null;
  const inspectWinner = inspectAuction?.winnerId
    ? getUserDisplay(inspectAuction.winner, inspectAuction.winnerId, 'Winner')
    : null;

  return (
    <div className="space-y-6">
      {/* Lifecycle Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Total Auctions
          </p>
          <p className="text-2xl font-bold mt-1">{stats.total}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Live Now
          </p>
          <p className="text-2xl font-bold mt-1 text-emerald-500">{stats.live}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Upcoming
          </p>
          <p className="text-2xl font-bold mt-1 text-blue-400">{stats.upcoming}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Ended
          </p>
          <p className="text-2xl font-bold mt-1">{stats.ended}</p>
        </div>
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Cancelled
          </p>
          <p className="text-2xl font-bold mt-1 text-rose-500">{stats.cancelled}</p>
        </div>
      </div>

      {/* Unresolved Orders Operational Alert */}
      {stats.unresolvedOrders > 0 && (
        <div
          className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <div className="flex items-center gap-2.5 text-sm">
            <AlertTriangle size={18} className="shrink-0 text-amber-500" />
            <span>
              <strong>{stats.unresolvedOrders}</strong> ended won auction
              {stats.unresolvedOrders > 1 ? 's are' : ' is'} waiting for automatic order creation.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter('unresolved')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isDark
                  ? 'border-amber-500/40 hover:bg-amber-500/20 text-amber-200'
                  : 'border-amber-300 hover:bg-amber-100 text-amber-900'
              }`}
            >
              View Unresolved
            </button>
            <button
              type="button"
              disabled={retryingOrders}
              onClick={handleRetryUnresolved}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50"
            >
              <RotateCcw size={13} className={retryingOrders ? 'animate-spin' : ''} />
              <span>{retryingOrders ? 'Retrying...' : 'Retry Order Creation'}</span>
            </button>
          </div>
        </div>
      )}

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
              placeholder="Search by title, brand, auction ID, seller, or bidder..."
              className={`w-full pl-9 pr-4 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by auction status"
            className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
          >
            <option value="">All Auctions</option>
            <option value="live">Live Now</option>
            <option value="upcoming">Upcoming</option>
            <option value="ended">Ended</option>
            <option value="cancelled">Cancelled</option>
            <option value="unresolved">Unresolved Orders</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
          >
            <option value="">All Categories</option>
            {ADMIN_PRODUCT_CATEGORIES.map((category) => (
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
            onClick={() => fetchAuctions(pagination.page)}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
            }`}
            title="Refresh auctions"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </form>
      </div>

      {/* Auctions Table */}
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
                <th className="py-3.5 px-4">Auction</th>
                <th className="py-3.5 px-4">Seller</th>
                <th className="py-3.5 px-4">Bids & Price</th>
                <th className="py-3.5 px-4">Schedule</th>
                <th className="py-3.5 px-4">Status & Outcome</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    Loading auctions...
                  </td>
                </tr>
              ) : auctions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    No auctions match your current filters.
                  </td>
                </tr>
              ) : (
                auctions.map((auction) => {
                  const seller = getUserDisplay(auction.seller, auction.sellerId, 'Unknown Seller');
                  const winner = auction.winnerId
                    ? getUserDisplay(auction.winner, auction.winnerId, 'Winner')
                    : null;
                  const thumb =
                    auction.images?.[0]?.thumbnailUrl ||
                    auction.images?.[0]?.url ||
                    'https://via.placeholder.com/80';
                  const canForceCancel =
                    auction.status === 'live' || auction.status === 'upcoming';

                  return (
                    <tr
                      key={auction._id}
                      className={`transition-colors ${
                        isDark ? 'hover:bg-slate-800/35' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={thumb}
                            alt={auction.title}
                            className="w-12 h-12 rounded-xl object-cover border border-slate-700/40 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-sm truncate max-w-52">
                              {auction.title}
                            </p>
                            <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {auction.category}
                              {auction.brand ? ` • ${auction.brand}` : ''}
                            </p>
                            <p className={`text-[11px] font-mono ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                              #{String(auction._id).slice(-8)}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-sm font-medium">{seller.name}</p>
                        <p className={`text-xs truncate max-w-44 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {seller.email}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-sm font-bold text-purple-400">
                          Rs.{auction.currentPrice ?? auction.startingPrice}
                        </p>
                        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Start: Rs.{auction.startingPrice}
                        </p>
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {auction.totalBids || 0} bids • {auction.uniqueBidderCount || 0} bidder
                          {(auction.uniqueBidderCount || 0) === 1 ? '' : 's'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-xs">
                          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Start: </span>
                          {formatAdminDateTime(auction.startAuctionAt)}
                        </p>
                        <p className="text-xs mt-1">
                          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>End: </span>
                          {formatAdminDateTime(auction.endAuctionAt)}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border ${getStatusBadgeClasses(
                            auction.status,
                          )}`}
                        >
                          {getStatusLabel(auction.status)}
                        </span>

                        {auction.status === 'cancelled' && auction.cancelReason && (
                          <p
                            className="text-[11px] text-rose-400 mt-1 max-w-48 truncate"
                            title={auction.cancelReason}
                          >
                            {auction.cancelReason}
                          </p>
                        )}

                        {auction.status === 'ended' && (
                          <div className="mt-1 space-y-0.5">
                            {winner ? (
                              <>
                                <p className="text-[11px] font-medium truncate max-w-48" title={winner.email}>
                                  Winner: {winner.name}
                                </p>
                                <span
                                  className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                    auction.orderCreatedAt
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-amber-500/15 text-amber-400'
                                  }`}
                                >
                                  {auction.orderCreatedAt ? 'Order Created' : 'Order Pending'}
                                </span>
                              </>
                            ) : (
                              <p className={`text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                Ended without bids
                              </p>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openInspectorModal(auction)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              isDark
                                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                            }`}
                            title="Inspect unmasked bidder identities and bid timeline"
                          >
                            <Eye size={13} />
                            <span>Inspect Bids</span>
                          </button>

                          <Link
                            to={`/auction/${auction._id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              isDark
                                ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                                : 'border-slate-200 hover:bg-slate-100 text-slate-600'
                            }`}
                            title="Open auction page in new tab"
                          >
                            <ExternalLink size={13} />
                          </Link>

                          {canForceCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelModalAuction(auction);
                                setCancelReason('');
                                setAllowResubmit(false);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-colors"
                              title="Force-cancel auction"
                            >
                              <Ban size={13} />
                              <span>Cancel</span>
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
            Page {pagination.page} of {Math.max(1, pagination.totalPages || 1)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => fetchAuctions(pagination.page - 1)}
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
              onClick={() => fetchAuctions(pagination.page + 1)}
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

      {/* Unmasked Bid Inspector Modal */}
      {inspectAuction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-700/40">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Gavel size={18} className="text-purple-400 shrink-0" />
                  <h3 className="text-lg font-bold truncate">
                    Bid Inspector — {inspectAuction.title}
                  </h3>
                  <span
                    className={`inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClasses(
                      inspectAuction.status,
                    )}`}
                  >
                    {getStatusLabel(inspectAuction.status)}
                  </span>
                </div>
                <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  ID: <span className="font-mono">{inspectAuction._id}</span> • Seller:{' '}
                  <strong>{inspectSeller?.name}</strong> ({inspectSeller?.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectAuction(null)}
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
                aria-label="Close bid inspector modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Auction Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Starting Price</p>
                <p className="text-base font-bold mt-0.5">Rs.{inspectAuction.startingPrice}</p>
              </div>
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Current / Final Bid</p>
                <p className="text-base font-bold text-purple-400 mt-0.5">
                  Rs.{inspectAuction.currentPrice ?? inspectAuction.startingPrice}
                </p>
              </div>
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Total Bids</p>
                <p className="text-base font-bold mt-0.5">{inspectPagination.total || inspectAuction.totalBids || 0}</p>
              </div>
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Unique Bidders</p>
                <p className="text-base font-bold mt-0.5">{inspectBidderSummary.length}</p>
              </div>
            </div>

            {inspectAuction.status === 'cancelled' && inspectAuction.cancelReason && (
              <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                <strong>Cancellation Reason:</strong> {inspectAuction.cancelReason}
              </div>
            )}

            {inspectWinner && (
              <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                <strong>Auction Winner:</strong> {inspectWinner.name} ({inspectWinner.email})
              </div>
            )}

            {loadingBids ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading unmasked bid history...
              </div>
            ) : inspectBids.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No bids have been placed on this auction.
              </div>
            ) : (
              <div className="space-y-6">
                {/* Per-Bidder Breakdown */}
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider mb-2.5 flex items-center gap-1.5 opacity-80">
                    <Users size={14} className="text-cyan-400" />
                    Unmasked Bidder Activity Summary ({inspectBidderSummary.length})
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-700/40">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className={isDark ? 'bg-[#0b0b1a] text-slate-400 border-b border-slate-800' : 'bg-slate-100 text-slate-600 border-b border-slate-200'}>
                          <th className="py-2.5 px-3">Bidder (Unmasked)</th>
                          <th className="py-2.5 px-3">Public Mask</th>
                          <th className="py-2.5 px-3">Bids Placed</th>
                          <th className="py-2.5 px-3">Highest Bid</th>
                          <th className="py-2.5 px-3">Account</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
                        {inspectBidderSummary.map((entry) => {
                          const bidder = getUserDisplay(entry.bidder, entry.bidderId, 'Bidder');
                          const isSelf = String(bidder.id) === String(currentAdminId);
                          return (
                            <tr key={entry.bidderId}>
                              <td className="py-2.5 px-3">
                                <p className="font-semibold">{bidder.name}</p>
                                <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>{bidder.email}</p>
                                <p className="font-mono text-[10px] opacity-60">{entry.bidderId}</p>
                              </td>
                              <td className="py-2.5 px-3 font-mono">{entry.bidderLabel}</td>
                              <td className="py-2.5 px-3 font-semibold">{entry.bidCount}</td>
                              <td className="py-2.5 px-3 font-bold text-purple-400">Rs.{entry.highestAmount}</td>
                              <td className="py-2.5 px-3">
                                {bidder.isBanned ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
                                    <Ban size={11} />
                                    Suspended
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 font-semibold">
                                    <CheckCircle2 size={11} />
                                    Active
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  disabled={isSelf}
                                  onClick={() => {
                                    setBanTargetBidder(bidder);
                                    setBanReason(
                                      bidder.isBanned
                                        ? ''
                                        : `Suspicious bidding on auction "${inspectAuction.title}"`,
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium border disabled:opacity-40 disabled:cursor-not-allowed ${
                                    bidder.isBanned
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20'
                                      : 'border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                                  }`}
                                >
                                  {bidder.isBanned ? 'Restore' : 'Suspend'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Chronological Timeline */}
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider mb-2.5 opacity-80">
                    Unmasked Bid Timeline ({inspectPagination.total})
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-700/40">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className={isDark ? 'bg-[#0b0b1a] text-slate-400 border-b border-slate-800' : 'bg-slate-100 text-slate-600 border-b border-slate-200'}>
                          <th className="py-2.5 px-3">Amount</th>
                          <th className="py-2.5 px-3">Bidder (Unmasked)</th>
                          <th className="py-2.5 px-3">Public Mask</th>
                          <th className="py-2.5 px-3">Placed At</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
                        {inspectBids.map((bid, index) => {
                          const bidder = getUserDisplay(bid.bidder, bid.bidderId, 'Bidder');
                          const isHighest = inspectPagination.page === 1 && index === 0;
                          return (
                            <tr key={bid._id}>
                              <td className="py-2.5 px-3">
                                <span className="font-bold text-purple-400">Rs.{bid.amount}</span>
                                {isHighest && (
                                  <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                    Highest
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="font-medium">
                                  {bidder.name}
                                  {bidder.isBanned && (
                                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400">
                                      Suspended
                                    </span>
                                  )}
                                </p>
                                <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>{bidder.email}</p>
                              </td>
                              <td className="py-2.5 px-3 font-mono">{bid.bidderLabel}</td>
                              <td className="py-2.5 px-3">
                                {formatAdminDateTime(bid.createdAt, { includeSeconds: true })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {inspectPagination.totalPages > 1 && (
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span>
                        Page {inspectPagination.page} of {inspectPagination.totalPages}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={inspectPagination.page <= 1 || loadingBids}
                          onClick={() =>
                            loadBidInspector(inspectAuction._id, inspectPagination.page - 1)
                          }
                          className={`px-2.5 py-1 rounded-lg border disabled:opacity-40 ${
                            isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={
                            inspectPagination.page >= inspectPagination.totalPages || loadingBids
                          }
                          onClick={() =>
                            loadBidInspector(inspectAuction._id, inspectPagination.page + 1)
                          }
                          className={`px-2.5 py-1 rounded-lg border disabled:opacity-40 ${
                            isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-slate-700/40 flex flex-wrap justify-between items-center gap-2">
              <div className="flex gap-2">
                {(inspectAuction.status === 'live' || inspectAuction.status === 'upcoming') && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelModalAuction(inspectAuction);
                      setCancelReason('');
                      setAllowResubmit(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                  >
                    <Ban size={14} />
                    <span>Force-Cancel Auction</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectAuction(null)}
                className={`px-4 py-2 rounded-xl text-xs font-medium border ${
                  isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                }`}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Force-Cancel Auction Modal */}
      {cancelModalAuction && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/15 text-rose-500">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Force-Cancel Auction</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {cancelModalAuction.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalAuction(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close cancel modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmForceCancel} className="space-y-4">
              <div>
                <p className="text-xs font-semibold mb-2">Quick Reasons</p>
                <div className="flex flex-wrap gap-1.5">
                  {CANCEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        cancelReason === preset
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
                <label className="block text-xs font-semibold mb-1.5" htmlFor="cancel-auction-reason">
                  Cancellation Reason (Required)
                </label>
                <textarea
                  id="cancel-auction-reason"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Explain why this auction is being cancelled..."
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowResubmit}
                  onChange={(e) => setAllowResubmit(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600"
                />
                <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>
                  Allow seller to edit &amp; resubmit for review (preserves this cancelled auction record and returns the product draft to Rejected so the seller can modify and submit a new auction).
                </span>
              </label>

              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {allowResubmit
                  ? 'Bidding stops immediately, viewers receive a live WebSocket cancellation notice, and the seller can edit & resubmit for fresh approval.'
                  : 'Bidding stops immediately, viewers receive a live WebSocket cancellation notice, and the seller’s listing is locked as Cancelled.'}
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCancelModalAuction(null)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                    isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
                >
                  {submittingAction ? 'Cancelling...' : 'Confirm Force Cancel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suspend / Restore Bidder Confirmation Modal */}
      {banTargetBidder && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    banTargetBidder.isBanned
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {banTargetBidder.isBanned ? 'Restore Bidder Account' : 'Suspend Bidder Account'}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {banTargetBidder.name} ({banTargetBidder.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBanTargetBidder(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close bidder moderation modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmBidderBanToggle} className="space-y-4">
              {banTargetBidder.isBanned ? (
                <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Restoring this account will re-enable login, listing, and bidding access.
                </p>
              ) : (
                <div>
                  <label className="block text-xs font-semibold mb-1.5" htmlFor="bidder-ban-reason">
                    Suspension Reason
                  </label>
                  <input
                    id="bidder-ban-reason"
                    type="text"
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="e.g., Coordinated shill bidding"
                    className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBanTargetBidder(null)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                    isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${
                    banTargetBidder.isBanned
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {submittingAction
                    ? 'Saving...'
                    : banTargetBidder.isBanned
                      ? 'Confirm Restore'
                      : 'Confirm Suspend'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuctionControlTab;
