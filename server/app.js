const express = require("express");
const cors = require('cors');
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = express();
const authRouter = require("./controllers/authController");
const userRouter = require("./controllers/userController");
const chatRouter = require("./controllers/chatController");
const messageRouter = require("./controllers/messageController");
const User = require('./models/user');
const Chat = require('./models/chat');

const allowedOrigins = ['http://65.0.7.77','http://localhost:3000', 'http://localhost:5173'];

app.use(cors({
  origin: allowedOrigins
}))
//use auth controller routers
app.use(express.json({
  limit: "50mb"
}));

const server = require("http").createServer(app);

const io = require("socket.io")(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});

app.use("/api/auth", authRouter);
app.use("/api/user", userRouter);
app.use("/api/chat/", chatRouter);
app.use("/api/message", messageRouter);

const onlineUsersMap = new Map();

const MAX_TEXT_LENGTH = 5000;
const MAX_IMAGE_LENGTH = 10 * 1024 * 1024; // ~10MB base64 payload cap

const isPlainObject = (value) =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

const getOnlineUserIds = () => Array.from(onlineUsersMap.keys());

const addOnlineSocket = (userId, socketId) => {
  if (!onlineUsersMap.has(userId)) {
    onlineUsersMap.set(userId, new Set());
  }
  onlineUsersMap.get(userId).add(socketId);
};

const removeOnlineSocket = (userId, socketId) => {
  const sockets = onlineUsersMap.get(userId);
  if (!sockets) return false;

  sockets.delete(socketId);
  if (sockets.size === 0) {
    onlineUsersMap.delete(userId);
    return true;
  }
  return false;
};

const isRateLimited = (socket, eventName, maxEvents, windowMs) => {
  if (!socket.rateLimits) {
    socket.rateLimits = new Map();
  }
  const now = Date.now();
  const timestamps = socket.rateLimits.get(eventName) || [];
  const recent = timestamps.filter((ts) => now - ts < windowMs);

  if (recent.length >= maxEvents) {
    socket.rateLimits.set(eventName, recent);
    return true;
  }

  recent.push(now);
  socket.rateLimits.set(eventName, recent);
  return false;
};

const getVerifiedChatMemberIds = async (chatId, userId) => {
  if (typeof chatId !== "string" || !mongoose.Types.ObjectId.isValid(chatId)) {
    return null;
  }

  const chat = await Chat.findOne({ _id: chatId, members: userId })
    .select("members")
    .lean();

  if (!chat || !Array.isArray(chat.members) || chat.members.length === 0) {
    return null;
  }

  return chat.members.map((memberId) => String(memberId));
};

const emitToMembers = (memberIds, eventName, payload) => {
  let target = io;
  for (const memberId of memberIds) {
    target = target.to(memberId);
  }
  target.emit(eventName, payload);
};

// Authenticate Socket.IO handshake using the same JWT secret as Express authMiddleware
io.use((socket, next) => {
  try {
    const authToken = socket.handshake.auth?.token;
    const headerAuth = socket.handshake.headers?.authorization;
    const rawToken =
      typeof authToken === "string" && authToken.trim()
        ? authToken.trim()
        : typeof headerAuth === "string" && headerAuth.startsWith("Bearer ")
          ? headerAuth.split(" ")[1]
          : "";

    if (!rawToken) {
      return next(new Error("Authentication error: Token missing"));
    }

    const decoded = jwt.verify(rawToken, process.env.SECRET_KEY);
    const userId = decoded?.userId ? String(decoded.userId) : "";

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return next(new Error("Authentication error: Invalid user ID"));
    }

    socket.userId = userId;
    next();
  } catch (error) {
    next(new Error("Authentication error: Token expired or invalid"));
  }
});

io.on("connection", (socket) => {
  // Automatically join the authenticated user's personal room and track this connection
  socket.join(socket.userId);
  addOnlineSocket(socket.userId, socket.id);
  io.emit("online-user", getOnlineUserIds());

  // Kept for client compatibility; always binds to verified socket.userId
  socket.on("join-room", () => {
    if (isRateLimited(socket, "join-room", 10, 10000)) return;
    socket.join(socket.userId);
  });

  socket.on("send-message", async (message) => {
    try {
      if (isRateLimited(socket, "send-message", 30, 10000)) return;
      if (!isPlainObject(message)) return;

      const text = typeof message.text === "string" ? message.text.trim() : "";
      const image = typeof message.image === "string" ? message.image : "";

      if (text.length > MAX_TEXT_LENGTH || image.length > MAX_IMAGE_LENGTH) {
        return;
      }
      if (
        image &&
        !image.startsWith("data:image/") &&
        !image.startsWith("https://")
      ) {
        return;
      }
      if (!text && !image) {
        return;
      }

      const memberIds = await getVerifiedChatMemberIds(
        message.chatId,
        socket.userId,
      );
      if (!memberIds) return;

      const sanitizedMessage = {
        ...(typeof message._id === "string" &&
        mongoose.Types.ObjectId.isValid(message._id)
          ? { _id: message._id }
          : {}),
        chatId: String(message.chatId),
        sender: socket.userId,
        text,
        ...(image ? { image } : {}),
        members: memberIds,
        read: false,
        createdAt:
          typeof message.createdAt === "string" &&
          !Number.isNaN(Date.parse(message.createdAt))
            ? message.createdAt
            : new Date().toISOString(),
      };

      emitToMembers(memberIds, "receive-message", sanitizedMessage);
      emitToMembers(memberIds, "set-message-count", sanitizedMessage);
    } catch (error) {
      console.error("Socket send-message error:", error.message);
    }
  });

  socket.on("clear-unread-messages", async (data) => {
    try {
      if (isRateLimited(socket, "clear-unread-messages", 20, 10000)) return;
      if (!isPlainObject(data)) return;

      const memberIds = await getVerifiedChatMemberIds(
        data.chatId,
        socket.userId,
      );
      if (!memberIds) return;

      emitToMembers(memberIds, "messages-count-cleared", {
        chatId: String(data.chatId),
        members: memberIds,
        clearedBy: socket.userId,
      });
    } catch (error) {
      console.error("Socket clear-unread-messages error:", error.message);
    }
  });

  socket.on("user-typing", async (data) => {
    try {
      if (isRateLimited(socket, "user-typing", 20, 5000)) return;
      if (!isPlainObject(data)) return;

      const memberIds = await getVerifiedChatMemberIds(
        data.chatId,
        socket.userId,
      );
      if (!memberIds) return;

      emitToMembers(memberIds, "started-typing", {
        chatId: String(data.chatId),
        members: memberIds,
        sender: socket.userId,
      });
    } catch (error) {
      console.error("Socket user-typing error:", error.message);
    }
  });

  // Kept for client compatibility; always binds to verified socket.userId
  socket.on("user-login", () => {
    if (isRateLimited(socket, "user-login", 10, 10000)) return;
    addOnlineSocket(socket.userId, socket.id);
    io.emit("online-user", getOnlineUserIds());
  });

  socket.on("disconnect", async () => {
    const userId = socket.userId;
    if (!userId) return;

    const wentOffline = removeOnlineSocket(userId, socket.id);
    if (!wentOffline) return;

    const lastSeen = new Date();
    try {
      await User.findByIdAndUpdate(userId, { lastSeen });
    } catch (error) {
      console.error("Failed to update user lastSeen on disconnect:", error.message);
    }

    io.emit("user-offline", {
      userId,
      lastSeen,
      onlineUsers: getOnlineUserIds(),
    });
  });
});

module.exports = server;
