"use client";
import * as Yup from "yup";
import Link from "next/link";
import { useState } from "react";
import { useFormik } from "formik";
import Alert from "@/components/global/alert";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useUser } from "@/store/hooks/useUser";
import { useNotification } from "@/store/hooks/useNotification";
import { Card, CardContent } from "@/components/ui/card";
import { useRouter, useSearchParams } from "next/navigation";
import { Phone, Eye, EyeOff, Lock, Loader2, ArrowLeft, ArrowRight, ShieldCheck, MonitorSmartphone, LogOut } from "lucide-react";
import posthog from "posthog-js";

export default function SignInPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [deviceConflict, setDeviceConflict] = useState(null);
  const [forcingLogoutId, setForcingLogoutId] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectPath = searchParams.get("redirect") || "/";
  const { login, loading, error: apiError } = useUser();
  const { error: notifyError, success: notifySuccess } = useNotification();

  const formik = useFormik({
    initialValues: {
      phone: "",
      password: "",
    },
    validationSchema: Yup.object({
      phone: Yup.string()
        .required("Phone number is required")
        .matches(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian phone number"),
      password: Yup.string()
        .required("Password is required")
        .min(6, "Password must be at least 6 characters"),
    }),
    onSubmit: async (values) => {
      setDeviceConflict(null);
      try {
        await login(values);
        posthog.capture("user_signed_in");
        router.push(redirectPath);
      } catch (err) {
        if (err?.code === "DEVICE_LIMIT_REACHED") {
          setDeviceConflict({
            message: err.message,
            maxDevices: err.maxDevices || 1,
            activeSessions: err.activeSessions || [],
          });
          notifyError(
            err.message ||
              "You can't use this ID on another device. Please log out from the other device first.",
            { duration: 6000 }
          );
        } else {
          console.error("Login error:", err);
        }
      }
    },
  });

  const handleLogoutOtherDeviceAndLogin = async (sessionId) => {
    setForcingLogoutId(sessionId);
    try {
      await login({
        ...formik.values,
        forceLogout: true,
        logoutSessionId: sessionId,
      });
      posthog.capture("user_signed_in", { forced_other_device_logout: true });
      notifySuccess("Logged out the other device and signed in here.");
      router.push(redirectPath);
    } catch (err) {
      notifyError(
        typeof err === "string" ? err : err?.message || "Failed to switch device."
      );
    } finally {
      setForcingLogoutId("");
    }
  };

  const firstError =
    formik.submitCount > 0 && Object.keys(formik.errors).length > 0
      ? Object.values(formik.errors)[0]
      : apiError || null;

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-2 py-8 bg-slate-50 dark:bg-slate-950 selection:bg-primary/20 selection:text-primary">
      <div className="w-full max-w-md mb-4 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors group"
        >
          <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Back to Gallery</span>
        </Link>

        <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
          <ShieldCheck className="size-3.5 text-primary" />
          <span>Secure Login</span>
        </span>
      </div>

      <Card className="w-full max-w-md border border-border/80 rounded-xl shadow-lg shadow-slate-200/50 dark:shadow-black/50 bg-card overflow-hidden py-0 gap-0">
        <div className="flex items-center justify-center p-4 bg-primary">
          <Link href="/" className="inline-block transition-transform hover:scale-105 duration-200">
            <img
              src="/assets/logo-transparent.png"
              alt="Foodsnap"
              className="h-auto w-auto object-contain"
            />
          </Link>
        </div>

        <CardContent className="p-6 sm:p-8 pt-6">
          <form onSubmit={formik.handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="phone" className="text-xs font-semibold text-foreground">
                Phone Number
              </Label>
              <div className="relative">
                <Phone
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                />
                <Input
                  id="phone"
                  name="phone"
                  placeholder="9876543210"
                  type="tel"
                  maxLength={10}
                  onChange={formik.handleChange}
                  onBlur={formik.handleBlur}
                  value={formik.values.phone}
                  className="pl-10 h-12 text-sm sm:text-base rounded-lg border-border bg-background focus-visible:ring-primary/30"
                />
              </div>
              {formik.touched.phone && formik.errors.phone && (
                <p className="text-xs font-medium text-destructive mt-1">
                  {formik.errors.phone}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-xs font-semibold text-foreground">
                  Password
                </Label>
              </div>
              <div className="relative">
                <Lock
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                />
                <Input
                  id="password"
                  name="password"
                  placeholder="••••••••"
                  type={showPassword ? "text" : "password"}
                  onChange={formik.handleChange}
                  onBlur={formik.handleBlur}
                  value={formik.values.password}
                  className="pl-10 pr-10 h-12 text-sm sm:text-base rounded-lg border-border bg-background focus-visible:ring-primary/30"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {formik.touched.password && formik.errors.password && (
                <p className="text-xs font-medium text-destructive mt-1">
                  {formik.errors.password}
                </p>
              )}
            </div>

            {firstError && !formik.errors.phone && !formik.errors.password && !deviceConflict && (
              <div className="pt-1">
                <Alert
                  duration={0}
                  variant="error"
                  message={firstError}
                />
              </div>
            )}

            {deviceConflict && (
              <div className="rounded-lg border border-amber-300 bg-amber-50/90 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2">
                  <MonitorSmartphone className="size-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-amber-900">
                      Already signed in on {deviceConflict.activeSessions.length}/{deviceConflict.maxDevices} allowed device{deviceConflict.maxDevices > 1 ? "s" : ""}
                    </p>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      {deviceConflict.message}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {deviceConflict.activeSessions.map((session) => (
                    <div
                      key={session.sessionId}
                      className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-2 border border-amber-200/80"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 truncate">
                          {session.deviceName || "Active Device"}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          Last active: {session.lastActiveAt ? new Date(session.lastActiveAt).toLocaleString() : "Recently"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={loading || Boolean(forcingLogoutId)}
                        onClick={() => handleLogoutOtherDeviceAndLogin(session.sessionId)}
                        className="h-7 px-2.5 text-[11px] shrink-0 cursor-pointer"
                      >
                        {forcingLogoutId === session.sessionId ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <>
                            <LogOut className="size-3 mr-1" />
                            <span>Log out &amp; Sign in</span>
                          </>
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full h-12 text-sm sm:text-base font-semibold rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow-md transition-all duration-200 mt-2 cursor-pointer"
            >
              {loading ? (
                <span className="flex items-center gap-2 justify-center">
                  <Loader2 className="animate-spin size-4" />
                  <span>Signing In...</span>
                </span>
              ) : (
                <span className="flex items-center justify-center gap-1.5">
                  <span>Sign In</span>
                  <ArrowRight className="size-4" />
                </span>
              )}
            </Button>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border/60" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground text-[11px] font-medium">
                  New to FoodSnap?
                </span>
              </div>
            </div>

            <div className="text-center">
              <Link
                href={`/sign-up?redirect=${encodeURIComponent(redirectPath)}`}
                className="inline-flex items-center justify-center w-full h-12 px-4 text-sm font-semibold rounded-lg border border-border bg-secondary/50 hover:bg-secondary text-foreground transition-all duration-150 shadow-2xs"
              >
                Create a Free Account
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>

      <p className="text-center text-muted-foreground/80 mt-6 text-xs max-w-sm">
        By continuing, you agree to FoodSnap&apos;s Terms of Service and Privacy Policy.
      </p>
    </div>
  );
}
