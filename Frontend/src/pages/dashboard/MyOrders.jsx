import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useThemeStore } from '@/store/themeStore';
import { useCartStore } from '@/store/cartStore';
import { useAuthStore } from '@/store/authStore';
import { getMyOrdersStyles } from '@/styles/dashboard/myOrdersStyles';
import { Button } from '@/components/ui/button';
import { ShoppingCart, RefreshCw, CreditCard, Truck, ShieldCheck, Copy } from 'lucide-react';
import { toast } from 'react-toastify';

const isRazorpayTestMode = String(import.meta.env.VITE_RAZORPAY_KEY_ID || '').startsWith('rzp_test_');

const MyOrders = () => {
  const { theme } = useThemeStore();
  const styles = getMyOrdersStyles(theme);
  const { myOrders, ordersPagination, loadingMyOrders, errorMyOrders, fetchMyOrders, payForOrder } = useCartStore();
  const { user, syncTick } = useAuthStore();
  const lastSyncRef = useRef(syncTick);
  const [payingOrderId, setPayingOrderId] = useState(null);
  const [ordersPage, setOrdersPage] = useState(1);
  const navigate = useNavigate();

  useEffect(() => {
    fetchMyOrders(ordersPage);
  }, [fetchMyOrders, ordersPage]);

  useEffect(() => {
    if (syncTick === 0 || syncTick === lastSyncRef.current) return;
    lastSyncRef.current = syncTick;
    fetchMyOrders(ordersPage, 10, { silent: true });
  }, [syncTick, ordersPage, fetchMyOrders]);

  const handlePayment = async (order) => {
    if (!user) {
      toast.error("You must be logged in to make a payment.");
      return;
    }
    setPayingOrderId(order._id);
    try {
      // The payForOrder action now handles the entire Razorpay flow
      await payForOrder(order, user);
    } catch (error) {
      // The store now throws a specific error for missing phone number
      if (error.message.includes("Please add a phone number")) {
        navigate('/profile'); // Redirect user to profile page
      } else {
        toast.error(error.response?.data?.message || "Payment failed to start. Please try again.");
      }
    } finally {
      // The Razorpay modal is asynchronous; we don't know when it closes.
      // We can reset the state here, but the UI will update when fetchMyOrders is called in the handler.
      setPayingOrderId(null);
    }
  };

  const getTrackingUrl = (provider, number) => {
    if (!provider || !number) return '#';
    const formattedProvider = provider.toLowerCase();
    if (formattedProvider.includes('fedex')) {
      return `https://www.fedex.com/fedextrack/?trknbr=${number}`;
    }
    if (formattedProvider.includes('ups')) {
      return `https://www.ups.com/track?loc=en_US&tracknum=${number}`;
    }
    // A generic Google search fallback for other carriers like our 'DemoExpress'
    return `https://www.google.com/search?q=${provider}+tracking+${number}`;
  };

  const pendingPaymentOrders = myOrders.filter(o => o.status === 'pending_payment');
  const processedOrders = myOrders.filter(o => o.status !== 'pending_payment');

  const handleCopyTestUpi = async (upiId) => {
    try {
      await navigator.clipboard?.writeText(upiId);
      toast.success(`Copied test UPI ID: ${upiId}`);
    } catch {
      toast.info(`Use test UPI ID: ${upiId}`);
    }
  };

  const renderOrderList = (orders, isPending) => {
    if (orders.length === 0) {
      return (
        <p className={styles.emptyStateText}>
          {isPending ? "You have no items awaiting payment." : "You have no processed orders."}
        </p>
      );
    }

    return (
      <div className="space-y-4">
        {orders.map((order) => {
          const baseAmount = order.amount;
          const protectionFee = baseAmount * 0.05 + 100;
          const totalAmount = baseAmount + protectionFee;
          return (
            <Link to={`/order/${order._id}`} key={order._id} className={styles.orderCard}>
              <div className={styles.itemMain}>
                <img
                  src={order.itemDetails?.image || 'https://via.placeholder.com/100'}
                  alt={order.itemDetails?.title}
                  className={styles.image}
                />
                <div className={styles.itemDetails}>
                  <h3 className={styles.itemTitle}>{order.itemDetails?.title}</h3>
                  <p className={styles.price}>₹{order.amount}</p>
                  <p className={styles.orderId}>Order ID: {order._id.slice(-6)}</p>
                </div>
              </div>

              <div className={styles.statusSection}>
                {isPending ? (
                  <div className={styles.paymentBreakdown}>
                    <div className={styles.priceDetails}>
                      <div className={styles.priceRow}>
                        <span>Item Price:</span>
                        <span className={styles.priceValue}>₹{baseAmount.toFixed(2)}</span>
                      </div>
                      <div className={styles.priceRow}>
                        <span>Buyer Protection:</span>
                        <span className={styles.priceValue}>₹{protectionFee.toFixed(2)}</span>
                      </div>
                      <div className={styles.totalRow}>
                        <span>Total:</span>
                        <span className={styles.totalValue}>₹{totalAmount.toFixed(2)}</span>
                      </div>
                    </div>
                    <Button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handlePayment(order);
                      }}
                      disabled={payingOrderId === order._id}
                      className={styles.payButton}
                    >
                      {payingOrderId === order._id ? (
                        'Initiating...'
                      ) : (
                        <>
                          <CreditCard className="mr-2 h-4 w-4" /> Pay Now
                        </>
                      )}
                    </Button>
                  </div>
                ) : (
                  <div className={styles.processedSection}>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs sm:hidden ${theme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>Status:</span>
                      <span className={styles.statusBadge}>
                        {order.status
                          ? (order.status.charAt(0).toUpperCase() + order.status.slice(1)).replace('_', ' ')
                          : 'Processing'}
                      </span>
                    </div>

                    {order.status === 'shipped' && order.trackingNumber && (
                      <a
                        href={getTrackingUrl(order.shippingProvider, order.trackingNumber)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button variant="outline" size="sm" className="bg-transparent text-foreground hover:text-accent-foreground">
                          <Truck className="mr-2 h-4 w-4" /> Track Package
                        </Button>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    );
  };

  if (loadingMyOrders) {
    return (
      <div className={styles.loadingContainer}>
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-purple-500"></div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className="max-w-4xl mx-auto">
        <div className={styles.header}>
          <h1 className={styles.title}>
            <ShoppingCart className="text-purple-500" /> My Cart & Orders
          </h1>
          <button onClick={() => fetchMyOrders(ordersPage)} className={styles.refreshButton} title="Refresh">
            <RefreshCw className={`w-5 h-5 ${loadingMyOrders ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {errorMyOrders && <div className={styles.errorState}>{errorMyOrders}</div>}

        {myOrders.length === 0 && !loadingMyOrders ? (
          <div className={styles.emptyStateContainer}>
            <h2 className="text-2xl font-bold mb-2">Your cart is empty</h2>
            <p className={styles.emptyStateText}>Win an auction to add items to your cart.</p>
            <Link to="/auctions">
              <Button>Browse Auctions</Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-12">
            <section>
              <h2 className={styles.sectionTitle}>Awaiting Payment ({pendingPaymentOrders.length})</h2>
              {isRazorpayTestMode && pendingPaymentOrders.length > 0 && (
                <div
                  className={`mb-4 rounded-xl border p-4 text-xs sm:text-sm ${
                    theme === 'dark'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Razorpay Test Mode Active — No Real Money Will Be Charged
                        </p>
                        <p className="text-xs opacity-90 mt-0.5">
                          To test checkout safely, click <strong>Pay Now</strong>, choose <strong>UPI</strong>, and enter Razorpay&apos;s sandbox ID{' '}
                          <code className="font-mono font-semibold px-1 py-0.5 rounded bg-black/15">success@razorpay</code>{' '}
                          (or <code className="font-mono font-semibold px-1 py-0.5 rounded bg-black/15">failure@razorpay</code> to test retry after failure).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyTestUpi('success@razorpay')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 transition-colors ${
                        theme === 'dark'
                          ? 'border-emerald-400/40 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100'
                          : 'border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy success@razorpay</span>
                    </button>
                  </div>
                </div>
              )}
              {renderOrderList(pendingPaymentOrders, true)}
            </section>
            <section>
              <h2 className={styles.sectionTitle}>Order History ({processedOrders.length})</h2>
              {renderOrderList(processedOrders, false)}
            </section>
            {!loadingMyOrders && (ordersPagination?.totalPages || 0) > 1 && (
              <nav className="mt-8 flex items-center justify-center gap-4" aria-label="Orders pages">
                <button
                  type="button"
                  disabled={ordersPage <= 1}
                  onClick={() => setOrdersPage((prev) => Math.max(1, prev - 1))}
                  className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    theme === 'dark' ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  Previous
                </button>
                <span aria-live="polite" className={`text-xs sm:text-sm ${theme === 'dark' ? 'text-gray-300' : 'text-gray-600'}`}>
                  Page {ordersPagination.page} of {ordersPagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={ordersPage >= ordersPagination.totalPages}
                  onClick={() => setOrdersPage((prev) => Math.min(ordersPagination.totalPages, prev + 1))}
                  className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    theme === 'dark' ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  Next
                </button>
              </nav>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MyOrders;
