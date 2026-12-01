"use client"

import * as React from "react"
import { CheckIcon, UploadIcon, XIcon } from "lucide-react"
import {
  deriveHint,
  formatBytes,
  formatEta,
  formatProgressBytes,
  formatSpeed,
  type UploaderOptions,
} from "dither-upload"
import {
  DitherBar,
  DitherPreview,
  Dropzone,
  useReveal,
  useUploader,
  type DitherPreviewEffect,
} from "dither-upload/react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

export interface DitherUploadProps extends UploaderOptions {
  className?: string
  /** Classes for the preview box, e.g. "aspect-square" for avatars. */
  previewClassName?: string
  disabled?: boolean
  effect?: DitherPreviewEffect
}

/**
 * Image uploader whose preview dithers in as the bytes go up.
 * This file is yours: change the markup, copy, and classes freely.
 */
export function DitherUpload({
  className,
  previewClassName,
  disabled,
  effect,
  ...options
}: DitherUploadProps) {
  const up = useUploader(options)
  const leaving = useReveal(up, (f) => f.leaving)
  const revealed = useReveal(up, (f) => f.progress >= 0.999)

  // A rejected file (wrong type / too big) keeps the drop zone visible with the error.
  const rejected = up.status === "error" && !up.retryable
  const hasFile = (!!up.file && !rejected) || leaving
  const done = up.status === "success" && revealed
  const failed = up.status === "error" && up.retryable

  return (
    <div
      data-slot="dither-upload"
      className={cn(
        "bg-card text-card-foreground rounded-xl border p-1.5 shadow-sm",
        disabled && "pointer-events-none opacity-50",
        className
      )}
    >
      <Dropzone
        uploader={up}
        disabled={disabled}
        className={cn(
          "group/dropzone relative aspect-[16/10] overflow-hidden rounded-lg outline-none",
          "focus-visible:ring-ring/50 focus-visible:ring-[3px]",
          previewClassName
        )}
      >
        <DitherPreview
          uploader={up}
          effect={effect}
          className={cn(
            "bg-muted text-foreground absolute inset-0 size-full transition-opacity",
            !hasFile && "opacity-0"
          )}
        />

        {!hasFile && (
          <div
            className={cn(
              "absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-4 text-center transition-colors",
              "group-data-[dragging]/dropzone:border-primary group-data-[dragging]/dropzone:bg-accent/50"
            )}
          >
            <div className="bg-background mb-2 flex size-9 items-center justify-center rounded-md border shadow-xs">
              <UploadIcon className="size-4" />
            </div>
            <p className="text-sm font-medium">
              {up.dragging ? "Drop to upload" : "Drag an image here"}
            </p>
            <p
              className={cn(
                "text-muted-foreground text-xs",
                rejected && "text-destructive"
              )}
            >
              {rejected ? (
                up.error?.message
              ) : (
                <>
                  or{" "}
                  <span className="text-foreground underline underline-offset-2">
                    browse
                  </span>{" "}
                  · {deriveHint(options.accept, options.maxSize)}
                </>
              )}
            </p>
          </div>
        )}

        {hasFile && !leaving && up.preview === "unavailable" && (
          <div className="text-muted-foreground absolute inset-0 grid place-items-center text-xs">
            Preview unavailable
          </div>
        )}
      </Dropzone>

      {hasFile && !leaving && up.file && (
        <div className="px-1.5 pt-2.5 pb-1">
          <div className="flex min-h-6 items-center gap-2">
            <span
              className="flex-1 truncate font-mono text-xs font-medium"
              title={up.file.name}
            >
              {up.file.name}
            </span>
            {up.status === "uploading" && up.speed > 0 && (
              <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
                {formatSpeed(up.speed)}
                {up.eta != null && ` · ${formatEta(up.eta)} left`}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              onClick={up.remove}
              aria-label={up.status === "uploading" ? "Cancel upload" : "Remove file"}
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>

          <div
            aria-live="polite"
            className={cn(
              "text-muted-foreground flex min-h-4 items-center gap-1 text-xs tabular-nums",
              done && "text-emerald-600 dark:text-emerald-500",
              failed && "text-destructive"
            )}
          >
            {done ? (
              <>
                <CheckIcon className="size-3" />
                Uploaded · {formatBytes(up.total)}
                {up.width && up.height ? ` · ${up.width} × ${up.height}` : null}
              </>
            ) : failed ? (
              <>
                {up.error?.message}
                <button
                  type="button"
                  className="text-foreground ml-1 underline underline-offset-2"
                  onClick={() => void up.retry()}
                >
                  Retry
                </button>
              </>
            ) : (
              formatProgressBytes(up.loaded, up.total)
            )}
          </div>

          <DitherBar uploader={up} className="text-primary mt-2 mb-1 h-[3px] w-full" />
        </div>
      )}
    </div>
  )
}
