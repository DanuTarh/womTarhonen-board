import jwt from 'jsonwebtoken';
import { errorResponse } from '../utils/errors.js';

const JWT_SECRET = process.env.JWT_SECRET || 'devsecret';

export function auth(required = true) {
  return (req, res, next) => {
    const header = req.headers.authorization;
    if (!header) {
      if (!required) return next();
      return errorResponse(res, 401, 'NO_AUTH_HEADER', 'missing authorization header');
    }
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return errorResponse(res, 401, 'BAD_AUTH_FORMAT', 'invalid authorization format');
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      // payload: { sub, username, boards: [...] }
      req.user = payload;
      next();
    } catch (e) {
      return errorResponse(res, 401, 'INVALID_TOKEN', 'invalid or expired token');
    }
  };
}