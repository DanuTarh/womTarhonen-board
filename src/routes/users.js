import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';  // ADD THIS LINE
import { prisma } from '../prisma.js';
import { errorResponse } from '../utils/errors.js';

export const usersRouter = express.Router();

const ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '10', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'devsecret';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '15m';
const REFRESH_EXPIRES = process.env.REFRESH_EXPIRES || '30d';

// POST /users  (registrering) - keep as is
usersRouter.post('/', async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (!username || !password) {
      return errorResponse(res, 400, 'VALIDATION_ERROR', 'username and password are required');
    }
    if (username.length < 3) {
      return errorResponse(res, 400, 'VALIDATION_ERROR', 'username must be at least 3 chars');
    }
    if (password.length < 6) {
      return errorResponse(res, 400, 'VALIDATION_ERROR', 'password must be at least 6 chars');
    }

    const hash = await bcrypt.hash(password, ROUNDS);

    const user = await prisma.user.create({
      data: { username: username.trim(), password: hash },
      select: { id: true, username: true, createdAt: true }
    });

    return res.status(201).json(user);
  } catch (err) {
    if (err.code === 'P2002') {
      return errorResponse(res, 409, 'USERNAME_TAKEN', 'username already exists');
    }
    console.error('[POST /users] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});

// POST /users/login - updated to return both tokens
usersRouter.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return errorResponse(res, 400, 'VALIDATION_ERROR', 'username and password required');
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: { id: true, username: true, password: true }
    });

    if (!user) {
      return errorResponse(res, 401, 'INVALID_CREDENTIALS', 'invalid username or password');
    }

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return errorResponse(res, 401, 'INVALID_CREDENTIALS', 'invalid username or password');
    }

    // Hämta boards användaren har tillgång till
    const memberships = await prisma.boardMembership.findMany({
      where: { userId: user.id },
      select: { boardId: true }
    });
    const boardIds = memberships.map(m => m.boardId);

    // Create access token (short-lived)
    const accessToken = jwt.sign(
      {
        sub: user.id,
        username: user.username,
        boards: boardIds
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES }
    );

    // Create refresh token (long-lived) - ADD NONCE FOR UNIQUENESS
    const refreshToken = jwt.sign(
      {
        sub: user.id,
        type: 'refresh',
        nonce: crypto.randomBytes(16).toString('hex')  // ADD THIS LINE
      },
      JWT_SECRET,
      { expiresIn: REFRESH_EXPIRES }
    );

    // Save refresh token to database
    const expiresAt = new Date();
    if (REFRESH_EXPIRES.includes('d')) {
      const days = parseInt(REFRESH_EXPIRES);
      expiresAt.setDate(expiresAt.getDate() + days);
    } else if (REFRESH_EXPIRES.includes('h')) {
      const hours = parseInt(REFRESH_EXPIRES);
      expiresAt.setHours(expiresAt.getHours() + hours);
    } else {
      // Default 30 days
      expiresAt.setDate(expiresAt.getDate() + 30);
    }

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        token: refreshToken,
        expiresAt: expiresAt
      }
    });

    return res.json({
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: JWT_EXPIRES,
      user: {
        id: user.id,
        username: user.username,
        boards: boardIds
      }
    });
  } catch (err) {
    console.error('[POST /users/login] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});

// POST /users/refresh - new endpoint
usersRouter.post('/refresh', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const refreshToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    
    if (!refreshToken) {
      return errorResponse(res, 400, 'MISSING_TOKEN', 'refresh token required');
    }

    // Verify JWT signature
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, JWT_SECRET);
    } catch (err) {
      return errorResponse(res, 401, 'INVALID_TOKEN', 'invalid refresh token');
    }

    // Check if token exists in database and hasn't expired
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { 
        user: {
          include: {
            memberships: {
              select: { boardId: true }
            }
          }
        }
      }
    });
    
    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      // Clean up expired token
      if (tokenRecord) {
        await prisma.refreshToken.delete({ where: { id: tokenRecord.id } });
      }
      return errorResponse(res, 401, 'EXPIRED_TOKEN', 'refresh token expired');
    }

    // Get updated board memberships
    const boardIds = tokenRecord.user.memberships.map(m => m.boardId);

    // Issue new access token
    const newAccessToken = jwt.sign(
      {
        sub: tokenRecord.user.id,
        username: tokenRecord.user.username,
        boards: boardIds
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES }
    );

    return res.json({
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: JWT_EXPIRES
    });
  } catch (err) {
    console.error('[POST /users/refresh] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});

// DELETE /users/logout - new endpoint
usersRouter.delete('/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const refreshToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    
    if (refreshToken) {
      try {
        await prisma.refreshToken.delete({ 
          where: { token: refreshToken } 
        });
      } catch {
        // Token not found - that's okay
      }
    }
    
    return res.status(204).send();
  } catch (err) {
    console.error('[DELETE /users/logout] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});