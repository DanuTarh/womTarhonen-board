import 'dotenv/config';
import express from 'express';
import cors from 'cors';

import { usersRouter } from './routes/users.js';
import { boardsRouter } from './routes/boards.js';

const app = express();

app.use(cors());
app.use(express.json());

// Basic request logger (optional)
app.use((req, _res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
  next();
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/users', usersRouter);
app.use('/login', usersRouter); // If you want /login as synonym of /users/login remove this line if you prefer only /users/login
// Preferred: keep login only at POST /users/login (remove above line if not needed)

app.use('/boards', boardsRouter);

// 404 fallback
app.use((req, res) => {
  res.status(404).json({ error: 'not found' });
});

// Error fallback (in case any uncaught error bubbles)
app.use((err, _req, res, _next) => {
  console.error('[UNHANDLED ERROR]', err);
  res.status(500).json({ error: 'server error' });
});

const port = parseInt(process.env.PORT || '4001', 10);
app.listen(port, () => {
  console.log(`Auth service running on port ${port}`);
});