import express from 'express';
import bcrypt from 'bcryptjs';            // eller 'bcrypt' om det funkar hos dig
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma.js';
import { errorResponse } from '../utils/errors.js';

export const usersRouter = express.Router();

const ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '10', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'devsecret';
const JWT_EXPIRES = process.env.JWT_EXPIRES || '1h';

// POST /users  (registrering)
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

    // (Del 1 kräver inte att man automatiskt får en token här – lämnar det till /login)
    return res.status(201).json(user);
  } catch (err) {
    if (err.code === 'P2002') {
      return errorResponse(res, 409, 'USERNAME_TAKEN', 'username already exists');
    }
    console.error('[POST /users] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});

// POST /users/login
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

    // Hämta boards användaren har tillgång till (via membership)
    const memberships = await prisma.boardMembership.findMany({
      where: { userId: user.id },
      select: { boardId: true }
    });
    const boardIds = memberships.map(m => m.boardId);

    const token = jwt.sign(
      {
        sub: user.id,
        username: user.username,
        boards: boardIds      // <-- JWT boards: ALL boards user is a member of
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES }
    );

    return res.json({
      token,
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