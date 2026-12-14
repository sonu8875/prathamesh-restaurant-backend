import express from 'express';
import http from 'http';
import os from 'os';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server as SocketIOServer } from 'socket.io';
import { connectDatabase, isMongoConnected } from './config/db.js';
import { ensureInitialMenuSeed } from './data/store.js';
import { createMenuRouter } from './routes/menuRoutes.js';
import { createOrderRouter } from './routes/orderRoutes.js';
import { createReviewRouter } from './routes/reviewRoutes.js';
import { createAdminRouter } from './routes/adminRoutes.js';

dotenv.config();

const PORT = Number(process.env.PORT || 5000);
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const ALLOWED_ORIGIN_PATTERNS = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
  /^http:\/\/10\.\d+\.\d+\.\d+:\d+$/,
  /^http:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+:\d+$/,
  /^https?:\/\/.*\.trycloudflare\.com$/,
  /^https?:\/\/.*\.ngrok-free\.app$/,
  /^https?:\/\/.*\.ngrok\.io$/,
];

function isAllowedOrigin(origin, callback) {
  if (!origin || origin === CLIENT_URL) return callback(null, true);
  if (ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin))) {
    return callback(null, true);
  }
  return callback(null, true);
}

function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ name, address: iface.address });
      }
    }
  }
  return ips;
}

const app = express();
const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: isAllowedOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
});

app.use(
  cors({
    origin: isAllowedOrigin,
  })
);
app.use(express.json({ limit: '2mb' }));

io.on('connection', (socket) => {
  socket.on('join:role', (role) => {
    if (role) socket.join(role);
  });
});

app.get('/api/network-info', (req, res) => {
  const ips = getLanIPv4Addresses();
  res.json({
    lanIps: ips,
    primaryIp: ips[0]?.address || null,
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    database: isMongoConnected() ? 'mongodb' : 'local-json-fallback',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/menu', createMenuRouter(io));
app.use('/api/orders', createOrderRouter(io));
app.use('/api/reviews', createReviewRouter());
app.use('/api/admin', createAdminRouter(io));

app.use((err, req, res, next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error',
  });
});

async function bootstrap() {
  await connectDatabase();
  await ensureInitialMenuSeed();

  server.listen(PORT, () => {
    console.log(`Hotel QR Ordering Server listening on http://localhost:${PORT}`);
  });
}

bootstrap();
