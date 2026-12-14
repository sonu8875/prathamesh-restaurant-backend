import express from 'express';
import { settingsStore } from '../data/store.js';
import {
  hashPin,
  requireAdmin,
  signAdminToken,
  verifyAdminToken,
  verifyPin,
} from '../utils/adminAuth.js';

export function createAdminRouter(io) {
  const router = express.Router();

  // POST /api/admin/login - verify Admin PIN and return signed token
  router.post('/login', async (req, res, next) => {
    try {
      const { pin } = req.body;
      if (!pin) {
        return res.status(400).json({ message: 'Admin PIN is required.' });
      }
      const settings = await settingsStore.get();
      if (!verifyPin(pin, settings.adminPinHash)) {
        return res.status(401).json({ message: 'Incorrect Admin PIN.' });
      }
      const token = signAdminToken();
      res.json({ token });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/admin/session - check if current token is valid
  router.get('/session', (req, res) => {
    const token = req.headers['x-admin-token'];
    res.json({ authenticated: verifyAdminToken(token) });
  });

  // GET /api/settings - public restaurant & UPI info (never exposes PIN hash)
  router.get('/settings', async (req, res, next) => {
    try {
      const settings = await settingsStore.get();
      res.json({
        hotelName: settings.hotelName,
        upiId: settings.upiId,
        upiMerchantName: settings.upiMerchantName,
      });
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/settings - update restaurant UPI ID, name, or Admin PIN
  router.put('/settings', requireAdmin, async (req, res, next) => {
    try {
      const { hotelName, upiId, upiMerchantName, currentPin, newPin } = req.body;
      const updates = {};

      if (hotelName !== undefined) {
        const trimmed = String(hotelName).trim();
        if (!trimmed) return res.status(400).json({ message: 'Hotel name cannot be empty.' });
        updates.hotelName = trimmed;
      }

      if (upiId !== undefined) {
        const trimmedUpi = String(upiId).trim();
        if (!trimmedUpi || !trimmedUpi.includes('@')) {
          return res.status(400).json({ message: 'Please enter a valid UPI ID (e.g. hotel@okicici).' });
        }
        updates.upiId = trimmedUpi;
      }

      if (upiMerchantName !== undefined) {
        const trimmedMerchant = String(upiMerchantName).trim();
        if (!trimmedMerchant) {
          return res.status(400).json({ message: 'Merchant display name cannot be empty.' });
        }
        updates.upiMerchantName = trimmedMerchant;
      }

      if (newPin !== undefined && String(newPin).trim() !== '') {
        const current = await settingsStore.get();
        if (!currentPin || !verifyPin(currentPin, current.adminPinHash)) {
          return res.status(401).json({ message: 'Current PIN is incorrect.' });
        }
        const cleanedNewPin = String(newPin).trim();
        if (!/^\d{4,8}$/.test(cleanedNewPin)) {
          return res.status(400).json({ message: 'New PIN must be 4 to 8 digits.' });
        }
        updates.adminPinHash = hashPin(cleanedNewPin);
      }

      const saved = await settingsStore.update(updates);
      const publicSettings = {
        hotelName: saved.hotelName,
        upiId: saved.upiId,
        upiMerchantName: saved.upiMerchantName,
      };
      io.emit('settings:updated', publicSettings);
      res.json({ ...publicSettings, pinUpdated: Boolean(updates.adminPinHash) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
