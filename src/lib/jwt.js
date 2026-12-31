import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = "30d";

export function signToken(user, sessionId = null) {
  const payload = {
    userId: user._id ? user._id.toString() : user.id,
    phone: user.phone,
    name: user.name || "",
    ...(sessionId ? { sessionId } : {}),
  };

  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
  });
}

export function verifyToken(token) {
  try {
    if (!token) return null;
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(request) {
  const cookieToken = request.cookies?.get?.("token")?.value;
  if (cookieToken) return cookieToken;

  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7);
  }

  return null;
}

export function getAuthUser(request) {
  const token = extractTokenFromRequest(request);
  if (!token) return null;
  return verifyToken(token);
}

const jwtService = {
  signToken,
  verifyToken,
  extractTokenFromRequest,
  getAuthUser,
};

export default jwtService;
