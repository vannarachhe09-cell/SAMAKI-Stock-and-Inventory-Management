import express, { type Request, type Response } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  claimFirstRunAdmin,
  getAuthStatus,
  loginWithPasscode,
} from '../services/authService.ts';
import {
  AppError,
  createOrder,
  createProduct,
  deleteOrder,
  getWorkspaceSnapshot,
  processDraftOrder,
  recordMovement,
  reverseMovement,
  seedSampleWorkspace,
  setProductArchived,
  updateOrder,
  updateProduct,
} from '../services/inventoryService.ts';

function handleRouteError(res: Response, error: unknown) {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  console.error('API Error:', error);
  res.status(500).json({
    error:
      error instanceof Error
        ? error.message
        : 'An unexpected server error occurred.',
  });
}

export function createApiRouter() {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  router.get('/auth/status', async (_req: Request, res: Response) => {
    try {
      const status = await getAuthStatus();
      res.json(status);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/auth/setup', async (req: Request, res: Response) => {
    try {
      const result = await claimFirstRunAdmin({
        email: req.body?.email ? String(req.body.email) : undefined,
        displayName: req.body?.displayName
          ? String(req.body.displayName)
          : undefined,
        password: String(req.body?.password ?? ''),
      });
      res.status(201).json(result);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const result = await loginWithPasscode({
        passcode: String(req.body?.passcode ?? ''),
        email: req.body?.email ? String(req.body.email) : undefined,
      });
      res.json(result);
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({ user: req.user });
  });

  router.post('/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  router.get(
    '/workspace',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const snapshot = await getWorkspaceSnapshot(req.user!.uid);
        res.json(snapshot);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/workspace/seed-sample',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const result = await seedSampleWorkspace(req.user!.uid);
        res.json(result);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/products',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const product = await createProduct(req.user!.uid, {
          sku: String(req.body.sku ?? ''),
          name: String(req.body.name ?? ''),
          category: String(req.body.category ?? ''),
          section: req.body.section ? String(req.body.section) : null,
          equipment: req.body.equipment ? String(req.body.equipment) : null,
          unit: req.body.unit ? String(req.body.unit) : null,
          storageCondition: req.body.storageCondition
            ? String(req.body.storageCondition)
            : null,
          brandName: req.body.brandName ? String(req.body.brandName) : null,
          supplier: req.body.supplier ? String(req.body.supplier) : null,
          expiryTracking: req.body.expiryTracking
            ? String(req.body.expiryTracking)
            : null,
          expiryDate: req.body.expiryDate ? String(req.body.expiryDate) : null,
          openingStock: Number(req.body.openingStock),
          reorderLevel: Number(req.body.reorderLevel),
          maximumStock:
            req.body.maximumStock !== null &&
            req.body.maximumStock !== undefined &&
            req.body.maximumStock !== ''
              ? Number(req.body.maximumStock)
              : null,
          unitCostCents: Number(req.body.unitCostCents),
        });
        res.status(201).json(product);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.put(
    '/products/:id',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid product ID.' });
          return;
        }
        const product = await updateProduct(req.user!.uid, id, {
          sku: String(req.body.sku ?? ''),
          name: String(req.body.name ?? ''),
          category: String(req.body.category ?? ''),
          section: req.body.section ? String(req.body.section) : null,
          equipment: req.body.equipment ? String(req.body.equipment) : null,
          unit: req.body.unit ? String(req.body.unit) : null,
          storageCondition: req.body.storageCondition
            ? String(req.body.storageCondition)
            : null,
          brandName: req.body.brandName ? String(req.body.brandName) : null,
          supplier: req.body.supplier ? String(req.body.supplier) : null,
          expiryTracking: req.body.expiryTracking
            ? String(req.body.expiryTracking)
            : null,
          expiryDate: req.body.expiryDate ? String(req.body.expiryDate) : null,
          openingStock: Number(req.body.openingStock),
          reorderLevel: Number(req.body.reorderLevel),
          maximumStock:
            req.body.maximumStock !== null &&
            req.body.maximumStock !== undefined &&
            req.body.maximumStock !== ''
              ? Number(req.body.maximumStock)
              : null,
          unitCostCents: Number(req.body.unitCostCents),
        });
        res.json(product);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.patch(
    '/products/:id/archive',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid product ID.' });
          return;
        }
        const archived = Boolean(req.body.archived);
        const product = await setProductArchived(req.user!.uid, id, archived);
        res.json(product);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/movements',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const movement = await recordMovement(req.user!.uid, {
          productId: Number(req.body.productId),
          type: req.body.type,
          quantity: Number(req.body.quantity),
          movementDate: String(req.body.movementDate ?? ''),
          reference:
            req.body.reference !== undefined ? String(req.body.reference) : '',
          notes: req.body.notes !== undefined ? String(req.body.notes) : '',
          idempotencyKey:
            req.body.idempotencyKey !== undefined
              ? String(req.body.idempotencyKey)
              : undefined,
        });
        res.status(201).json(movement);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/movements/:id/reverse',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid movement ID.' });
          return;
        }
        const reversal = await reverseMovement(
          req.user!.uid,
          id,
          req.body.notes !== undefined ? String(req.body.notes) : undefined
        );
        res.status(201).json(reversal);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/orders',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const items = Array.isArray(req.body.items)
          ? req.body.items.map((i: Record<string, unknown>) => ({
              productId: Number(i.productId),
              quantity: Number(i.quantity),
              unitCostCents: Number(i.unitCostCents),
            }))
          : [];

        const result = await createOrder(req.user!.uid, {
          orderType: req.body.orderType,
          partyName: String(req.body.partyName ?? ''),
          orderDate: String(req.body.orderDate ?? ''),
          notes: req.body.notes !== undefined ? String(req.body.notes) : '',
          items,
          saveAsDraft: Boolean(req.body.saveAsDraft),
        });
        res.status(201).json(result);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.put(
    '/orders/:id',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }

        const items = Array.isArray(req.body.items)
          ? req.body.items.map((i: Record<string, unknown>) => ({
              productId: Number(i.productId),
              quantity: Number(i.quantity),
              unitCostCents: Number(i.unitCostCents),
            }))
          : [];

        const result = await updateOrder(req.user!.uid, id, {
          orderType: req.body.orderType,
          partyName: String(req.body.partyName ?? ''),
          orderDate: String(req.body.orderDate ?? ''),
          notes: req.body.notes !== undefined ? String(req.body.notes) : '',
          items,
          saveAsDraft: Boolean(req.body.saveAsDraft),
        });
        res.json(result);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.post(
    '/orders/:id/process',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        const result = await processDraftOrder(req.user!.uid, id);
        res.json(result);
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  router.delete(
    '/orders/:id',
    requireAuth,
    async (req: AuthRequest, res: Response) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        await deleteOrder(req.user!.uid, id);
        res.json({ deleted: true });
      } catch (error) {
        handleRouteError(res, error);
      }
    }
  );

  return router;
}
