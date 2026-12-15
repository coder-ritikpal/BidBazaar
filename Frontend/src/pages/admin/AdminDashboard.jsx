import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  ShieldCheck,
  Users,
  Search,
  RefreshCw,
  Ban,
  CheckCircle2,
  UserCog,
  ArrowLeft,
  LogOut,
  Sun,
  MoonStar,
  Package,
  Gavel,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import {
  adminGetUsers,
  adminToggleUserBan,
  adminUpdateUserRole,
  adminGetProducts,
  adminGetAuctions,
  adminGetOrders,
} from '@/data/api';
import { formatDate } from '@/lib/auctionStatus';
import ProductModerationTab from './ProductModerationTab';
import AuctionControlTab from './AuctionControlTab';
import OrderPaymentControlTab from './OrderPaymentControlTab';

const VALID_ADMIN_TABS = new Set(['users', 'products', 'auctions', 'orders']);

const AdminDashboard = () => {
  const { user: currentUser, logout } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab');
  const activeTab = VALID_ADMIN_TABS.has(rawTab) ? rawTab : 'users';

  const setActiveTab = useCallback(
    (nextTab) => {
      if (!VALID_ADMIN_TABS.has(nextTab)) return;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'users') {
          next.delete('tab');
        } else {
          next.set('tab', nextTab);
        }
        return next;
      });
    },
    [setSearchParams],
  );

  // Users state
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Action modal state
  const [banModalUser, setBanModalUser] = useState(null);
  const [banReason, setBanReason] = useState('');
  const [roleModalUser, setRoleModalUser] = useState(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Product moderation & auction control summary state
  const [productStats, setProductStats] = useState({
    total: 0,
    under_review: 0,
    approved: 0,
    rejected: 0,
    overdue: 0,
  });
  const [auctionStats, setAuctionStats] = useState({
    total: 0,
    live: 0,
    upcoming: 0,
    ended: 0,
    cancelled: 0,
    unresolvedOrders: 0,
  });
  const [orderStats, setOrderStats] = useState({
    total: 0,
    pending_payment: 0,
    cancelled_unpaid: 0,
    paid: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
    overdueShipment: 0,
    paymentMismatches: 0,
  });
  const previousPendingCountRef = useRef(null);

  const isDark = theme === 'dark';

  const handleProductStatsUpdate = useCallback((nextStats) => {
    if (!nextStats) return;
    setProductStats(nextStats);
    previousPendingCountRef.current = nextStats.under_review ?? 0;
  }, []);

  const handleAuctionStatsUpdate = useCallback((nextStats) => {
    if (!nextStats) return;
    setAuctionStats(nextStats);
  }, []);

  const handleOrderStatsUpdate = useCallback((nextStats) => {
    if (!nextStats) return;
    setOrderStats(nextStats);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const pollAdminStats = async () => {
      try {
        const [productsRes, auctionsRes, ordersRes] = await Promise.all([
          adminGetProducts({ page: 1, limit: 1, status: 'under_review' }),
          adminGetAuctions({ page: 1, limit: 1 }),
          adminGetOrders({ page: 1, limit: 1 }),
        ]);

        const nextStats = productsRes.data?.stats;
        if (isMounted && nextStats) {
          const prevCount = previousPendingCountRef.current;
          const nextCount = nextStats.under_review ?? 0;
          if (prevCount !== null && nextCount > prevCount) {
            const diff = nextCount - prevCount;
            toast.info(`${diff} new listing${diff > 1 ? 's' : ''} awaiting review in Product Moderation.`);
          }
          previousPendingCountRef.current = nextCount;
          setProductStats(nextStats);
        }

        const nextAuctionStats = auctionsRes.data?.stats;
        if (isMounted && nextAuctionStats) {
          setAuctionStats(nextAuctionStats);
        }

        const nextOrderStats = ordersRes.data?.stats;
        if (isMounted && nextOrderStats) {
          setOrderStats(nextOrderStats);
        }
      } catch {
        // Silent background poll failure; manual fetch surfaces errors explicitly
      }
    };

    pollAdminStats();
    const timer = window.setInterval(pollAdminStats, 30000);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
    };
  }, []);

  const fetchUsers = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const response = await adminGetUsers({
        page,
        limit: 15,
        search: appliedSearch,
        role: roleFilter,
        status: statusFilter,
      });
      setUsers(response.data?.users || []);
      setPagination(
        response.data?.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 },
      );
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, roleFilter, statusFilter]);

  useEffect(() => {
    if (activeTab === 'users') {
      fetchUsers(1);
    }
  }, [activeTab, fetchUsers]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setRoleFilter('');
    setStatusFilter('');
  };

  const handleConfirmBanToggle = async (e) => {
    e.preventDefault();
    if (!banModalUser) return;

    const nextBanState = !banModalUser.isBanned;
    setSubmittingAction(true);
    try {
      const response = await adminToggleUserBan(banModalUser.id, {
        isBanned: nextBanState,
        reason: nextBanState ? banReason.trim() : undefined,
      });
      toast.success(response.data?.message || 'User status updated.');
      setBanModalUser(null);
      setBanReason('');
      await fetchUsers(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update ban status.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmRoleChange = async () => {
    if (!roleModalUser) return;
    const nextRole = roleModalUser.role === 'admin' ? 'user' : 'admin';

    setSubmittingAction(true);
    try {
      const response = await adminUpdateUserRole(roleModalUser.id, nextRole);
      toast.success(response.data?.message || 'User role updated.');
      setRoleModalUser(null);
      await fetchUsers(pagination.page);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update user role.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const pageActiveCount = users.filter((u) => !u.isBanned).length;
  const pageBannedCount = users.filter((u) => u.isBanned).length;
  const pageAdminCount = users.filter((u) => u.role === 'admin').length;

  const shellBg = isDark
    ? 'bg-[#070712] text-slate-100'
    : 'bg-slate-50 text-slate-900';
  const cardBg = isDark
    ? 'bg-[#101022] border-slate-800/90'
    : 'bg-white border-slate-200 shadow-sm';
  const inputBg = isDark
    ? 'bg-[#090916] border-slate-700 text-slate-100 placeholder:text-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400';

  return (
    <div className={`min-h-screen flex flex-col ${shellBg}`}>
      {/* Dedicated Admin Top Bar */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isDark
            ? 'bg-[#0b0b1a]/90 border-slate-800'
            : 'bg-white/90 border-slate-200'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-linear-to-br from-purple-600 to-cyan-500 flex items-center justify-center text-white shrink-0 shadow-md">
              <ShieldCheck size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                  BidBazaar Admin Console
                </h1>
                <span className="hidden sm:inline-flex text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30">
                  Control Center
                </span>
              </div>
              <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Signed in as {currentUser?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              className={`p-2 rounded-lg border transition-colors ${
                isDark
                  ? 'border-slate-700 hover:bg-slate-800 text-yellow-400'
                  : 'border-slate-200 hover:bg-slate-100 text-indigo-600'
              }`}
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {isDark ? <Sun size={16} /> : <MoonStar size={16} />}
            </button>

            <Link
              to="/"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                isDark
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-200 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <ArrowLeft size={14} />
              <span className="hidden sm:inline">Storefront</span>
            </Link>

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 text-rose-500 border border-rose-500/25 hover:bg-rose-500/20 transition-colors"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Console Body */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Module Navigation Tabs */}
        <nav className="flex flex-wrap items-center gap-2 mb-6" aria-label="Admin console sections">
          <button
            onClick={() => setActiveTab('users')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
              activeTab === 'users'
                ? 'bg-purple-600 text-white border-purple-500 shadow-md shadow-purple-500/20'
                : `${cardBg} hover:border-purple-500/50`
            }`}
          >
            <Users size={16} />
            <span>Users & Access</span>
          </button>

          <button
            onClick={() => setActiveTab('products')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
              activeTab === 'products'
                ? 'bg-purple-600 text-white border-purple-500 shadow-md shadow-purple-500/20'
                : `${cardBg} hover:border-purple-500/50`
            }`}
          >
            <Package size={16} />
            <span>Product Moderation</span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                productStats.under_review > 0
                  ? activeTab === 'products'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : 'bg-slate-500/20 text-slate-400'
              }`}
              title={`${productStats.under_review} pending review`}
            >
              {productStats.under_review}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('auctions')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
              activeTab === 'auctions'
                ? 'bg-purple-600 text-white border-purple-500 shadow-md shadow-purple-500/20'
                : `${cardBg} hover:border-purple-500/50`
            }`}
          >
            <Gavel size={16} />
            <span>Auction Control</span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                auctionStats.live > 0
                  ? activeTab === 'auctions'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                  : 'bg-slate-500/20 text-slate-400'
              }`}
              title={`${auctionStats.live} live auction(s)`}
            >
              {auctionStats.live}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
              activeTab === 'orders'
                ? 'bg-purple-600 text-white border-purple-500 shadow-md shadow-purple-500/20'
                : `${cardBg} hover:border-purple-500/50`
            }`}
          >
            <ShoppingBag size={16} />
            <span>Orders &amp; Payments</span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                orderStats.paymentMismatches > 0
                  ? activeTab === 'orders'
                    ? 'bg-white/20 text-white'
                    : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : orderStats.paid > 0 || orderStats.overdueShipment > 0
                    ? activeTab === 'orders'
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    : 'bg-slate-500/20 text-slate-400'
              }`}
              title={`${orderStats.paid} paid awaiting shipment, ${orderStats.paymentMismatches} payment mismatch(es)`}
            >
              {orderStats.paymentMismatches > 0 ? `${orderStats.paymentMismatches}!` : orderStats.paid}
            </span>
          </button>
        </nav>

        {activeTab === 'users' && (
          <div className="space-y-6">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className={`rounded-2xl border p-4 ${cardBg}`}>
                <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Matching Accounts
                </p>
                <p className="text-2xl font-bold mt-1">{pagination.total}</p>
              </div>
              <div className={`rounded-2xl border p-4 ${cardBg}`}>
                <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Active (This Page)
                </p>
                <p className="text-2xl font-bold mt-1 text-emerald-500">{pageActiveCount}</p>
              </div>
              <div className={`rounded-2xl border p-4 ${cardBg}`}>
                <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Suspended (This Page)
                </p>
                <p className="text-2xl font-bold mt-1 text-rose-500">{pageBannedCount}</p>
              </div>
              <div className={`rounded-2xl border p-4 ${cardBg}`}>
                <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Admins (This Page)
                </p>
                <p className="text-2xl font-bold mt-1 text-purple-500">{pageAdminCount}</p>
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
                    placeholder="Search by name or email..."
                    className={`w-full pl-9 pr-4 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
                  />
                </div>

                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  aria-label="Filter by role"
                  className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
                >
                  <option value="">All Roles</option>
                  <option value="user">Users Only</option>
                  <option value="admin">Admins Only</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by status"
                  className={`px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${inputBg}`}
                >
                  <option value="">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="banned">Suspended</option>
                </select>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-purple-600 hover:bg-purple-500 text-white transition-colors"
                >
                  Search
                </button>

                {(appliedSearch || roleFilter || statusFilter) && (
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
                  onClick={() => fetchUsers(pagination.page)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
                    isDark
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                  }`}
                  title="Refresh list"
                >
                  <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                </button>
              </form>
            </div>

            {/* Users Table */}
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
                      <th className="py-3.5 px-4">User</th>
                      <th className="py-3.5 px-4">Email & Auth</th>
                      <th className="py-3.5 px-4">Role</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4">Joined</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                          Loading registered users...
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                          No users match your current filters.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = String(u.id) === String(currentUser?.id);
                        const fullName = `${u.fullName?.firstName || ''} ${u.fullName?.lastName || ''}`.trim() || 'Unnamed User';
                        const initials = (u.fullName?.firstName?.[0] || u.email?.[0] || 'U').toUpperCase();

                        return (
                          <tr
                            key={u.id}
                            className={`transition-colors ${
                              isDark ? 'hover:bg-slate-800/35' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30 flex items-center justify-center font-bold text-sm shrink-0">
                                  {initials}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-sm truncate">
                                      {fullName}
                                    </span>
                                    {isSelf && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-medium">
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <p className={`text-[11px] font-mono truncate ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                    {u.id}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <p className="text-sm font-medium">{u.email}</p>
                              <span
                                className={`inline-block mt-1 text-[10px] px-2 py-0.5 rounded-full font-medium ${
                                  u.googleId
                                    ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                                    : isDark
                                      ? 'bg-slate-800 text-slate-300'
                                      : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {u.googleId ? 'Google OAuth' : 'Email / Password'}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${
                                  u.role === 'admin'
                                    ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                                    : isDark
                                      ? 'bg-slate-800 text-slate-300'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {u.role === 'admin' ? 'Admin' : 'User'}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              {u.isBanned ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                    <Ban size={12} />
                                    Suspended
                                  </span>
                                  {u.bannedReason && (
                                    <p className="text-[11px] text-rose-400/90 mt-1 max-w-50 truncate" title={u.bannedReason}>
                                      {u.bannedReason}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                  <CheckCircle2 size={12} />
                                  Active
                                </span>
                              )}
                            </td>

                            <td className={`py-3.5 px-4 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {formatDate(u.createdAt) || '—'}
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={isSelf}
                                  onClick={() => setRoleModalUser(u)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                    isDark
                                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                                      : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                                  }`}
                                  title={u.role === 'admin' ? 'Demote to User' : 'Promote to Admin'}
                                >
                                  <UserCog size={13} />
                                  <span>{u.role === 'admin' ? 'Demote' : 'Make Admin'}</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isSelf}
                                  onClick={() => {
                                    setBanModalUser(u);
                                    setBanReason('');
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                    u.isBanned
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20'
                                      : 'border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                                  }`}
                                >
                                  {u.isBanned ? <CheckCircle2 size={13} /> : <Ban size={13} />}
                                  <span>{u.isBanned ? 'Restore' : 'Suspend'}</span>
                                </button>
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
                    onClick={() => fetchUsers(pagination.page - 1)}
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
                    onClick={() => fetchUsers(pagination.page + 1)}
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
          </div>
        )}

        {activeTab === 'products' && (
          <ProductModerationTab
            isDark={isDark}
            cardBg={cardBg}
            inputBg={inputBg}
            onStatsUpdate={handleProductStatsUpdate}
          />
        )}

        {activeTab === 'auctions' && (
          <AuctionControlTab
            isDark={isDark}
            cardBg={cardBg}
            inputBg={inputBg}
            currentAdminId={currentUser?.id}
            onStatsUpdate={handleAuctionStatsUpdate}
            onUserStatusChange={() => fetchUsers(pagination.page)}
          />
        )}

        {activeTab === 'orders' && (
          <OrderPaymentControlTab
            isDark={isDark}
            cardBg={cardBg}
            inputBg={inputBg}
            currentAdminId={currentUser?.id}
            onStatsUpdate={handleOrderStatsUpdate}
            onUserStatusChange={() => fetchUsers(pagination.page)}
          />
        )}
      </div>

      {/* Ban / Restore Modal */}
      {banModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-xl ${banModalUser.isBanned ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}`}>
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {banModalUser.isBanned ? 'Restore User Access' : 'Suspend User Account'}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {banModalUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBanModalUser(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmBanToggle} className="space-y-4">
              {banModalUser.isBanned ? (
                <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Restoring this account will immediately allow the user to log in, list items, and place bids again.
                </p>
              ) : (
                <div>
                  <label className="block text-xs font-semibold mb-1.5" htmlFor="ban-reason-input">
                    Suspension Reason (optional)
                  </label>
                  <input
                    id="ban-reason-input"
                    type="text"
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="e.g., Shill bidding or counterfeit listing"
                    className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${inputBg}`}
                  />
                  <p className={`text-xs mt-2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    This immediately blocks active tokens and future logins without deleting historical order data.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBanModalUser(null)}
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
                    banModalUser.isBanned
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {submittingAction
                    ? 'Saving...'
                    : banModalUser.isBanned
                      ? 'Confirm Restore'
                      : 'Confirm Suspend'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Role Update Modal */}
      {roleModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${cardBg}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold">Change Account Role</h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {roleModalUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRoleModalUser(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <p className={`text-sm mb-5 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {roleModalUser.role === 'admin'
                ? 'Demote this account back to a standard user? They will lose access to the Admin Console.'
                : 'Promote this account to Admin? They will gain access to user moderation and platform controls.'}
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRoleModalUser(null)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border ${
                  isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={handleConfirmRoleChange}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50"
              >
                {submittingAction
                  ? 'Updating...'
                  : roleModalUser.role === 'admin'
                    ? 'Confirm Demote'
                    : 'Confirm Promote'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
