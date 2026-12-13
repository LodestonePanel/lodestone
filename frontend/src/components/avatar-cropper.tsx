"use client";

import { ImagePlus, Loader2, RotateCcw, RotateCw, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { notifyError } from "@/lib/toast";

const VIEW = 320;
const OUTPUT = 512;
const MAX_FILE = 10 * 1024 * 1024;

type Size = { w: number; h: number };
type Offset = { x: number; y: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Avatar cropping dialog: crop, zoom and rotate, then hand the cropped PNG to the caller. */
export function AvatarCropper({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (dataUrl: string) => Promise<void>;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [dims, setDims] = useState<Size>({ w: 1, h: 1 });
  const [viewport, setViewport] = useState(VIEW);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (open) return;
    setSrc(null);
    setDims({ w: 1, h: 1 });
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  }, [open]);

  useEffect(() => {
    if (!open || !src || !frameRef.current) return;
    const node = frameRef.current;
    const measure = () => setViewport(node.getBoundingClientRect().width || VIEW);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, src]);

  const ratio = dims.w / dims.h;
  const coverW = ratio >= 1 ? viewport * ratio : viewport;
  const coverH = ratio >= 1 ? viewport : viewport / ratio;

  const clampOffset = useCallback(
    (next: Offset, nextZoom = zoom, nextRotation = rotation): Offset => {
      const sideways = Math.abs(nextRotation % 180) === 90;
      const width = sideways ? coverH : coverW;
      const height = sideways ? coverW : coverH;
      const maxX = Math.max(0, (width * nextZoom - viewport) / 2);
      const maxY = Math.max(0, (height * nextZoom - viewport) / 2);
      return { x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) };
    },
    [zoom, rotation, coverW, coverH, viewport],
  );

  function applyZoom(next: number) {
    setZoom(next);
    setOffset((current) => clampOffset(current, next));
  }

  function rotate(delta: number) {
    const next = (rotation + delta + 360) % 360;
    setRotation(next);
    setOffset((current) => clampOffset(current, zoom, next));
  }

  function loadFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notifyError("Choose an image file.", "Invalid file");
      return;
    }
    if (file.size > MAX_FILE) {
      notifyError("The image must be 10 MiB or smaller.", "Image too large");
      return;
    }
    const reader = new FileReader();
    reader.addEventListener(
      "load",
      () => {
        const dataUrl = String(reader.result);
        const image = new window.Image();
        image.addEventListener("load", () => {
          setDims({ w: image.naturalWidth, h: image.naturalHeight });
          setSrc(dataUrl);
          setZoom(1);
          setRotation(0);
          setOffset({ x: 0, y: 0 });
        });
        image.addEventListener("error", () =>
          notifyError("Could not read that image.", "Invalid image"),
        );
        image.src = dataUrl;
      },
      { once: true },
    );
    reader.addEventListener(
      "error",
      () => notifyError("Could not read that file.", "Read failed"),
      {
        once: true,
      },
    );
    reader.readAsDataURL(file);
  }

  /** CSS for the image inside a square crop viewport of the given size. */
  function frameStyle(size: number): CSSProperties {
    const scale = size / viewport;
    return {
      width: coverW * scale,
      height: coverH * scale,
      left: "50%",
      top: "50%",
      translate: "-50% -50%",
      transform: `translate(${offset.x * scale}px, ${offset.y * scale}px) rotate(${rotation}deg) scale(${zoom})`,
    };
  }

  async function save() {
    if (!src || saving) return;
    setSaving(true);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new window.Image();
        element.addEventListener("load", () => resolve(element), { once: true });
        element.addEventListener("error", () => reject(new Error("Could not decode the image.")), {
          once: true,
        });
        element.src = src;
      });
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT;
      canvas.height = OUTPUT;
      const context = canvas.getContext("2d");
      if (!context) {
        notifyError("Your browser does not support image editing.", "Cannot crop image");
        return;
      }
      const scale = OUTPUT / viewport;
      context.translate(OUTPUT / 2, OUTPUT / 2);
      context.translate(offset.x * scale, offset.y * scale);
      context.rotate((rotation * Math.PI) / 180);
      context.scale(zoom, zoom);
      context.drawImage(
        image,
        (-coverW * scale) / 2,
        (-coverH * scale) / 2,
        coverW * scale,
        coverH * scale,
      );
      await onSave(canvas.toDataURL("image/png"));
      onOpenChange(false);
    } catch {
      // The upload handler reports its own errors; keep the dialog open so the
      // user can adjust the crop or try another image.
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit profile picture</DialogTitle>
          <DialogDescription>
            Crop, zoom and rotate your image. It is downscaled to 256×256 and saved as AVIF.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(event) => {
            loadFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />

        {src ? (
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="min-w-0">
              <div
                ref={frameRef}
                className="relative aspect-square w-full touch-none cursor-grab overflow-hidden rounded-xl border bg-muted/30 active:cursor-grabbing"
                onPointerDown={(event) => {
                  if (saving) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
                }}
                onPointerMove={(event) => {
                  const current = drag.current;
                  if (!current) return;
                  setOffset(
                    clampOffset({
                      x: current.ox + event.clientX - current.x,
                      y: current.oy + event.clientY - current.y,
                    }),
                  );
                }}
                onPointerUp={() => {
                  drag.current = null;
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
              >
                <img
                  src={src}
                  alt="Crop area"
                  draggable={false}
                  className="pointer-events-none absolute max-w-none select-none"
                  style={frameStyle(viewport)}
                />
                <div className="pointer-events-none absolute inset-0" aria-hidden>
                  <span className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                  <span className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                  <span className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                  <span className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="shrink-0 text-xs text-muted-foreground">Zoom</span>
                <Slider
                  aria-label="Zoom"
                  className="min-w-0 flex-1"
                  value={[zoom]}
                  min={1}
                  max={3}
                  step={0.01}
                  onValueChange={(values) =>
                    applyZoom(typeof values === "number" ? values : (values[0] ?? 1))
                  }
                />
                <span className="w-9 shrink-0 text-right font-mono text-xs text-muted-foreground">
                  {zoom.toFixed(1)}×
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <div className="relative size-12 shrink-0 overflow-hidden rounded-full border bg-muted">
                  <img
                    src={src}
                    alt="Crop preview"
                    draggable={false}
                    className="pointer-events-none absolute max-w-none select-none"
                    style={frameStyle(48)}
                  />
                </div>
                <span className="text-xs text-muted-foreground">Preview</span>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => rotate(-90)}
                  aria-label="Rotate left"
                >
                  <RotateCcw />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => rotate(90)}
                  aria-label="Rotate right"
                >
                  <RotateCw />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() => {
                    setZoom(1);
                    setRotation(0);
                    setOffset({ x: 0, y: 0 });
                  }}
                >
                  Reset
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus data-icon="inline-start" />
                Replace
              </Button>
            </div>
          </div>
        ) : (
          <div
            className="grid place-items-center rounded-xl border border-dashed px-4 py-10 text-center"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              loadFile(event.dataTransfer.files[0]);
            }}
          >
            <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Upload className="size-5" />
            </span>
            <p className="mt-3 text-sm font-medium">Drop an image here</p>
            <p className="mt-1 text-xs text-muted-foreground">PNG, JPEG or WebP up to 10 MiB</p>
            <Button type="button" className="mt-4" onClick={() => fileInput.current?.click()}>
              Choose an image
            </Button>
          </div>
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <Button type="button" onClick={() => void save()} disabled={!src || saving}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            Save picture
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
