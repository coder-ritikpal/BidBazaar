import { jest } from '@jest/globals';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';

process.env.JWT_SECRET = 'test_jwt_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret';

const razorpayOrders = { create: jest.fn() };
await jest.unstable_mockModule('razorpay', () => ({
  default: jest.fn(() => ({ orders: razorpayOrders })),
}));

const { default: app } = await import('../../src/app.js');
const { default: Payment } = await import('../../src/models/payment.model.js');

const userToken = jwt.sign({ id: 'user-1', role: 'user' }, process.env.JWT_SECRET);
const otherToken = jwt.sign({ id: 'user-2', role: 'user' }, process.env.JWT_SECRET);

const webhookSignatureFor = (payloadObj) =>
  crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(JSON.stringify(payloadObj))
    .digest('hex');

describe('Payment failure tracking and retry handling', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  afterEach(async () => {
    delete global.fetch;
    await Payment.deleteMany({});
  });

  test('marks an active created payment intent as failed and rejects unauthorized or captured payments', async () => {
    await Payment.create([
      {
        orderId: 'o_fail',
        userId: 'user-1',
        razorpayOrderId: 'rzp_ord_f1',
        amount: 20500,
        status: 'created',
      },
      {
        orderId: 'o_cap',
        userId: 'user-1',
        razorpayOrderId: 'rzp_ord_c1',
        razorpayPaymentId: 'rzp_pay_c1',
        amount: 20500,
        status: 'captured',
      },
    ]);

    const otherRes = await request(app)
      .post('/api/payments/mark-failed')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ orderId: 'o_fail', razorpayOrderId: 'rzp_ord_f1', failureReason: 'Declined' });
    expect(otherRes.status).toBe(403);

    const capturedRes = await request(app)
      .post('/api/payments/mark-failed')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ orderId: 'o_cap', razorpayOrderId: 'rzp_ord_c1', failureReason: 'Late error' });
    expect(capturedRes.status).toBe(409);

    const failRes = await request(app)
      .post('/api/payments/mark-failed')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        orderId: 'o_fail',
        razorpayOrderId: 'rzp_ord_f1',
        razorpayPaymentId: 'rzp_pay_bad',
        failureReason: 'UPI declined in sandbox',
      });

    expect(failRes.status).toBe(200);
    expect(failRes.body.payment.status).toBe('failed');
    expect(failRes.body.payment.failureReason).toBe('UPI declined in sandbox');
  });

  test('creates a fresh Razorpay order when retrying a previously failed payment without E11000 collision', async () => {
    await Payment.create({
      orderId: 'o_retry',
      userId: 'user-1',
      razorpayOrderId: 'rzp_ord_old',
      razorpayPaymentId: 'rzp_pay_old',
      amount: 20500,
      status: 'failed',
      failureReason: 'Card declined',
    });

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: jest.fn().mockResolvedValue({
        order: {
          _id: 'o_retry',
          winnerId: 'user-1',
          status: 'pending_payment',
          amount: 100,
        },
      }),
    });
    razorpayOrders.create.mockResolvedValueOnce({ id: 'rzp_ord_fresh', amount: 20500 });

    const retryRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ orderId: 'o_retry' });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body).toEqual({
      id: 'rzp_ord_fresh',
      amount: 20500,
      currency: 'INR',
    });

    const refreshed = await Payment.findOne({ orderId: 'o_retry' });
    expect(refreshed.status).toBe('created');
    expect(refreshed.razorpayOrderId).toBe('rzp_ord_fresh');
    expect(refreshed.razorpayPaymentId).toBeUndefined();
    expect(refreshed.failureReason).toBeUndefined();
  });

  test('handles Razorpay payment.failed webhook without overwriting captured payments', async () => {
    await Payment.create([
      {
        orderId: 'o_wh_fail',
        userId: 'user-1',
        razorpayOrderId: 'rzp_ord_wh1',
        amount: 20500,
        status: 'created',
      },
      {
        orderId: 'o_wh_cap',
        userId: 'user-1',
        razorpayOrderId: 'rzp_ord_wh2',
        razorpayPaymentId: 'rzp_pay_ok',
        amount: 20500,
        status: 'captured',
      },
    ]);

    const failWebhookBody = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'rzp_pay_fail1',
            order_id: 'rzp_ord_wh1',
            error_description: 'Payment failed due to timeout',
            notes: { orderId: 'o_wh_fail', userId: 'user-1' },
          },
        },
      },
    };

    const res1 = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', webhookSignatureFor(failWebhookBody))
      .send(failWebhookBody);

    expect(res1.status).toBe(200);
    const updated1 = await Payment.findOne({ orderId: 'o_wh_fail' });
    expect(updated1.status).toBe('failed');
    expect(updated1.razorpayPaymentId).toBe('rzp_pay_fail1');
    expect(updated1.failureReason).toBe('Payment failed due to timeout');

    const capturedGuardBody = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'rzp_pay_late_fail',
            order_id: 'rzp_ord_wh2',
            error_description: 'Out of order event',
            notes: { orderId: 'o_wh_cap', userId: 'user-1' },
          },
        },
      },
    };

    const res2 = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', webhookSignatureFor(capturedGuardBody))
      .send(capturedGuardBody);

    expect(res2.status).toBe(200);
    const updated2 = await Payment.findOne({ orderId: 'o_wh_cap' });
    expect(updated2.status).toBe('captured');
  });
});
