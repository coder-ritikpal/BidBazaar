import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';

await jest.unstable_mockModule('razorpay', () => ({
  default: jest.fn(() => ({ orders: { create: jest.fn() } })),
}));

const { default: app } = await import('../../src/app.js');
const { default: Payment } = await import('../../src/models/payment.model.js');

const jwtSecret = process.env.JWT_SECRET || 'test_jwt_secret';
const userToken = jwt.sign({ id: 'user-1', role: 'user' }, jwtSecret);
const adminToken = jwt.sign({ id: 'admin-1', role: 'admin' }, jwtSecret);

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn().mockResolvedValue(data),
});

describe('Admin payment routes', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  afterEach(async () => {
    delete global.fetch;
    await Payment.deleteMany({});
  });

  test('rejects non-admin access to admin payment routes with 403', async () => {
    const listRes = await request(app)
      .get('/api/payments/admin')
      .set('Authorization', `Bearer ${userToken}`);
    expect(listRes.status).toBe(403);

    const reconcileRes = await request(app)
      .post('/api/payments/admin/o1/reconcile')
      .set('Authorization', `Bearer ${userToken}`);
    expect(reconcileRes.status).toBe(403);
  });

  test('returns payment records filtered by orderIds with aggregate stats and capturedOrderIds', async () => {
    await Payment.create([
      {
        orderId: 'o1',
        userId: 'buyer-1',
        razorpayOrderId: 'rzp_ord_1',
        razorpayPaymentId: 'rzp_pay_1',
        amount: 115000,
        status: 'captured',
      },
      {
        orderId: 'o2',
        userId: 'buyer-2',
        razorpayOrderId: 'rzp_ord_2',
        amount: 62500,
        status: 'created',
      },
    ]);

    const res = await request(app)
      .get('/api/payments/admin')
      .query({ orderIds: 'o1', includeCapturedIds: 'true' })
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.payments).toHaveLength(1);
    expect(res.body.payments[0].razorpayOrderId).toBe('rzp_ord_1');
    expect(res.body.stats).toEqual({
      total: 2,
      created: 1,
      captured: 1,
      failed: 0,
      totalCapturedPaise: 115000,
    });
    expect(res.body.capturedOrderIds).toEqual(['o1']);
  });

  test('reconciles a captured payment with the Cart service and rejects non-captured or missing payments', async () => {
    await Payment.create([
      {
        orderId: 'o_captured',
        userId: 'buyer-1',
        razorpayOrderId: 'rzp_ord_c',
        razorpayPaymentId: 'rzp_pay_c',
        amount: 50000,
        status: 'captured',
      },
      {
        orderId: 'o_created',
        userId: 'buyer-2',
        razorpayOrderId: 'rzp_ord_u',
        amount: 40000,
        status: 'created',
      },
    ]);

    const missingRes = await request(app)
      .post('/api/payments/admin/o_missing/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingRes.status).toBe(404);

    const createdRes = await request(app)
      .post('/api/payments/admin/o_created/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(createdRes.status).toBe(409);
    expect(global.fetch).not.toHaveBeenCalled();

    global.fetch.mockResolvedValueOnce(jsonResponse({ message: 'Payment successful!' }));

    const reconcileRes = await request(app)
      .post('/api/payments/admin/o_captured/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.message).toMatch(/reconciled and order marked as paid/i);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.objectContaining({ href: 'http://localhost:3003/api/orders/o_captured/pay' }),
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
