const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret-before-deploying";
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "db.json");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify({ users: [], messages: [] }, null, 2));
}

function readDB() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}
function writeDB(db) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, avatar: user.avatar || "" };
}
function makeToken(user) {
  return jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "7d" });
}
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    if (!token) throw new Error("Missing token");
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Please log in again." });
  }
}
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}
function verifyPassword(password, user) {
  const hash = crypto.scryptSync(password, user.salt, 64);
  const stored = Buffer.from(user.passwordHash, "hex");
  return stored.length === hash.length && crypto.timingSafeEqual(stored, hash);
}
function makeId() {
  return crypto.randomUUID();
}

// Create account
app.post("/api/register", (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (name.length < 2) return res.status(400).json({ error: "Name must be at least 2 characters." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email." });
  if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });

  const db = readDB();
  if (db.users.some(u => u.email === email)) return res.status(409).json({ error: "An account with this email already exists." });

  const credentials = hashPassword(password);
  const user = {
    id: makeId(), name, email, salt: credentials.salt,
    passwordHash: credentials.hash, avatar: "", createdAt: new Date().toISOString()
  };
  db.users.push(user);
  writeDB(db);
  res.status(201).json({ token: makeToken(user), user: publicUser(user) });
});

// Login
app.post("/api/login", (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const db = readDB();
  const user = db.users.find(u => u.email === email);
  if (!user || !verifyPassword(password, user)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  res.json({ token: makeToken(user), user: publicUser(user) });
});

app.get("/api/me", auth, (req, res) => {
  const user = readDB().users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: "Account not found." });
  res.json({ user: publicUser(user) });
});

// List other users
app.get("/api/users", auth, (req, res) => {
  const db = readDB();
  res.json({
    users: db.users
      .filter(u => u.id !== req.user.id)
      .map(publicUser)
  });
});

// Conversation history between current user and another user
app.get("/api/messages/:userId", auth, (req, res) => {
  const otherId = req.params.userId;
  const db = readDB();
  const exists = db.users.some(u => u.id === otherId);
  if (!exists) return res.status(404).json({ error: "User not found." });

  const messages = db.messages.filter(m =>
    (m.from === req.user.id && m.to === otherId) ||
    (m.from === otherId && m.to === req.user.id)
  );
  res.json({ messages });
});

// Socket.IO authentication
const onlineUsers = new Map();
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.userId = decoded.id;
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
});

io.on("connection", socket => {
  const userId = socket.userId;
  socket.join(userId);
  onlineUsers.set(userId, (onlineUsers.get(userId) || 0) + 1);

  io.emit("presence", { userId, online: true });

  socket.on("private_message", payload => {
    const to = String(payload && payload.to || "");
    const text = String(payload && payload.text || "").trim();
    if (!to || !text || text.length > 4000) return;

    const db = readDB();
    if (!db.users.some(u => u.id === to)) return;

    const message = {
      id: makeId(),
      from: userId,
      to,
      text,
      createdAt: new Date().toISOString()
    };
    db.messages.push(message);
    writeDB(db);

    io.to(userId).to(to).emit("new_message", message);
  });

  socket.on("typing", payload => {
    const to = String(payload && payload.to || "");
    if (to) io.to(to).emit("typing", { from: userId, isTyping: Boolean(payload.isTyping) });
  });

  socket.on("disconnect", () => {
    const count = (onlineUsers.get(userId) || 1) - 1;
    if (count <= 0) {
      onlineUsers.delete(userId);
      io.emit("presence", { userId, online: false });
    } else {
      onlineUsers.set(userId, count);
    }
  });
});

server.listen(PORT, () => {
  console.log(`MyChat is running at http://localhost:${PORT}`);
});