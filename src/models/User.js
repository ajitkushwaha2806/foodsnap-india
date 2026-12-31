import mongoose from "mongoose";

const UserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
    },
    phone: { type: String, required: true, unique: true },
    password: {
      type: String,
      required: true,
    },
    credits: {
      type: Number,
      default: 10,
    },
    subscription: {
      isActive: { type: Boolean, default: false },
      expiresAt: { type: Date },
      plan: { type: String, default: "free" },
      razorpayOrderId: { type: String },
      razorpayPaymentId: { type: String },
    },
    totalImagesDownloaded: { type: Number, default: 0 },
    dailyDownloadLimit: { type: Number, default: 80, min: 0 },
    maxDevices: { type: Number, default: 1, min: 1 },
    activeSessions: [
      {
        sessionId: { type: String, required: true },
        deviceName: { type: String, default: "Unknown Device" },
        userAgent: { type: String, default: "" },
        ip: { type: String, default: "" },
        lastActiveAt: { type: Date, default: Date.now },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    avatar: { type: String },
  },
  { timestamps: true }
);

export default mongoose.models.User || mongoose.model("User", UserSchema);
