import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from './errorHandler';

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: 'admin' | 'user';
  };
}

export const authenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // ⚠️ TESTING ONLY: Bypass authentication if BYPASS_AUTH=true
    if (process.env.BYPASS_AUTH === 'true') {
      console.warn('⚠️  AUTH BYPASS ACTIVE - FOR TESTING ONLY!');
      req.user = {
        id: process.env.TEST_USER_ID || '00000000-0000-0000-0000-000000000001',
        email: process.env.TEST_USER_EMAIL || 'test@example.com',
        role: 'admin',
      };
      return next();
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('No token provided', 401, 'NO_TOKEN');
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, JWT_SECRET) as {
      sub: string;
      email: string;
      role: 'admin' | 'user';
    };

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role,
    };

    next();
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
    } else {
      next(new AppError('Invalid token', 401, 'INVALID_TOKEN'));
    }
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user || req.user.role !== 'admin') {
    return next(new AppError('Admin access required', 403, 'FORBIDDEN'));
  }
  next();
};

// Internal API key authentication for service-to-service communication
export const authenticateInternal = (req: Request, res: Response, next: NextFunction) => {
  const apiKey = req.headers['x-internal-api-key'];
  const expectedKey = process.env.INTERNAL_API_KEY;

  if (!expectedKey) {
    console.warn('INTERNAL_API_KEY not configured');
    return next();
  }

  if (apiKey !== expectedKey) {
    return next(new AppError('Invalid internal API key', 401, 'INVALID_INTERNAL_KEY'));
  }

  next();
};
