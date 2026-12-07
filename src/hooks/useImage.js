"use client";
import axios from "axios";
import { apiClient } from "@/lib/api-client";
import { promptLogin, promptPricing } from "@/lib/auth-helpers";
import { useUser } from "@/store/hooks/useUser";
import { useNotification } from "@/store/hooks/useNotification";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import posthog from "posthog-js";
import { trackMetaCustomEvent } from "@/lib/meta-pixel";

async function convertBlobToJpeg(blob) {
  const objectUrl = window.URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Failed to decode image for JPEG conversion."));
      image.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }

    // Fill white background in case source image has alpha transparency
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error("Failed to encode image as JPEG."));
        },
        "image/jpeg",
        0.95
      );
    });
  } finally {
    window.URL.revokeObjectURL(objectUrl);
  }
}

export function useImage() {
  const queryClient = useQueryClient();
  const { fetchUser } = useUser();
  const { success, error: notifyError } = useNotification();

  const downloadMutation = useMutation({
    onMutate: (variables) => {
      posthog.capture("image_download_initiated", {
        image_id: variables.imageId,
        image_title: variables.title,
      });
    },
    mutationFn: async ({ imageId, title = "food-image", displayUrl = "" }) => {
      const res = await apiClient.get(`/api/images/${imageId}/download`);
      const { imageUrl, optimisedImageUrl } = res.data;

      const candidateUrls = [displayUrl, optimisedImageUrl, imageUrl].filter(
        (url, index, arr) => Boolean(url) && arr.indexOf(url) === index
      );

      if (candidateUrls.length === 0) {
        throw new Error("Image download URL unavailable.");
      }

      let imageResponse = null;
      let downloadedUrl = "";
      let lastError = null;
      for (const url of candidateUrls) {
        try {
          imageResponse = await axios.get(url, {
            responseType: "blob",
          });
          downloadedUrl = url;
          break;
        } catch (err) {
          lastError = err;
        }
      }

      // Fallback to same-origin server proxy when direct fetch hits CORS or network errors
      if (!imageResponse) {
        try {
          imageResponse = await apiClient.get(`/api/images/${imageId}/download`, {
            params: { proxy: "1" },
            responseType: "blob",
          });
          downloadedUrl = candidateUrls[0];
        } catch (proxyErr) {
          lastError = proxyErr;
        }
      }

      if (!imageResponse) {
        throw lastError || new Error("Failed to download image.");
      }

      const rawBlob = imageResponse.data instanceof Blob
        ? imageResponse.data
        : new Blob([imageResponse.data]);
      const isAlreadyJpeg =
        rawBlob.type === "image/jpeg" ||
        /\.jpe?g(\?|$)/i.test(downloadedUrl);
      const jpegBlob = isAlreadyJpeg ? rawBlob : await convertBlobToJpeg(rawBlob);

      const blobUrl = window.URL.createObjectURL(jpegBlob);
      const link = document.createElement("a");
      link.href = blobUrl;
      const cleanTitle = (title || "food-image").replace(/[^a-zA-Z0-9-_ ]/g, "").trim().replace(/\s+/g, "-");
      link.setAttribute("download", `${cleanTitle || "food-image"}.jpg`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      return res.data;
    },
    onSuccess: (data, variables) => {
      posthog.capture("image_downloaded", {
        image_id: variables.imageId,
        image_title: variables.title,
        already_downloaded: Boolean(data?.alreadyDownloaded),
        remaining_credits: data?.remainingCredits,
      });
      trackMetaCustomEvent("ImageDownload", {
        content_name: variables.title,
        content_id: variables.imageId,
      });
      success("Image downloaded successfully!");
      fetchUser?.();
    },
    onError: (err, variables) => {
      const status = err?.response?.status;
      const data = err?.response?.data;
      posthog.capture("image_download_failed", {
        image_id: variables?.imageId,
        status_code: status,
        error_message: data?.message || err?.message,
      });
      if (status === 401) {
        promptLogin({
          actionName: "download this image",
          duration: 4000,
        });
      } else if (
        status === 403 ||
        data?.credits === 0 ||
        (typeof data?.message === "string" && data.message.toLowerCase().includes("credits"))
      ) {
        promptPricing({
          message: data?.message || "You have no download credits left. Please recharge your credits to download.",
          duration: 4000,
        });
      } else {
        notifyError(data?.message || err?.message || "Failed to download image");
      }
    },
  });

  const reportMutation = useMutation({
    mutationFn: async (imageId) => {
      const res = await apiClient.post("/api/images/report", { imageId });
      return res.data;
    },
    onSuccess: (data, imageId) => {
      posthog.capture("image_reported", { image_id: imageId });
      success("Image reported and removed from approved library.");
      queryClient.invalidateQueries({ queryKey: ["images_search"] });
    },
    onError: (err, imageId) => {
      posthog.capture("image_report_failed", {
        image_id: imageId,
        error_message: err?.response?.data?.message || err?.message,
      });
      notifyError(err?.response?.data?.message || "Failed to report image");
    },
  });

  return {
    handleDownloadImage: (imageId, title, displayUrl) =>
      downloadMutation.mutateAsync({ imageId, title, displayUrl }),
    handleReportImage: (imageId) => reportMutation.mutateAsync(imageId),
    isDownloading: downloadMutation.isPending,
    isReporting: reportMutation.isPending,
  };
}

export { useDownloadedImages } from "./useDownloadedImages";
export default useImage;
