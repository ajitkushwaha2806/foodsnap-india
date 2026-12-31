import User from "@/models/User";
import { getAuthUser } from "@/lib/jwt";
import dbConnect from "@/lib/dbConnect";
import ImageModel from "@/models/Image";
import Download from "@/models/Download";
import { NextResponse } from "next/server";
import { isSessionActive } from "@/lib/session";

const DEFAULT_MAX_DAILY_DOWNLOADS = 80;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function getStartOfTodayIst() {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - IST_OFFSET_MS
  );
}

export async function GET(request, { params }) {
  return handleDownload(request, params);
}

export async function POST(request, { params }) {
  return handleDownload(request, params);
}

async function proxyImageDownload(image) {
  const candidates = [image.optimised_image_url, image.image_url].filter(
    (url, index, arr) => Boolean(url) && arr.indexOf(url) === index
  );

  for (const url of candidates) {
    try {
      const upstream = await fetch(url);
      if (!upstream.ok) continue;

      const buffer = await upstream.arrayBuffer();
      const contentType = upstream.headers.get("content-type") || "image/jpeg";
      const extMatch = url.split("?")[0].match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch?.[1]?.toLowerCase() || contentType.split("/")?.[1]?.replace("jpeg", "jpg") || "jpg";
      const cleanTitle = (image.title || "food-image")
        .replace(/[^a-zA-Z0-9-_ ]/g, "")
        .trim()
        .replace(/\s+/g, "-");

      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${cleanTitle || "food-image"}.${ext}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch {
      // Try next candidate URL
    }
  }

  return NextResponse.json(
    { success: false, message: "Failed to fetch image from storage." },
    { status: 502 }
  );
}

async function handleDownload(request, params) {
  try {
    const isProxy = new URL(request.url).searchParams.get("proxy") === "1";
    const authUser = getAuthUser(request);
    if (!authUser || !authUser.userId) {
      return NextResponse.json(
        {
          success: false,
          message: "Please sign in first to download images.",
          action: {
            redirect: "/login",
            buttonText: "Sign In",
            autoRedirect: true,
          },
        },
        { status: 401 }
      );
    }

    const resolvedParams = await params;
    const imageId = resolvedParams?.id;

    if (!imageId) {
      return NextResponse.json(
        { success: false, message: "Missing required image ID." },
        { status: 400 }
      );
    }

    await dbConnect();
    const user = await User.findById(authUser.userId);
    if (!user) {
      return NextResponse.json(
        { success: false, message: "User account not found." },
        { status: 404 }
      );
    }

    if (!isSessionActive(user, authUser)) {
      return NextResponse.json(
        {
          success: false,
          code: "SESSION_REVOKED",
          message: "You were logged out because your account was signed in on another device.",
        },
        { status: 401 }
      );
    }

    const image = await ImageModel.findById(imageId).lean();
    if (!image) {
      return NextResponse.json(
        { success: false, message: "Image not found." },
        { status: 404 }
      );
    }

    const existingDownload = await Download.findOne({
      userId: user._id,
      imageId: image._id,
    });

    if (existingDownload) {
      if (isProxy) {
        return proxyImageDownload(image);
      }
      return NextResponse.json({
        success: true,
        message: "Download ready (already unlocked)",
        imageUrl: image.optimised_image_url || image.image_url,
        optimisedImageUrl: image.optimised_image_url,
        title: image.title,
        imageId: image._id,
        remainingCredits: user.credits,
        alreadyDownloaded: true,
      });
    }

    if ((user.credits ?? 0) <= 0) {
      return NextResponse.json(
        {
          success: false,
          message: "You have no download credits left. Please recharge your credits to download.",
          credits: 0,
          action: {
            redirect: "/pricing",
            buttonText: "Recharge",
            autoRedirect: true,
          },
        },
        { status: 403 }
      );
    }

    const userDailyLimit =
      typeof user.dailyDownloadLimit === "number" && user.dailyDownloadLimit >= 0
        ? user.dailyDownloadLimit
        : DEFAULT_MAX_DAILY_DOWNLOADS;

    const startOfToday = getStartOfTodayIst();
    const dailyDownloadsCount = await Download.countDocuments({
      userId: user._id,
      createdAt: { $gte: startOfToday },
    });

    if (dailyDownloadsCount >= userDailyLimit) {
      return NextResponse.json(
        {
          success: false,
          code: "DAILY_LIMIT_REACHED",
          message: `You have reached the maximum daily download limit of ${userDailyLimit} photos. Please try again tomorrow.`,
          dailyLimit: userDailyLimit,
          dailyUsed: dailyDownloadsCount,
        },
        { status: 429 }
      );
    }

    await Download.create({
      userId: user._id,
      imageId: image._id,
    });

    user.credits = Math.max(0, (user.credits || 0) - 1);
    user.totalImagesDownloaded = (user.totalImagesDownloaded || 0) + 1;
    await user.save();
    await ImageModel.findByIdAndUpdate(imageId, { $inc: { downloads: 1 } });

    if (isProxy) {
      return proxyImageDownload(image);
    }

    return NextResponse.json({
      success: true,
      message: "Download ready",
      imageUrl: image.optimised_image_url || image.image_url,
      optimisedImageUrl: image.optimised_image_url,
      title: image.title,
      imageId: image._id,
      remainingCredits: user.credits,
      alreadyDownloaded: false,
    });
  } catch (error) {
    console.error("[Image Download API Error]:", error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to process image download.",
      },
      { status: 500 }
    );
  }
}
