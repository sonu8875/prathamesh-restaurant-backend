import express from 'express';
import { reviewStore } from '../data/store.js';

export function createReviewRouter() {
  const router = express.Router();

  // GET /api/reviews - list customer ratings & reviews
  router.get('/', async (req, res, next) => {
    try {
      const reviews = await reviewStore.findAll();
      res.json(reviews);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
