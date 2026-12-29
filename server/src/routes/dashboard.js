import { Router } from 'express';
import { asyncHandler } from '../errors.js';
import { getDashboard } from '../services/dashboardService.js';

export function createDashboardRouter({ db, config }) {
  const router = Router();

  // GET /api/dashboard — overview for the authenticated user
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await getDashboard(db, config, req.auth));
    }),
  );

  return router;
}
