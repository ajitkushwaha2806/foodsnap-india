import crypto from "crypto";

/**
 * Parse a User-Agent header into a human-readable device name.
 */
export function parseDeviceName(userAgent = "") {
  const ua = String(userAgent);
  if (!ua) return "Unknown Device";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os = "Device";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} on ${os}`;
}

export function extractClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "";
}

export function createSessionEntry(request, customDeviceName = "") {
  const userAgent = request.headers.get("user-agent") || "";
  const deviceName = customDeviceName?.trim() || parseDeviceName(userAgent);
  const ip = extractClientIp(request);
  const now = new Date();

  return {
    sessionId: crypto.randomUUID(),
    deviceName,
    userAgent,
    ip,
    lastActiveAt: now,
    createdAt: now,
  };
}

/**
 * Verify that the JWT's sessionId is still active on the user document.
 */
export function isSessionActive(user, authData) {
  const sessions = Array.isArray(user?.activeSessions) ? user.activeSessions : [];
  if (sessions.length === 0) {
    // Allow legacy tokens created before activeSessions existed
    return true;
  }
  if (!authData?.sessionId) {
    return false;
  }
  return sessions.some((s) => s.sessionId === authData.sessionId);
}

export function sanitizeSessionsForClient(sessions = []) {
  return (Array.isArray(sessions) ? sessions : []).map((s) => ({
    sessionId: s.sessionId,
    deviceName: s.deviceName || "Unknown Device",
    lastActiveAt: s.lastActiveAt,
    createdAt: s.createdAt,
  }));
}
