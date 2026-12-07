import type { Request, Response, NextFunction } from 'express';
import {
  isEmailAllowed,
  verifySessionToken,
  type SessionUser,
} from '../services/authService.ts';

export interface AuthRequest extends Request {
  user?: SessionUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty authentication token.' });
    return;
  }

  const sessionUser = await verifySessionToken(token);
  if (!sessionUser) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
    return;
  }

  if (!isEmailAllowed(sessionUser.email)) {
    res.status(403).json({
      error: 'Access denied: Your email is not authorized for this workspace.',
    });
    return;
  }

  req.user = sessionUser;
  next();
};
