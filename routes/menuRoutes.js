import express from 'express';
import { menuStore } from '../data/store.js';
import { requireAdmin } from '../utils/adminAuth.js';

export function createMenuRouter(io) {
  const router = express.Router();

  // GET /api/menu - list all menu items
  router.get('/', async (req, res, next) => {
    try {
      const items = await menuStore.findAll();
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/menu - create new menu item
  router.post('/', requireAdmin, async (req, res, next) => {
    try {
      const { name, category, description, price, isVeg, image, inStock, prepTimeMins } = req.body;
      if (!name || !category || !description || price === undefined || Number(price) < 0) {
        return res.status(400).json({ message: 'Name, category, description, and valid price are required.' });
      }
      const created = await menuStore.create({
        name: String(name).trim(),
        category,
        description: String(description).trim(),
        price: Number(price),
        isVeg: Boolean(isVeg),
        image: image ? String(image).trim() : '',
        inStock: inStock !== undefined ? Boolean(inStock) : true,
        prepTimeMins: prepTimeMins ? Number(prepTimeMins) : 15,
      });
      io.emit('menu:updated', { action: 'created', item: created });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  // PUT /api/menu/:id - update menu item
  router.put('/:id', requireAdmin, async (req, res, next) => {
    try {
      const updates = { ...req.body };
      if (updates.price !== undefined) updates.price = Number(updates.price);
      if (updates.prepTimeMins !== undefined) updates.prepTimeMins = Number(updates.prepTimeMins);

      const updated = await menuStore.updateById(req.params.id, updates);
      if (!updated) {
        return res.status(404).json({ message: 'Menu item not found.' });
      }
      io.emit('menu:updated', { action: 'updated', item: updated });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/menu/:id/stock - toggle or set inStock status
  router.patch('/:id/stock', requireAdmin, async (req, res, next) => {
    try {
      const existing = await menuStore.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: 'Menu item not found.' });
      }
      const nextStock = req.body.inStock !== undefined ? Boolean(req.body.inStock) : !existing.inStock;
      const updated = await menuStore.updateById(req.params.id, { inStock: nextStock });
      io.emit('menu:updated', { action: 'stock', item: updated });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/menu/:id - delete menu item
  router.delete('/:id', requireAdmin, async (req, res, next) => {
    try {
      const removed = await menuStore.deleteById(req.params.id);
      if (!removed) {
        return res.status(404).json({ message: 'Menu item not found.' });
      }
      io.emit('menu:updated', { action: 'deleted', itemId: req.params.id });
      res.json({ message: 'Menu item deleted.', item: removed });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/menu/seed - reset menu to curated defaults
  router.post('/seed', requireAdmin, async (req, res, next) => {
    try {
      const items = await menuStore.resetToSeed();
      io.emit('menu:updated', { action: 'seeded' });
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
