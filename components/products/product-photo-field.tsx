"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { compressPhoto } from "@/lib/images";
import { BUCKETS, PRODUCT_IMAGE_FOLDER, UPLOAD_LIMITS, productImageUrl, storagePath } from "@/lib/storage";
import { createClient } from "@/lib/supabase/browser";

/**
 * The product photo on the product form. The photo is shrunk in the browser and
 * uploaded straight to storage as soon as it is picked; the form then saves only
 * its path with the product. Photos picked and then replaced before saving are
 * removed again, so only the saved one stays in storage.
 */
export function ProductPhotoField({
  businessId,
  value,
  savedPath,
  onChange,
  onBusyChange,
  disabled,
}: {
  businessId: string;
  /** Current path in the form, or null for no photo. */
  value: string | null;
  /** The path saved on the product (null when creating): never removed from here. */
  savedPath: string | null;
  onChange: (path: string | null) => void;
  /** True while a photo is being prepared or uploaded, so the form can wait. */
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  /** Remove a photo uploaded in this visit that is no longer wanted. The saved one stays until the product is saved. */
  function discardUnsaved(path: string | null) {
    if (path && path !== savedPath) void createClient().storage.from(BUCKETS.productImages).remove([path]);
  }

  async function onFile(file: File | undefined) {
    if (cameraRef.current) cameraRef.current.value = "";
    if (galleryRef.current) galleryRef.current.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose a photo (JPG, PNG or WebP)");
      return;
    }
    setBusy(true);
    const localUrl = URL.createObjectURL(file);
    setPreview(localUrl);
    try {
      // Phone photos are 4-12 MB; 800 px is plenty for a product tile and keeps lists fast on mobile data.
      const small = await compressPhoto(file, { maxSizeMB: 0.25, maxDimension: 800 });
      if (!(UPLOAD_LIMITS.productImage.types as readonly string[]).includes(small.type)) throw new Error("Use a JPG, PNG or WebP photo");
      if (small.size > UPLOAD_LIMITS.productImage.maxBytes) throw new Error("That photo is too large (max 2 MB). Try another one.");
      const path = storagePath(businessId, PRODUCT_IMAGE_FOLDER, small.name);
      const { error } = await createClient().storage.from(BUCKETS.productImages).upload(path, small, {
        contentType: small.type,
        cacheControl: "31536000",
        upsert: false,
      });
      if (error) {
        throw new Error(
          error.message.includes("row-level security")
            ? "You are not allowed to change product photos"
            : "Upload failed. Check your connection and try again.",
        );
      }
      discardUnsaved(value);
      onChange(path);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add the photo");
    } finally {
      setPreview(null);
      setBusy(false);
    }
  }

  function remove() {
    discardUnsaved(value);
    onChange(null);
  }

  const src = preview ?? productImageUrl(value);

  return (
    <div className="flex items-center gap-4">
      <div className="relative flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted sm:size-32">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="Product photo" className="size-full object-cover" />
        ) : (
          <ImagePlus className="size-7 text-muted-foreground" aria-hidden />
        )}
        {busy ? (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Loader2 className="size-6 animate-spin text-foreground" aria-label="Uploading photo" />
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => cameraRef.current?.click()}>
          <Camera aria-hidden /> Take photo
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => galleryRef.current?.click()}>
          <ImagePlus aria-hidden /> {value ? "Change photo" : "Choose photo"}
        </Button>
        {value && !busy ? (
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={remove}>
            <Trash2 aria-hidden /> Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
