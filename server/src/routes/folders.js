import { Router } from 'express';
import { asyncHandler } from '../errors.js';
import { createFolder } from '../services/nodeService.js';

export function createFoldersRouter({ db }) {
  const router = Router();

  // POST /api/folders  { name, parentId? }
  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const { name, parentId, folderId } = req.body ?? {};
      const item = await createFolder(db, req.auth.userId, name, parentId ?? folderId);
      res.status(201).json(item);
    }),
  );

  return router;
}
