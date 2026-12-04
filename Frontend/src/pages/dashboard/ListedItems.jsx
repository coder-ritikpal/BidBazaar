import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { Package, ArrowRight, Edit, RefreshCw, Trash2, Truck, DollarSign } from 'lucide-react';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { getListedItemsStyles } from '@/styles/dashboard/listedItemsStyles';
import { useInventoryStore } from '@/store/inventoryStore';
import { useCartStore } from '@/store/cartStore';
import { formatDateTime as formatDateTimeUtil } from '@/lib/auctionStatus';
import { getCardNavigationProps } from '@/lib/cardNavigation';

const ListedItems = () => {
  const navigate = useNavigate();
  const { theme } = useThemeStore();
  const isDark = theme === 'dark';
  const styles = getListedItemsStyles(theme);
  const {
    listedItems: items,
    listedPagination,
    loadingListedItems: loading,
    errorListedItems: error,
    fetchListedItems,
    deleteProduct,
    deletingProductId,
    soldItems,
    soldPagination,
    loadingSoldItems,
    fetchSoldItems,
  } = useInventoryStore();
  const { shipOrder } = useCartStore(); // For the "Simulate Ship" button
  const syncTick = useAuthStore((state) => state.syncTick);
  const lastSyncRef = useRef(syncTick);

  const [activeTab, setActiveTab] = useState('listed');
  const [listedPage, setListedPage] = useState(1);
  const [soldPage, setSoldPage] = useState(1);
  const [shippingOrderId, setShippingOrderId] = useState(null);

  const formatDateTime = (value) => {
    if (!value) return null;
    return formatDateTimeUtil(value);
  };

  const getStatusBadgeClass = (status) => {
    if (status === 'live') return 'bg-green-500 text-white';
    if (status === 'ended') return 'bg-red-500 text-white';
    if (status === 'paid') return 'bg-orange-500 text-white';
    if (status === 'shipped') return 'bg-indigo-500 text-white';
    if (status === 'delivered') return 'bg-teal-500 text-white';
    if (status === 'upcoming') return 'bg-blue-500 text-white';
    if (status === 'under_review') return 'bg-yellow-500 text-white';
    if (status === 'rejected' || status === 'cancelled') return 'bg-rose-600 text-white';
    return 'bg-gray-500 text-white'; // Default for unknown status
  };

  const getStatusLabel = (status) => {
    if (status === 'live') return 'Live';
    if (status === 'ended') return 'Ended';
    if (status === 'upcoming') return 'Upcoming';
    if (status === 'paid') return 'Paid';
    if (status === 'shipped') return 'Shipped';
    if (status === 'delivered') return 'Delivered';
    if (status === 'under_review') return 'Under Review';
    if (status === 'rejected') return 'Rejected';
    if (status === 'cancelled') return 'Cancelled';
    return 'Unknown'; // Default for unknown status
  };

  useEffect(() => {
    if (activeTab === 'listed') fetchListedItems(listedPage);
  }, [activeTab, listedPage, fetchListedItems]);

  useEffect(() => {
    if (activeTab === 'sold') fetchSoldItems(soldPage);
  }, [activeTab, soldPage, fetchSoldItems]);

  useEffect(() => {
    if (syncTick === 0 || syncTick === lastSyncRef.current) return;
    lastSyncRef.current = syncTick;
    if (activeTab === 'listed') {
      fetchListedItems(listedPage, 10, { silent: true });
    } else {
      fetchSoldItems(soldPage, 10, { silent: true });
    }
  }, [syncTick, activeTab, listedPage, soldPage, fetchListedItems, fetchSoldItems]);

  const handleEdit = (productId) => {
    navigate(`/start-selling?edit=${productId}`);
  };

  const handleDelete = async (productId) => {
    const confirmed = window.confirm('Delete this product? This cannot be undone.');
    if (!confirmed) {
      return;
    }

    try {
      await deleteProduct(productId);
      toast.success('Product deleted successfully.');
      navigate('/listed-items');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete product.');
    }
  };

  const handleShipment = async (orderId) => {
    setShippingOrderId(orderId);
    try {
      await shipOrder(orderId);
      toast.success("Order has been shipped (simulated).");
      fetchSoldItems(); // Re-fetch to update status
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to ship order.");
    } finally {
      setShippingOrderId(null);
    }
  };

  if (loading || loadingSoldItems) {
    return (
      <div className={styles.loadingContainer}>
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-purple-500"></div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className="max-w-7xl mx-auto">
        <div className={styles.header}>
          <h1 className={styles.title}>
            <Package className="text-purple-500" /> Listed Items
          </h1>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <Link to="/start-selling">
              <Button className="bg-purple-600 hover:bg-purple-700 text-white text-xs sm:text-sm px-3.5 py-2 sm:px-4 sm:py-2">
                List More Products <ArrowRight className="ml-1.5 sm:ml-2 h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </Button>
            </Link>
            <button
              onClick={() => {
                if (activeTab === 'listed') fetchListedItems(listedPage);
                else fetchSoldItems(soldPage);
              }}
              className={`p-2 rounded-full transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 sm:w-5 sm:h-5 ${loading || loadingSoldItems ? 'animate-spin' : ''}`} />
            </button>
            <span className={styles.itemCount}>
              {activeTab === 'listed' ? `${listedPagination?.total ?? items.length} Listed` : `${soldPagination?.total ?? soldItems.length} Sold`}
            </span>
          </div>
        </div>

        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative mb-6" role="alert">
            <strong className="font-bold">Error!</strong>
            <span className="block sm:inline"> {error}</span>
          </div>
        )}

        <div className="flex justify-center mb-8 px-2">
          <Button
            onClick={() => setActiveTab('listed')}
            className={`px-4 sm:px-6 py-2 sm:py-3 text-xs sm:text-sm rounded-l-lg font-semibold transition-colors duration-200 border-r ${isDark ? 'border-gray-600' : 'border-gray-300'} ${
              activeTab === 'listed'
                ? 'bg-purple-600 text-white hover:bg-purple-700'
                : `${isDark ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`
            }`}
          >
            <Package className="mr-1.5 sm:mr-2 h-3.5 w-3.5 sm:h-4 sm:w-4" /> Listed ({listedPagination?.total ?? items.length})
          </Button>
          <Button
            onClick={() => setActiveTab('sold')}
            className={`px-4 sm:px-6 py-2 sm:py-3 text-xs sm:text-sm rounded-r-lg font-semibold transition-colors duration-200 ${
              activeTab === 'sold'
                ? 'bg-purple-600 text-white hover:bg-purple-700'
                : `${isDark ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`
            }`}
          >
            <DollarSign className="mr-1.5 sm:mr-2 h-3.5 w-3.5 sm:h-4 sm:w-4" /> Sold ({soldPagination?.total ?? soldItems.length})
          </Button>
        </div>

        {activeTab === 'listed' && (
          items.length === 0 ? (
          <div className={styles.emptyStateContainer}>
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-purple-100 text-purple-500 mb-6">
              <Package size={40} />
            </div>
            <h2 className="text-2xl font-bold mb-2">No items listed yet</h2>
            <p className={styles.emptyStateText}>
              You haven't listed any items for auction. Start selling today!
            </p>
            <Link to="/start-selling">
              <Button className="bg-purple-600 hover:bg-purple-700 text-white">
                Start Selling <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
        ) : (
          <div className={styles.grid}>
            {items.map((item) => {
              const detailPath =
                item.auctionId && (item.reviewStatus === 'approved' || item.status === 'cancelled')
                  ? `/auction/${item.auctionId}`
                  : null;
              const cardNavProps = getCardNavigationProps(detailPath, navigate);
              return (
              <div
                key={item._id}
                {...cardNavProps}
                className={`${styles.card} ${detailPath ? 'cursor-pointer' : ''}`}
              >
                <div className={styles.imageContainer}>
                  <span className={`${styles.statusBadge} ${getStatusBadgeClass(item.status)}`}>
                    {getStatusLabel(item.status)}
                  </span>
                  <img src={item.image || item.images?.[0]?.url || item.images?.[0]?.thumbnailUrl || 'https://via.placeholder.com/400x300'} alt={item.title} className={styles.image} />
                </div>
                <div className={styles.content}>
                  <h3 className={styles.itemTitle}>{item.title}</h3>
                  {item.status === 'under_review' && (
                    <p className={styles.label}>Pending admin approval</p>
                  )}
                  {item.status === 'rejected' && (
                    <div className={`mt-2 p-2.5 rounded-lg border text-xs ${isDark ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                      <p className="font-semibold">Rejected by admin</p>
                      {item.rejectionReason && (
                        <p className="mt-0.5 break-words">Reason: {item.rejectionReason}</p>
                      )}
                      <p className="mt-1 opacity-80">Edit and save to resubmit for approval.</p>
                    </div>
                  )}
                  {item.status === 'cancelled' && (
                    <div className={`mt-2 p-2.5 rounded-lg border text-xs ${isDark ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                      <p className="font-semibold">Auction cancelled by admin</p>
                      {item.cancelReason && (
                        <p className="mt-0.5 break-words">Reason: {item.cancelReason}</p>
                      )}
                    </div>
                  )}
                  {item.status === 'upcoming' && (
                    <p className={styles.label}>Approved • Starts {formatDateTime(item.startAuctionAt)}</p>
                  )}
                  {item.status === 'live' && (
                    <p className={styles.label}>Approved • Auction is live</p>
                  )}
                  {item.status === 'ended' && (
                    <p className={styles.label}>Auction ended on {formatDateTime(item.endAuctionAt)}</p>
                  )}
                  <div className="flex justify-between items-end mt-4">
                    <div>
                      <p className={styles.label}>Current Bid</p>
                      <p className={styles.price}>Rs {item.currentBid || item.startingBid || item.price || 0}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className={styles.actionButton}
                        disabled={!item.canEdit}
                        title={
                          item.status === 'rejected'
                            ? 'Edit and resubmit for approval'
                            : item.canEdit
                              ? 'Editable while under review'
                              : 'Approved listings cannot be modified'
                        }
                        onClick={() => handleEdit(item._id)}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className={styles.actionButton}
                        disabled={!item.canEdit || deletingProductId === item._id}
                        title={item.canEdit ? 'Delete listing' : 'Approved listings cannot be deleted'}
                        onClick={() => handleDelete(item._id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      {item.auctionId && (item.reviewStatus === 'approved' || item.status === 'cancelled') && (
                        <Link to={`/auction/${item.auctionId}`}>
                          <Button size="sm" variant="outline" className={styles.actionButton}>View</Button>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        )
      )}
        {activeTab === 'listed' && !loading && (listedPagination?.totalPages || 0) > 1 && (
          <nav className="mt-8 flex items-center justify-center gap-4" aria-label="Listed items pages">
            <button
              type="button"
              disabled={listedPage <= 1}
              onClick={() => setListedPage((prev) => Math.max(1, prev - 1))}
              className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isDark ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Previous
            </button>
            <span aria-live="polite" className={`text-xs sm:text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
              Page {listedPagination.page} of {listedPagination.totalPages}
            </span>
            <button
              type="button"
              disabled={listedPage >= listedPagination.totalPages}
              onClick={() => setListedPage((prev) => Math.min(listedPagination.totalPages, prev + 1))}
              className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isDark ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Next
            </button>
          </nav>
        )}
        {activeTab === 'sold' && (
          soldItems.length === 0 ? (
            <div className={styles.emptyStateContainer}>
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-purple-100 text-purple-500 mb-6">
                <DollarSign size={40} />
              </div>
              <h2 className="text-2xl font-bold mb-2">No sold items yet</h2>
              <p className={styles.emptyStateText}>
                Once a buyer pays for a won auction, it will appear here.
              </p>
            </div>
          ) : (
            <div className={styles.grid}>
              {soldItems.map((order) => (
                <Link to={`/order/${order._id}`} key={order._id} className={styles.card}>
                  <div className={styles.imageContainer}>
                    <span className={`${styles.statusBadge} ${getStatusBadgeClass(order.status)}`}>
                      {getStatusLabel(order.status)}
                    </span>
                    <img src={order.itemDetails?.image || 'https://via.placeholder.com/400x300'} alt={order.itemDetails?.title} className={styles.image} />
                  </div>
                  <div className={styles.content}>
                    <h3 className={styles.itemTitle}>{order.itemDetails?.title}</h3>
                    <div className="flex justify-between items-end mt-4">
                      <div>
                        <p className={styles.label}>Sold For</p>
                        <p className={styles.price}>Rs {order.amount}</p>
                      </div>
                      <div className="flex gap-2">
                        {order.status === 'paid' && (
                          <Button size="sm" onClick={(e) => { e.preventDefault(); handleShipment(order._id); }} disabled={shippingOrderId === order._id}>
                            {shippingOrderId === order._id ? 'Shipping...' : <><Truck className="mr-2 h-4 w-4" /> Ship Item</>}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )
        )}
        {activeTab === 'sold' && !loadingSoldItems && (soldPagination?.totalPages || 0) > 1 && (
          <nav className="mt-8 flex items-center justify-center gap-4" aria-label="Sold items pages">
            <button
              type="button"
              disabled={soldPage <= 1}
              onClick={() => setSoldPage((prev) => Math.max(1, prev - 1))}
              className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isDark ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Previous
            </button>
            <span aria-live="polite" className={`text-xs sm:text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
              Page {soldPagination.page} of {soldPagination.totalPages}
            </span>
            <button
              type="button"
              disabled={soldPage >= soldPagination.totalPages}
              onClick={() => setSoldPage((prev) => Math.min(soldPagination.totalPages, prev + 1))}
              className={`rounded-lg border px-4 py-2 text-xs sm:text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isDark ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Next
            </button>
          </nav>
        )}
      </div>
    </div>
  );
};

export default ListedItems;
