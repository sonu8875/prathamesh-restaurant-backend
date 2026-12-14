import express from 'express';
import { menuStore, orderStore, reviewStore } from '../data/store.js';
import { requireAdmin, verifyAdminToken } from '../utils/adminAuth.js';

const VALID_STATUSES = ['Order Received', 'Preparing', 'Ready', 'Served', 'Completed'];

export function createOrderRouter(io) {
  const router = express.Router();
  const gstRate = Number(process.env.GST_RATE || 0.05);

  // GET /api/orders - list orders with optional ?table=N, ?status=..., ?active=true
  router.get('/', async (req, res, next) => {
    try {
      const filter = {};
      if (req.query.table) filter.tableNumber = Number(req.query.table);
      if (req.query.status) filter.status = req.query.status;
      if (req.query.active === 'true') filter.activeOnly = true;

      const orders = await orderStore.findAll(filter);
      res.json(orders);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/orders/table/:tableNumber/latest - latest order for a customer table
  router.get('/table/:tableNumber/latest', async (req, res, next) => {
    try {
      const tableNumber = Number(req.params.tableNumber);
      if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 20) {
        return res.status(400).json({ message: 'Table number must be between 1 and 20.' });
      }
      const orders = await orderStore.findAll({ tableNumber });
      if (orders.length === 0) return res.json(null);

      // Return the most recent active order if any
      const active = orders.find((o) => o.status !== 'Completed');
      if (active) return res.json(active);

      // Only check the single most recent order for pending review (within last 15 mins)
      const latest = orders[0];
      if (
        latest &&
        latest.status === 'Completed' &&
        !latest.reviewSubmitted &&
        !latest.reviewDismissed
      ) {
        const completedTime = new Date(latest.completedAt || latest.updatedAt || latest.createdAt).getTime();
        const within15Mins = Date.now() - completedTime < 15 * 60 * 1000;
        if (within15Mins) {
          return res.json(latest);
        }
      }

      return res.json(null);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/orders/:id - single order
  router.get('/:id', async (req, res, next) => {
    try {
      const order = await orderStore.findById(req.params.id);
      if (!order) return res.status(404).json({ message: 'Order not found.' });
      res.json(order);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/orders - place a new table order
  router.post('/', async (req, res, next) => {
    try {
      const { tableNumber, items, paymentMethod, notes, utrNumber } = req.body;
      const parsedTable = Number(tableNumber);

      if (!Number.isInteger(parsedTable) || parsedTable < 1 || parsedTable > 20) {
        return res.status(400).json({ message: 'Valid table number (1-20) is required.' });
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: 'Cart cannot be empty.' });
      }
      if (!['Pay Online (UPI/Card)', 'Pay at Counter (Cash)'].includes(paymentMethod)) {
        return res.status(400).json({ message: 'Invalid payment method.' });
      }

      const cleanedUtr = utrNumber ? String(utrNumber).trim().slice(0, 30) : '';
      if (paymentMethod === 'Pay Online (UPI/Card)' && cleanedUtr.length < 4) {
        return res.status(400).json({
          message: 'Please enter your UPI Reference / UTR number (at least 4 characters) after paying.',
        });
      }

      const menuItems = await menuStore.findAll();
      const menuMap = new Map(menuItems.map((m) => [m._id, m]));

      const verifiedItems = [];
      for (const entry of items) {
        const menuItem = menuMap.get(String(entry.menuItemId));
        if (!menuItem) {
          return res.status(400).json({ message: `Menu item not found: ${entry.name || entry.menuItemId}` });
        }
        if (!menuItem.inStock) {
          return res.status(400).json({ message: `${menuItem.name} is currently out of stock.` });
        }
        const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
        verifiedItems.push({
          menuItemId: menuItem._id,
          name: menuItem.name,
          price: menuItem.price,
          quantity: qty,
          isVeg: menuItem.isVeg,
        });
      }

      const subtotal = verifiedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const gstAmount = Math.round(subtotal * gstRate * 100) / 100;
      const totalAmount = Math.round((subtotal + gstAmount) * 100) / 100;

      const paymentStatus =
        paymentMethod === 'Pay Online (UPI/Card)' ? 'Pending Verification' : 'Pending';
      const orderNumber = `T${String(parsedTable).padStart(2, '0')}-${Date.now().toString().slice(-4)}`;

      const created = await orderStore.create({
        orderNumber,
        tableNumber: parsedTable,
        items: verifiedItems,
        subtotal,
        gstRate,
        gstAmount,
        totalAmount,
        paymentMethod,
        paymentStatus,
        utrNumber: cleanedUtr,
        status: 'Order Received',
        notes: notes ? String(notes).trim() : '',
      });

      io.emit('order:created', created);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/orders/:id/status - update order workflow state
  router.patch('/:id/status', async (req, res, next) => {
    try {
      const { status, markPaid, paymentStatus } = req.body;
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: `Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}` });
      }

      // Kitchen Display marks Ready without Admin PIN; Admin actions require valid PIN token
      if (status !== 'Ready' && !verifyAdminToken(req.headers['x-admin-token'])) {
        return res.status(401).json({ message: 'Admin PIN authentication required.' });
      }

      const existing = await orderStore.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Order not found.' });

      const now = new Date().toISOString();
      const updates = { status };

      if (paymentStatus && ['Paid', 'Pending', 'Pending Verification'].includes(paymentStatus)) {
        updates.paymentStatus = paymentStatus;
      }

      if (status === 'Preparing' && !existing.sentToKitchenAt) {
        updates.sentToKitchenAt = now;
      } else if (status === 'Ready') {
        updates.readyAt = now;
      } else if (status === 'Served') {
        updates.servedAt = now;
      } else if (status === 'Completed') {
        updates.completedAt = now;
        if (markPaid !== false) {
          updates.paymentStatus = 'Paid';
        }
      }

      const updated = await orderStore.updateById(req.params.id, updates);
      io.emit('order:updated', updated);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/orders/:id/payment - update payment status (Paid / Pending / Pending Verification)
  router.patch('/:id/payment', requireAdmin, async (req, res, next) => {
    try {
      const { paymentStatus } = req.body;
      if (!['Paid', 'Pending', 'Pending Verification'].includes(paymentStatus)) {
        return res.status(400).json({
          message: 'Payment status must be Paid, Pending, or Pending Verification.',
        });
      }

      const updated = await orderStore.updateById(req.params.id, { paymentStatus });
      if (!updated) return res.status(404).json({ message: 'Order not found.' });

      io.emit('order:updated', updated);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/orders/:id/review - submit 1-5 star rating and short review
  router.post('/:id/review', async (req, res, next) => {
    try {
      const { rating, comment } = req.body;
      const numericRating = Number(rating);

      if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
        return res.status(400).json({ message: 'Rating must be between 1 and 5 stars.' });
      }

      const order = await orderStore.findById(req.params.id);
      if (!order) return res.status(404).json({ message: 'Order not found.' });

      const existingReview = await reviewStore.findByOrderId(order._id);
      if (existingReview || order.reviewSubmitted) {
        return res.status(409).json({ message: 'Review already submitted for this order.' });
      }

      const review = await reviewStore.create({
        orderId: order._id,
        tableNumber: order.tableNumber,
        rating: Math.round(numericRating),
        comment: comment ? String(comment).trim().slice(0, 500) : '',
      });

      const updatedOrder = await orderStore.updateById(order._id, { reviewSubmitted: true });
      io.emit('review:created', review);
      io.emit('order:updated', updatedOrder);

      res.status(201).json({ review, order: updatedOrder });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/orders/:id/review/dismiss - mark rating prompt skipped so it does not reappear
  router.post('/:id/review/dismiss', async (req, res, next) => {
    try {
      const updated = await orderStore.updateById(req.params.id, { reviewDismissed: true });
      if (!updated) return res.status(404).json({ message: 'Order not found.' });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
