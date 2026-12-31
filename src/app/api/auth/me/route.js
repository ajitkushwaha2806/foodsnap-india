import User from "@/models/User";
import dbConnect from "@/lib/dbConnect";
import { getAuthUser } from "@/lib/jwt";
import { NextResponse } from "next/server";
import { isSessionActive, sanitizeSessionsForClient } from "@/lib/session";

export async function GET(request) {
  try {
    const authData = getAuthUser(request);
    if (!authData || !authData.userId) {
      return NextResponse.json(
        {
          success: false,
          message: "Please sign in to access your account.",
          error: "Unauthorized",
        },
        { status: 401 }
      );
    }

    await dbConnect();
    const user = await User.findById(authData.userId).select("-password").lean();

    if (!user) {
      return NextResponse.json(
        { success: false, message: "User not found." },
        { status: 404 }
      );
    }

    if (!isSessionActive(user, authData)) {
      const response = NextResponse.json(
        {
          success: false,
          code: "SESSION_REVOKED",
          message: "You were logged out because your account was signed in on another device.",
          error: "Session revoked",
        },
        { status: 401 }
      );
      response.cookies.set("token", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        expires: new Date(0),
      });
      return response;
    }

    if (authData.sessionId) {
      await User.updateOne(
        { _id: user._id, "activeSessions.sessionId": authData.sessionId },
        { $set: { "activeSessions.$.lastActiveAt": new Date() } }
      );
    }

    return NextResponse.json({
      success: true,
      user: {
        ...user,
        maxDevices: typeof user.maxDevices === "number" && user.maxDevices >= 1 ? user.maxDevices : 1,
        activeSessions: sanitizeSessionsForClient(user.activeSessions),
        currentSessionId: authData.sessionId || null,
      },
    });
  } catch (error) {
    console.error("[Auth /me Error]:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to fetch user session." },
      { status: 500 }
    );
  }
}
