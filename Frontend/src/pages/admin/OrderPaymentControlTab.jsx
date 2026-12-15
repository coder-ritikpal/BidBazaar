import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Search,
  RefreshCw,
  ShoppingBag,
  CreditCard,
  Eye,
  Ban,
  CheckCircle2,
  ExternalLink,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
  Mail,
  RotateCcw,
  Truck,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import {
  adminGetOrders,
  adminCancelOrder,
  adminRemindSellerToShip,
  adminReconcileOrderPayment,
  adminToggleUserBan,
} from '@/data/api';
import { formatAdminDateTime, getUserDisplay } from './adminUtils';

const ORDER_CANCEL_PRESETS = [
  'Buyer failed to complete payment after repeated extension',
  'Duplicate or orphaned unpaid order record',
  'Mutual buyer-seller cancellation prior to payment',
  'Account suspended before checkout completed',
];

const REMINDER_NOTE_PRESETS = [
  'Payment was completed more than 48 hours ago. Please ship and enter tracking details urgently.',
  'Buyer is awaiting dispatch confirmation. Please update shipping details in Listed Items -> Sold today.',
  'Final shipping notice before seller account review.',
];

const getOrderStatusBadgeClasses = (status) => {
  if (status === 'paid') return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  if (status === 'shipped') return 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30';
  if (status === 'delivered') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  if (status === 'pending_payment') return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
  if (status === 'cancelled_unpaid') return 'bg-orange-500/15 text-orange-400 border-orange-500/30';
  return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
};

const getOrderStatusLabel = (status) => {
  if (status === 'pending_payment') return 'Pending Payment';
  if (status === 'cancelled_unpaid') return 'Expired Unpaid';
  if (status === 'paid') return 'Paid (To Ship)';
  if (status === 'shipped') return 'Shipped';
  if (status === 'delivered') return 'Delivered';
  if (status === 'cancelled') return 'Cancelled';
  return status || 'Unknown';
};

const getPaymentBadgeClasses = (paymentStatus) => {
  if (paymentStatus === 'captured') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  if (paymentStatus === 'created') return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
  if (paymentStatus === 'failed') return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
};

const getPaymentStatusLabel = (paymentStatus) => {
  if (paymentStatus === 'captured') return 'Captured';
  if (paymentStatus === 'created') return 'Intent Created';
  if (paymentStatus === 'failed') return 'Failed';
  return 'No Checkout';
};

const DEFAULT_ORDER_STATS = {
  total: 0,
  pending_payment: 0,
  cancelled_unpaid: 0,
  paid: 0,
  shipped: 0,
  delivered: 0,
  cancelled: 0,
  overdueShipment: 0,
  paymentMismatches: 0,
};

const OrderPaymentControlTab = ({
  isDark,
  cardBg,
  inputBg,
  currentAdminId,
  onStatsUpdate,
  onUserStatusChange,
}) => {
  const [orders, setOrders] = useState([]);
  const [stats, setStats] = useState(DEFAULT_ORDER_STATS);
  const [paymentStats, setPaymentStats] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Inspector & Action modals
  const [inspectOrder, setInspectOrder] = useState(null);
  const [remindModalOrder, setRemindModalOrder] = useState(null);
  const [remindNote, setRemindNote] = useState('');
  const [cancelModalOrder, setCancelModalOrder] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [reconcileModalOrder, setReconcileModalOrder] = useState(null);
  const [banTargetModal, setBanTargetModal] = useState(null); // { user, roleLabel, order }
  const [banReason, setBanReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const fetchOrders = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        const response = await adminGetOrders({
          page,
          limit: 15,
          search: appliedSearch,
          status: statusFilter,
        });
        const nextOrders = response.data?.orders || [];
        const nextStats = response.data?.stats || DEFAULT_ORDER_STATS;

        setOrders(nextOrders);
        setStats(nextStats);
        setPaymentStats(response.data?.paymentStats || null);
        setPagination(
          response.data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 },
        );
        if (onStatsUpdate) {
          onStatsUpdate(nextStats);
        }

        setInspectOrder((prev) => {
          if (!prev) return null;
          return nextOrders.find((o) => String(o._id) === String(prev._id)) || prev;
        });
      } catch (error) {
        toast.error(error.response?.data?.message || 'Failed to load orders and payments.');
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, statusFilter, onStatsUpdate],
  );

  useEffect(() => {
    fetchOrders(1);
  }, [fetchOrders]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setStatusFilter('');
  };

  const handleConfirmRemindSeller = async (e) => {
    e.preventDefault();
    if (!remindModalOrder) return;

    setSubmittingAction(true);
    try {
      const response = await adminRemindSellerToShip(remindModalOrder._id, remindNote.trim());
      toast.success(response.data?.message || 'Shipping reminder queued for the seller.');
      setRemindModalOrder(null);
      setRemindNote('');
      await fetchOrders(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to send shipping reminder.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmCancelOrder = async (e) => {
    e.preventDefault();
    if (!cancelModalOrder) return;
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      toast.error('Please enter a cancellation reason.');
      return;
    }

    setSubmittingAction(true);
    try {
      const response = await adminCancelOrder(cancelModalOrder._id, trimmed);
      toast.success(response.data?.message || 'Unpaid order cancelled.');
      setCancelModalOrder(null);
      setCancelReason('');
      await fetchOrders(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to cancel unpaid order.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReconcile = async () => {
    if (!reconcileModalOrder) return;
    setSubmittingAction(true);
    try {
      const response = await adminReconcileOrderPayment(reconcileModalOrder._id);
      toast.success(response.data?.message || 'Payment reconciled and order marked as paid.');
      setReconcileModalOrder(null);
      await fetchOrders(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to reconcile payment.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmUserBanToggle = async (e) => {
    e.preventDefault();
    if (!banTargetModal?.user?.id) return;

    const target = banTargetModal.user;
    const nextBanState = !target.isBanned;
    setSubmittingAction(true);
    try {
      const response = await adminToggleUserBan(target.id, {
        isBanned: nextBanState,
        reason: nextBanState ? banReason.trim() : undefined,
      });
      toast.success(response.data?.message || 'Account status updated.');
      setBanTargetModal(null);
      setBanReason('');
      await fetchOrders(pagination.page);
      if (onUserStatusChange) {
        onUserStatusChange();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update account status.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const inspectSeller = inspectOrder
    ? getUserDisplay(inspectOrder.seller, inspectOrder.sellerId, 'Unknown Seller')
    : null;
  const inspectWinner = inspectOrder
    ? getUserDisplay(inspectOrder.winner, inspectOrder.winnerId, 'Unknown Buyer')
    : null;

  return (
    <div className="space-y-6">
      {/* Metrics Summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Total Orders
          </p>
          <p className="text-2xl font-bold mt-1">{stats.total}</p>
          {paymentStats && (
            <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Captured: Rs.{(Number(paymentStats.totalCapturedPaise || 0) / 100).toFixed(0)} ({paymentStats.captured || 0})
            </p>
          )}
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            In Cart / Unpaid
          </p>
          <p className="text-2xl font-bold mt-1 text-blue-400">
            {(stats.pending_payment || 0) + (stats.cancelled_unpaid || 0)}
          </p>
          <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Active: {stats.pending_payment || 0} • Expired: {stats.cancelled_unpaid || 0}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Paid (Awaiting Ship)
          </p>
          <p className="text-2xl font-bold mt-1 text-amber-400">{stats.paid || 0}</p>
          <p className={`text-[11px] mt-1 ${stats.overdueShipment > 0 ? 'text-rose-400 font-semibold' : isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Delayed 48h+: {stats.overdueShipment || 0}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Shipped &amp; Delivered
          </p>
          <p className="text-2xl font-bold mt-1 text-emerald-500">
            {(stats.shipped || 0) + (stats.delivered || 0)}
          </p>
          <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            In Transit: {stats.shipped || 0} • Delivered: {stats.delivered || 0}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Cancelled / Alerts
          </p>
          <p className="text-2xl font-bold mt-1 text-rose-500">{stats.cancelled || 0}</p>
          <p className={`text-[11px] mt-1 ${stats.paymentMismatches > 0 ? 'text-rose-400 font-semibold' : isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Payment Mismatches: {stats.paymentMismatches || 0}
          </p>
        </div>
      </div>

      {/* Operational Alerts */}
      {stats.paymentMismatches > 0 && (
        <div
          className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2.5 text-sm">
            <CreditCard size={18} className="shrink-0 text-rose-500" />
            <span>
              <strong>{stats.paymentMismatches}</strong> order
              {stats.paymentMismatches > 1 ? 's have' : ' has'} a captured Razorpay payment while still marked unpaid in Cart.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('payment_mismatch')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shrink-0"
          >
            Inspect Mismatches
          </button>
        </div>
      )}

      {stats.overdueShipment > 0 && (
        <div
          className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <div className="flex items-center gap-2.5 text-sm">
            <Clock size={18} className="shrink-0 text-amber-500" />
            <span>
              <strong>{stats.overdueShipment}</strong> paid order
              {stats.overdueShipment > 1 ? 's have' : ' has'} been waiting over 48 hours for the seller to ship.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('overdue_shipment')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
              isDark
                ? 'border-amber-500/40 hover:bg-amber-500/20 text-amber-200'
                : 'border-amber-300 hover:bg-amber-100 text-amber-900'
            }`}
          >
            View Delayed Shipments
          </button>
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
              placeholder="Search by item title, tracking #, order/auction ID, buyer, or seller..."
              className={`w-full pl-9 pr-4 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by order status"
            className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
          >
            <option value="">All Orders</option>
            <option value="pending_payment">Pending Payment (In Cart)</option>
            <option value="cancelled_unpaid">Expired Unpaid (7d+)</option>
            <option value="paid">Paid (Awaiting Ship)</option>
            <option value="overdue_shipment">Delayed Shipment (48h+)</option>
            <option value="payment_mismatch">Payment Mismatches</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled (Unpaid Only)</option>
          </select>

          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-purple-600 hover:bg-purple-500 text-white transition-colors"
          >
            Search
          </button>

          {(appliedSearch || statusFilter) && (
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
            onClick={() => fetchOrders(pagination.page)}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
            }`}
            title="Refresh orders and payments"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </form>
      </div>

      {/* Orders & Payments Table */}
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
                <th className="py-3.5 px-4">Order &amp; Item</th>
                <th className="py-3.5 px-4">Buyer &amp; Seller</th>
                <th className="py-3.5 px-4">Amount &amp; Payment</th>
                <th className="py-3.5 px-4">Timeline &amp; Fulfillment</th>
                <th className="py-3.5 px-4">Order Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    Loading orders and payment records...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    No orders match your current filters.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const buyer = getUserDisplay(order.winner, order.winnerId, 'Unknown Buyer');
                  const seller = getUserDisplay(order.seller, order.sellerId, 'Unknown Seller');
                  const thumb = order.itemDetails?.image || 'https://via.placeholder.com/80';
                  const protectionFee = Number(order.amount || 0) * 0.05 + 100;
                  const totalWithFee = Number(order.amount || 0) + protectionFee;
                  const canCancelUnpaid =
                    ['pending_payment', 'cancelled_unpaid'].includes(order.status) &&
                    !order.hasPaymentMismatch;
                  const isPaidAwaitingShip = order.status === 'paid';
                  const isSellerSelf = String(seller.id) === String(currentAdminId);

                  return (
                    <tr
                      key={order._id}
                      className={`transition-colors ${
                        isDark ? 'hover:bg-slate-800/35' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={thumb}
                            alt={order.itemDetails?.title || 'Order item'}
                            className="w-12 h-12 rounded-xl object-cover border border-slate-700/40 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-sm truncate max-w-52">
                              {order.itemDetails?.title || 'Untitled Item'}
                            </p>
                            <p className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Order #{String(order._id).slice(-8)}
                            </p>
                            <Link
                              to={`/auction/${order.auctionId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-purple-400 hover:underline"
                            >
                              <span>Auction #{String(order.auctionId).slice(-6)}</span>
                              <ExternalLink size={10} />
                            </Link>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="space-y-1.5 text-xs">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Buyer:</span>
                              <span className="font-medium">{buyer.name}</span>
                              {buyer.isBanned && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-semibold">
                                  Suspended
                                </span>
                              )}
                              {order.buyerUnpaidCount > 0 && (
                                <span
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-400 border border-orange-500/30 font-semibold"
                                  title="Total expired unpaid orders for this buyer"
                                >
                                  {order.buyerUnpaidCount} unpaid strike{order.buyerUnpaidCount > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                            <p className={`truncate max-w-48 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {buyer.email}
                            </p>
                          </div>

                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Seller:</span>
                              <span className="font-medium">{seller.name}</span>
                              {seller.isBanned && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-semibold">
                                  Suspended
                                </span>
                              )}
                            </div>
                            <p className={`truncate max-w-48 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {seller.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="text-sm font-bold text-purple-400">
                          Rs.{Number(order.amount || 0).toFixed(2)}
                        </p>
                        <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Total w/ fee: Rs.{totalWithFee.toFixed(2)}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border ${getPaymentBadgeClasses(
                              order.payment?.status,
                            )}`}
                          >
                            {getPaymentStatusLabel(order.payment?.status)}
                          </span>
                          {order.payment?.amount && (
                            <span className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Rs.{(Number(order.payment.amount) / 100).toFixed(2)}
                            </span>
                          )}
                        </div>
                        {order.hasPaymentMismatch && (
                          <p className="text-[11px] text-rose-400 font-semibold mt-1">
                            Mismatch: Razorpay captured
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <p>
                          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Created: </span>
                          {formatAdminDateTime(order.createdAt)}
                        </p>

                        {order.status === 'pending_payment' && order.paymentExpiresAt && (
                          <p className="mt-1">
                            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Pay by: </span>
                            {formatAdminDateTime(order.paymentExpiresAt)}
                          </p>
                        )}

                        {isPaidAwaitingShip && (
                          <div className="mt-1 space-y-0.5">
                            {order.isOverdueShipment && (
                              <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                Delayed &gt;48h
                              </span>
                            )}
                            {order.shipReminderCount > 0 && (
                              <p className="text-[11px] text-amber-400">
                                Reminded {order.shipReminderCount}x ({formatAdminDateTime(order.lastShipReminderAt)})
                              </p>
                            )}
                          </div>
                        )}

                        {(order.status === 'shipped' || order.status === 'delivered') && (
                          <p className="mt-1 flex items-center gap-1 text-indigo-400">
                            <Truck size={12} />
                            <span>
                              {order.shippingProvider || 'Courier'} • {order.trackingNumber || '—'}
                            </span>
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border ${getOrderStatusBadgeClasses(
                            order.status,
                          )}`}
                        >
                          {getOrderStatusLabel(order.status)}
                        </span>
                        {order.status === 'cancelled' && order.cancelReason && (
                          <p
                            className="text-[11px] text-rose-400 mt-1 max-w-44 truncate"
                            title={order.cancelReason}
                          >
                            {order.cancelReason}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setInspectOrder(order)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              isDark
                                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                                : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                            }`}
                            title="Inspect order and Razorpay details"
                          >
                            <Eye size={13} />
                            <span>Inspect</span>
                          </button>

                          {order.hasPaymentMismatch && (
                            <button
                              type="button"
                              onClick={() => setReconcileModalOrder(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition-colors"
                              title="Sync captured Razorpay payment to mark this order as paid"
                            >
                              <RotateCcw size={13} />
                              <span>Reconcile Paid</span>
                            </button>
                          )}

                          {isPaidAwaitingShip && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRemindModalOrder(order);
                                  setRemindNote('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 transition-colors"
                                title="Send shipping reminder email to seller"
                              >
                                <Mail size={13} />
                                <span>Remind Seller</span>
                              </button>

                              <button
                                type="button"
                                disabled={isSellerSelf || !seller.id}
                                onClick={() => {
                                  setBanTargetModal({
                                    user: seller,
                                    roleLabel: 'Seller',
                                    order,
                                  });
                                  setBanReason(
                                    seller.isBanned
                                      ? ''
                                      : `Failed to ship paid order #${String(order._id).slice(-6)} (${order.itemDetails?.title || 'item'})`,
                                  );
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                  seller.isBanned
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                                    : 'border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20'
                                }`}
                                title={
                                  seller.isBanned
                                    ? 'Restore seller account'
                                    : 'Suspend seller account for fulfillment failure'
                                }
                              >
                                {seller.isBanned ? <CheckCircle2 size={13} /> : <Ban size={13} />}
                                <span>{seller.isBanned ? 'Restore Seller' : 'Suspend Seller'}</span>
                              </button>
                            </>
                          )}

                          {canCancelUnpaid && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelModalOrder(order);
                                setCancelReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-colors"
                              title="Cancel unpaid order (not allowed once paid)"
                            >
                              <Ban size={13} />
                              <span>Cancel Unpaid</span>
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
              onClick={() => fetchOrders(pagination.page - 1)}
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
              onClick={() => fetchOrders(pagination.page + 1)}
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

      {/* Order & Payment Inspector Modal */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-700/40">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <ShoppingBag size={18} className="text-purple-400 shrink-0" />
                  <h3 className="text-lg font-bold truncate">
                    Order Inspector — {inspectOrder.itemDetails?.title || 'Untitled Item'}
                  </h3>
                  <span
                    className={`inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getOrderStatusBadgeClasses(
                      inspectOrder.status,
                    )}`}
                  >
                    {getOrderStatusLabel(inspectOrder.status)}
                  </span>
                </div>
                <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Order ID: <span className="font-mono">{inspectOrder._id}</span> • Auction ID:{' '}
                  <span className="font-mono">{inspectOrder.auctionId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
                aria-label="Close order inspector modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Pricing & Fee Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4">
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Winning Bid</p>
                <p className="text-base font-bold mt-0.5">Rs.{Number(inspectOrder.amount || 0).toFixed(2)}</p>
              </div>
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Buyer Protection Fee (5% + Rs.100)</p>
                <p className="text-base font-bold mt-0.5">
                  Rs.{(Number(inspectOrder.amount || 0) * 0.05 + 100).toFixed(2)}
                </p>
              </div>
              <div className={`rounded-xl border p-3 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] uppercase tracking-wider opacity-60">Expected Checkout Total</p>
                <p className="text-base font-bold text-purple-400 mt-0.5">
                  Rs.{(Number(inspectOrder.amount || 0) * 1.05 + 100).toFixed(2)}
                </p>
              </div>
            </div>

            {/* Razorpay Payment Panel */}
            <div className={`rounded-xl border p-4 mb-4 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5">
                  <CreditCard size={14} className="text-cyan-400" />
                  Razorpay Transaction Record
                </h4>
                <span
                  className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getPaymentBadgeClasses(
                    inspectOrder.payment?.status,
                  )}`}
                >
                  {getPaymentStatusLabel(inspectOrder.payment?.status)}
                </span>
              </div>

              {inspectOrder.payment ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <p>
                    <span className="opacity-60">Razorpay Order ID: </span>
                    <span className="font-mono">{inspectOrder.payment.razorpayOrderId}</span>
                  </p>
                  <p>
                    <span className="opacity-60">Razorpay Payment ID: </span>
                    <span className="font-mono">{inspectOrder.payment.razorpayPaymentId || '—'}</span>
                  </p>
                  <p>
                    <span className="opacity-60">Recorded Amount: </span>
                    <span className="font-semibold">
                      Rs.{(Number(inspectOrder.payment.amount || 0) / 100).toFixed(2)}
                    </span>
                  </p>
                  <p>
                    <span className="opacity-60">Last Updated: </span>
                    {formatAdminDateTime(inspectOrder.payment.updatedAt, { includeSeconds: true })}
                  </p>
                  {inspectOrder.payment.failureReason && (
                    <p className="sm:col-span-2 text-rose-400">
                      <span className="opacity-80 font-semibold">Failure Reason: </span>
                      {inspectOrder.payment.failureReason}
                    </p>
                  )}
                </div>
              ) : (
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Buyer has not initiated a Razorpay checkout for this order yet.
                </p>
              )}

              {inspectOrder.hasPaymentMismatch && (
                <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400 flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    Razorpay captured this payment, but the Cart order is still{' '}
                    <strong>{inspectOrder.status}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => setReconcileModalOrder(inspectOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <RotateCcw size={12} />
                    <span>Reconcile Paid</span>
                  </button>
                </div>
              )}
            </div>

            {/* Buyer & Seller Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div className={`rounded-xl border p-4 text-xs space-y-2 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider opacity-70">Buyer (Winner)</span>
                  {inspectWinner?.isBanned ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-semibold">Suspended</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">Active</span>
                  )}
                </div>
                <p className="text-sm font-bold">{inspectWinner?.name}</p>
                <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>{inspectWinner?.email}</p>
                {inspectOrder.buyerUnpaidCount > 0 && (
                  <p className="text-orange-400 font-semibold">
                    Unpaid History: {inspectOrder.buyerUnpaidCount} expired order{inspectOrder.buyerUnpaidCount > 1 ? 's' : ''}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!inspectWinner?.id || String(inspectWinner.id) === String(currentAdminId)}
                  onClick={() => {
                    setBanTargetModal({
                      user: inspectWinner,
                      roleLabel: 'Buyer',
                      order: inspectOrder,
                    });
                    setBanReason(
                      inspectWinner?.isBanned
                        ? ''
                        : `Repeated unpaid won auctions on BidBazaar (Order #${String(inspectOrder._id).slice(-6)})`,
                    );
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium border disabled:opacity-40 ${
                    inspectWinner?.isBanned
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                  }`}
                >
                  {inspectWinner?.isBanned ? 'Restore Buyer' : 'Suspend Buyer'}
                </button>
              </div>

              <div className={`rounded-xl border p-4 text-xs space-y-2 ${isDark ? 'bg-[#090916] border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider opacity-70">Seller</span>
                  {inspectSeller?.isBanned ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-semibold">Suspended</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">Active</span>
                  )}
                </div>
                <p className="text-sm font-bold">{inspectSeller?.name}</p>
                <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>{inspectSeller?.email}</p>
                {inspectOrder.shipReminderCount > 0 && (
                  <p className="text-amber-400">
                    Shipping Reminders Sent: {inspectOrder.shipReminderCount} (Last:{' '}
                    {formatAdminDateTime(inspectOrder.lastShipReminderAt)})
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {inspectOrder.status === 'paid' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemindModalOrder(inspectOrder);
                        setRemindNote('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border border-amber-500/30 bg-amber-500/10 text-amber-400"
                    >
                      <Mail size={12} />
                      <span>Remind to Ship</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!inspectSeller?.id || String(inspectSeller.id) === String(currentAdminId)}
                    onClick={() => {
                      setBanTargetModal({
                        user: inspectSeller,
                        roleLabel: 'Seller',
                        order: inspectOrder,
                      });
                      setBanReason(
                        inspectSeller?.isBanned
                          ? ''
                          : `Failed to ship paid order #${String(inspectOrder._id).slice(-6)}`,
                      );
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium border disabled:opacity-40 ${
                      inspectSeller?.isBanned
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                    }`}
                  >
                    {inspectSeller?.isBanned ? 'Restore Seller' : 'Suspend Seller'}
                  </button>
                </div>
              </div>
            </div>

            {inspectOrder.status === 'cancelled' && inspectOrder.cancelReason && (
              <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
                <strong>Unpaid Cancellation Reason:</strong> {inspectOrder.cancelReason}
              </div>
            )}

            <div className="mt-4 pt-4 border-t border-slate-700/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {['pending_payment', 'cancelled_unpaid'].includes(inspectOrder.status) &&
                  !inspectOrder.hasPaymentMismatch && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelModalOrder(inspectOrder);
                        setCancelReason('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                    >
                      <Ban size={14} />
                      <span>Cancel Unpaid Order</span>
                    </button>
                  )}
                {['paid', 'shipped', 'delivered'].includes(inspectOrder.status) && (
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Paid and fulfilled orders cannot be cancelled by admin. Use Remind Seller or Suspend Seller if fulfillment is stalled.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setInspectOrder(null)}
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

      {/* Remind Seller to Ship Modal */}
      {remindModalOrder && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500">
                  <Mail size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Remind Seller to Ship Item</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {remindModalOrder.itemDetails?.title || 'Order'} (#{String(remindModalOrder._id).slice(-6)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRemindModalOrder(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close reminder modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmRemindSeller} className="space-y-4">
              <div>
                <p className="text-xs font-semibold mb-2">Quick Messages</p>
                <div className="flex flex-wrap gap-1.5">
                  {REMINDER_NOTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRemindNote(preset)}
                      className={`text-left text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        remindNote === preset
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
                <label className="block text-xs font-semibold mb-1.5" htmlFor="seller-remind-note">
                  Additional Note for Seller Email (Optional)
                </label>
                <textarea
                  id="seller-remind-note"
                  rows={3}
                  value={remindNote}
                  onChange={(e) => setRemindNote(e.target.value)}
                  placeholder="Optional note included in the shipping reminder email..."
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 ${inputBg}`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRemindModalOrder(null)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                    isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50"
                >
                  {submittingAction ? 'Sending...' : 'Send Shipping Reminder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Unpaid Order Modal */}
      {cancelModalOrder && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500/15 text-rose-500">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Cancel Unpaid Order</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {cancelModalOrder.itemDetails?.title || 'Order'} (#{String(cancelModalOrder._id).slice(-6)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close cancel unpaid modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmCancelOrder} className="space-y-4">
              <div>
                <p className="text-xs font-semibold mb-2">Quick Reasons</p>
                <div className="flex flex-wrap gap-1.5">
                  {ORDER_CANCEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className={`text-left text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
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
                <label className="block text-xs font-semibold mb-1.5" htmlFor="cancel-order-reason">
                  Cancellation Reason (Required)
                </label>
                <textarea
                  id="cancel-order-reason"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Explain why this unpaid order is being cancelled..."
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCancelModalOrder(null)}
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
                  {submittingAction ? 'Cancelling...' : 'Confirm Cancel Unpaid'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reconcile Payment Modal */}
      {reconcileModalOrder && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
                  <RotateCcw size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Reconcile Captured Payment</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Order #{String(reconcileModalOrder._id).slice(-6)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReconcileModalOrder(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close reconcile modal"
              >
                <X size={18} />
              </button>
            </div>

            <p className={`text-sm mb-4 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Razorpay already captured{' '}
              <strong>
                Rs.{(Number(reconcileModalOrder.payment?.amount || 0) / 100).toFixed(2)}
              </strong>{' '}
              (Order ID: <span className="font-mono text-xs">{reconcileModalOrder.payment?.razorpayOrderId}</span>),
              while Cart currently marks this order as <strong>{reconcileModalOrder.status}</strong>.
              Reconciling will mark the order as <strong>Paid</strong> and notify the buyer.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReconcileModalOrder(null)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                  isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={handleConfirmReconcile}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
              >
                {submittingAction ? 'Reconciling...' : 'Confirm Mark as Paid'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend / Restore User Modal */}
      {banTargetModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    banTargetModal.user.isBanned
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {banTargetModal.user.isBanned
                      ? `Restore ${banTargetModal.roleLabel} Account`
                      : `Suspend ${banTargetModal.roleLabel} Account`}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {banTargetModal.user.name} ({banTargetModal.user.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBanTargetModal(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close moderation modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmUserBanToggle} className="space-y-4">
              {banTargetModal.user.isBanned ? (
                <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Restoring this account will re-enable login, listing, bidding, and fulfillment actions.
                </p>
              ) : (
                <div>
                  <label className="block text-xs font-semibold mb-1.5" htmlFor="order-user-ban-reason">
                    Suspension Reason
                  </label>
                  <input
                    id="order-user-ban-reason"
                    type="text"
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="Reason for suspending this account"
                    className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBanTargetModal(null)}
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
                    banTargetModal.user.isBanned
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {submittingAction
                    ? 'Saving...'
                    : banTargetModal.user.isBanned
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

export default OrderPaymentControlTab;
