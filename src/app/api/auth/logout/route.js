import User from "@/models/User";
import dbConnect from "@/lib/dbConnect";
import { getAuthUser } from "@/lib/jwt";
import { NextResponse } from "next/server";
import { sanitizeSessionsForClient } from "@/lib/session";

export async function POST(request) {
  let targetSessionId = "";
  let isCurrentDeviceLogout = true;
  let remainingSessions = [];

  try {
    const authUser = getAuthUser(request);
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    targetSessionId = body?.sessionId || authUser?.sessionId || "";
    isCurrentDeviceLogout = !body?.sessionId || body.sessionId === authUser?.sessionId;

    if (authUser?.userId && targetSessionId) {
      await dbConnect();
      const updatedUser = await User.findByIdAndUpdate(
        authUser.userId,
        { $pull: { activeSessions: { sessionId: targetSessionId } } },
        { new: true }
      )
        .select("activeSessions")
        .lean();

      remainingSessions = sanitizeSessionsForClient(updatedUser?.activeSessions || []);
    }
  } catch (error) {
    console.warn("[Logout API Warning]:", error?.message);
  }

  const response = NextResponse.json({
    success: true,
    message: "Logged out successfully.",
    activeSessions: remainingSessions,
  });

  if (isCurrentDeviceLogout) {
    response.cookies.set("token", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(0),
    });
  }

  return response;
}
