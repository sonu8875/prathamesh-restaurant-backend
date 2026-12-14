import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import MenuItem from '../models/MenuItem.js';
import Order from '../models/Order.js';
import Review from '../models/Review.js';
import Settings from '../models/Settings.js';
import { isMongoConnected } from '../config/db.js';
import { INITIAL_MENU_ITEMS } from './seedMenu.js';
import { hashPin } from '../utils/adminAuth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FALLBACK_DB_PATH = path.join(__dirname, 'db.json');

function genId() {
  return crypto.randomBytes(12).toString('hex');
}

function readLocalDb() {
  try {
    if (!fs.existsSync(FALLBACK_DB_PATH)) {
      const initial = { menuItems: [], orders: [], reviews: [] };
      fs.writeFileSync(FALLBACK_DB_PATH, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(FALLBACK_DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      menuItems: Array.isArray(parsed.menuItems) ? parsed.menuItems : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      settings: parsed.settings || null,
    };
  } catch {
    return { menuItems: [], orders: [], reviews: [] };
  }
}

function writeLocalDb(data) {
  fs.writeFileSync(FALLBACK_DB_PATH, JSON.stringify(data, null, 2));
}

function normalizeDoc(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  if (obj._id) obj._id = String(obj._id);
  return obj;
}

export async function ensureInitialMenuSeed() {
  if (isMongoConnected()) {
    const count = await MenuItem.countDocuments();
    if (count === 0) {
      await MenuItem.insertMany(INITIAL_MENU_ITEMS);
      console.log(`Seeded ${INITIAL_MENU_ITEMS.length} menu items into MongoDB.`);
    }
    return;
  }

  const db = readLocalDb();
  if (db.menuItems.length === 0) {
    const now = new Date().toISOString();
    db.menuItems = INITIAL_MENU_ITEMS.map((item) => ({
      _id: genId(),
      ...item,
      createdAt: now,
      updatedAt: now,
    }));
    writeLocalDb(db);
    console.log(`Seeded ${INITIAL_MENU_ITEMS.length} menu items into local fallback DB.`);
  }
}

export const menuStore = {
  async findAll() {
    if (isMongoConnected()) {
      const items = await MenuItem.find().sort({ category: 1, createdAt: 1 });
      return items.map(normalizeDoc);
    }
    const db = readLocalDb();
    return [...db.menuItems];
  },

  async findById(id) {
    if (isMongoConnected()) {
      const doc = await MenuItem.findById(id);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    return db.menuItems.find((item) => item._id === id) || null;
  },

  async create(payload) {
    if (isMongoConnected()) {
      const doc = await MenuItem.create(payload);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const now = new Date().toISOString();
    const newItem = {
      _id: genId(),
      inStock: true,
      isVeg: true,
      prepTimeMins: 15,
      image: '',
      ...payload,
      createdAt: now,
      updatedAt: now,
    };
    db.menuItems.push(newItem);
    writeLocalDb(db);
    return newItem;
  },

  async updateById(id, updates) {
    if (isMongoConnected()) {
      const doc = await MenuItem.findByIdAndUpdate(id, updates, {
        new: true,
        runValidators: true,
      });
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const idx = db.menuItems.findIndex((item) => item._id === id);
    if (idx === -1) return null;
    db.menuItems[idx] = {
      ...db.menuItems[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    writeLocalDb(db);
    return db.menuItems[idx];
  },

  async deleteById(id) {
    if (isMongoConnected()) {
      const doc = await MenuItem.findByIdAndDelete(id);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const idx = db.menuItems.findIndex((item) => item._id === id);
    if (idx === -1) return null;
    const [removed] = db.menuItems.splice(idx, 1);
    writeLocalDb(db);
    return removed;
  },

  async resetToSeed() {
    if (isMongoConnected()) {
      await MenuItem.deleteMany({});
      const docs = await MenuItem.insertMany(INITIAL_MENU_ITEMS);
      return docs.map(normalizeDoc);
    }
    const db = readLocalDb();
    const now = new Date().toISOString();
    db.menuItems = INITIAL_MENU_ITEMS.map((item) => ({
      _id: genId(),
      ...item,
      createdAt: now,
      updatedAt: now,
    }));
    writeLocalDb(db);
    return db.menuItems;
  },
};

export const orderStore = {
  async findAll(filter = {}) {
    if (isMongoConnected()) {
      const query = {};
      if (filter.tableNumber !== undefined) query.tableNumber = filter.tableNumber;
      if (filter.status) query.status = filter.status;
      if (filter.activeOnly) query.status = { $ne: 'Completed' };
      const docs = await Order.find(query).sort({ createdAt: -1 });
      return docs.map(normalizeDoc);
    }
    const db = readLocalDb();
    let list = [...db.orders];
    if (filter.tableNumber !== undefined) {
      list = list.filter((o) => Number(o.tableNumber) === Number(filter.tableNumber));
    }
    if (filter.status) {
      list = list.filter((o) => o.status === filter.status);
    }
    if (filter.activeOnly) {
      list = list.filter((o) => o.status !== 'Completed');
    }
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async findById(id) {
    if (isMongoConnected()) {
      const doc = await Order.findById(id);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    return db.orders.find((o) => o._id === id) || null;
  },

  async create(payload) {
    if (isMongoConnected()) {
      const doc = await Order.create(payload);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const now = new Date().toISOString();
    const order = {
      _id: genId(),
      notes: '',
      sentToKitchenAt: null,
      readyAt: null,
      servedAt: null,
      completedAt: null,
      reviewSubmitted: false,
      reviewDismissed: false,
      ...payload,
      createdAt: now,
      updatedAt: now,
    };
    db.orders.unshift(order);
    writeLocalDb(db);
    return order;
  },

  async updateById(id, updates) {
    if (isMongoConnected()) {
      const doc = await Order.findByIdAndUpdate(id, updates, {
        new: true,
        runValidators: true,
      });
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const idx = db.orders.findIndex((o) => o._id === id);
    if (idx === -1) return null;
    db.orders[idx] = {
      ...db.orders[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    writeLocalDb(db);
    return db.orders[idx];
  },
};

export const reviewStore = {
  async findAll() {
    if (isMongoConnected()) {
      const docs = await Review.find().sort({ createdAt: -1 });
      return docs.map(normalizeDoc);
    }
    const db = readLocalDb();
    return [...db.reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async findByOrderId(orderId) {
    if (isMongoConnected()) {
      const doc = await Review.findOne({ orderId });
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    return db.reviews.find((r) => r.orderId === orderId) || null;
  },

  async create(payload) {
    if (isMongoConnected()) {
      const doc = await Review.create(payload);
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    const now = new Date().toISOString();
    const review = {
      _id: genId(),
      comment: '',
      ...payload,
      createdAt: now,
      updatedAt: now,
    };
    db.reviews.unshift(review);
    writeLocalDb(db);
    return review;
  },
};

function getDefaultSettings() {
  return {
    key: 'default',
    hotelName: process.env.MERCHANT_NAME || 'Saffron & Stone Hotel',
    upiId: process.env.MERCHANT_UPI_ID || 'saffronstone@okicici',
    upiMerchantName: process.env.MERCHANT_NAME || 'Saffron & Stone Hotel',
    adminPinHash: hashPin(process.env.ADMIN_PIN || '1234'),
  };
}

export const settingsStore = {
  async get() {
    if (isMongoConnected()) {
      let doc = await Settings.findOne({ key: 'default' });
      if (!doc) {
        doc = await Settings.create(getDefaultSettings());
      }
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    if (!db.settings) {
      db.settings = {
        ...getDefaultSettings(),
        updatedAt: new Date().toISOString(),
      };
      writeLocalDb(db);
    }
    return db.settings;
  },

  async update(updates) {
    const current = await this.get();
    if (isMongoConnected()) {
      const doc = await Settings.findOneAndUpdate(
        { key: 'default' },
        { ...updates },
        { new: true, upsert: true }
      );
      return normalizeDoc(doc);
    }
    const db = readLocalDb();
    db.settings = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    writeLocalDb(db);
    return db.settings;
  },
};
