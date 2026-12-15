import cron from 'node-cron';
import orderModel from '../models/order.model.js';
import { getOrderPaymentCutoffDate } from '../constants/order.constants.js';

/**
 * Expires pending_payment orders past their 1-week (7-day) payment window.
 */
export const expireOverdueOrders = async (now = new Date()) => {
  const cutoffDate = getOrderPaymentCutoffDate(now.getTime());

  const result = await orderModel.updateMany(
    {
      status: 'pending_payment',
      $or: [
        { paymentExpiresAt: { $lte: now } },
        // Backward compatibility for orders created before paymentExpiresAt was introduced.
        { paymentExpiresAt: null, createdAt: { $lt: cutoffDate } },
      ],
    },
    {
      $set: { status: 'cancelled_unpaid' },
    },
  );

  if (result.modifiedCount > 0) {
    console.log(
      `[CRON] Successfully cancelled ${result.modifiedCount} unpaid orders that exceeded the 7-day timeout.`,
    );
    // Note: In a fully complete system, we might also want to publish an event here
    // to penalize the user (unpaid strike) and free the auction in the features service.
  } else {
    console.log('[CRON] No orders to expire at this time.');
  }

  return result;
};

const startExpireOrdersCron = () => {
  // Run every hour at the top of the hour
  cron.schedule('0 * * * *', async () => {
    console.log('[CRON] Running expireOrders job...');
    try {
      await expireOverdueOrders();
    } catch (error) {
      console.error('[CRON] Error expiring orders:', error);
    }
  });
};

export default startExpireOrdersCron;
