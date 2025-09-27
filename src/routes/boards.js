import express from 'express';
import { prisma } from '../prisma.js';
import { auth } from '../middleware/auth.js';
import { errorResponse } from '../utils/errors.js';
import jwt from 'jsonwebtoken';

export const boardsRouter = express.Router();

// GET /boards – listar boards via membership
boardsRouter.get('/', auth(true), async (req, res) => {
  try {
    const userId = req.user.sub;

    const memberships = await prisma.boardMembership.findMany({
      where: { userId },
      include: {
        board: {
        select: { id: true, name: true, ownerId: true, createdAt: true, updatedAt: true }
        }
      },
      orderBy: { boardId: 'asc' }
    });

    const boards = memberships.map(m => m.board);
    return res.json({ boards });
  } catch (err) {
    console.error('[GET /boards] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});

// POST /boards – skapa board (ägare + membership)
boardsRouter.post('/', auth(true), async (req, res) => {
  try {
    const userId = req.user.sub;
    const { name } = req.body || {};
    if (!name || !name.trim()) {
      return errorResponse(res, 400, 'VALIDATION_ERROR', 'name is required');
    }

    const board = await prisma.board.create({
      data: {
        name: name.trim(),
        ownerId: userId,
        memberships: { create: [{ userId }] }
      },
      select: { id: true, name: true, ownerId: true, createdAt: true, updatedAt: true }
    });

    // Hämta uppdaterad boards-lista
    const memberships = await prisma.boardMembership.findMany({
      where: { userId },
      select: { boardId: true }
    });
    const boardIds = memberships.map(b => b.boardId);

    // Skapa ny token
    const newToken = jwt.sign(
      { sub: userId, username: req.user.username, boards: boardIds },
      process.env.JWT_SECRET || 'devsecret',
      { expiresIn: '1h' }
    );

    // Returnera board + ny token
    return res.status(201).json({ board, token: newToken });
  } catch (err) {
    if (err.code === 'P2002') {
      return errorResponse(res, 409, 'BOARD_NAME_EXISTS', 'board name already exists');
    }
    console.error('[POST /boards] error', err);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }




  
});

boardsRouter.delete('/:id', auth(true), async (req, res) => {
  try {
    const rawId = req.params.id;
    const boardId = parseInt(rawId, 10);
    console.log('DELETE /boards/:id called, raw id=', rawId, 'parsed id=', boardId);
    console.log('Authenticated user:', req.user);

    // Show available prisma client properties to detect model name mismatches
    console.log('Prisma client models:', Object.keys(prisma).sort());

    const board = await prisma.board.findUnique({ where: { id: boardId } });
    console.log('prisma.board.findUnique ->', board);

    if (!board) {
      console.log('Board not found, returning 404');
      return errorResponse(res, 404, 'NOT_FOUND', 'Board not found');
    }

    if (board.ownerId !== req.user.sub) {
      console.log('Owner mismatch', { boardOwner: board.ownerId, tokenSub: req.user.sub });
      return errorResponse(res, 403, 'FORBIDDEN', 'You are not the owner of this board');
    }

    // Try to detect membership and note model keys on the prisma client
    const membershipKey = Object.keys(prisma).find(k => /membership|member/i.test(k));
    const noteKey = Object.keys(prisma).find(k => /note/i.test(k));

    if (membershipKey && typeof prisma[membershipKey].deleteMany === 'function') {
      console.log('Deleting memberships via prisma.' + membershipKey);
      await prisma[membershipKey].deleteMany({ where: { boardId } });
    } else {
      console.warn('Membership delete skipped. prisma.' + (membershipKey || '<not-found>') + ' missing or has no deleteMany');
    }

    if (noteKey && typeof prisma[noteKey].deleteMany === 'function') {
      console.log('Deleting notes via prisma.' + noteKey);
      await prisma[noteKey].deleteMany({ where: { boardId } });
    } else {
      console.warn('Note delete skipped. prisma.' + (noteKey || '<not-found>') + ' missing or has no deleteMany');
    }

    console.log('Deleting board record id=', boardId);
    await prisma.board.delete({ where: { id: boardId } });

    console.log('Board deleted successfully:', boardId);
    return res.status(204).end();
  } catch (err) {
    console.error('[DELETE /boards/:id] error', err);
    console.error(err && err.stack);
    return errorResponse(res, 500, 'SERVER_ERROR', 'internal server error');
  }
});