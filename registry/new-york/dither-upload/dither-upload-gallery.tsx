"use client"

import * as React from "react"
import { CheckIcon, PlusIcon, UploadIcon, XIcon } from "lucide-react"
import { deriveHint, formatSpeed, type UploadItem, type UploadListOptions } from "dither-upload"
import {
  DitherBar,
  DitherPreview,
  Dropzone,
  useReveal,
  useUploadState,
  useUploads,
  type DitherPreviewEffect,
  type DropzoneHandle,
} from "dither-upload/react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

export interface DitherUploadGalleryProps extends UploadListOptions {
  className?: string
  /** Tile grid classes, e.g. "grid-cols-2 sm:grid-cols-4". */
  gridClassName?: string
  disabled?: boolean
  effect?: DitherPreviewEffect
}

/**
 * Multi-image uploader: every tile dithers in as its own upload progresses.
 * This file is yours: change the markup, copy, and classes freely.
 */
export function DitherUploadGallery({
  className,
  gridClassName,
  disabled,
  effect,
  ...options
}: DitherUploadGalleryProps) {
  const uploads = useUploads(options)
  const dropzone = React.useRef<DropzoneHandle>(null)
  const open = () => dropzone.current?.open()
  const { items, counts, dragging, error } = uploads
  const total = counts.success + counts.uploading + counts.queued + counts.error
  const hint = deriveHint(options.accept, options.maxSize)

  return (
    <div
      data-slot="dither-upload-gallery"
      className={cn(
        "bg-card text-card-foreground rounded-xl border p-1.5 shadow-sm",
        disabled && "pointer-events-none opacity-50",
        className
      )}
    >
      <Dropzone
        ref={dropzone}
        uploader={uploads}
        disabled={disabled}
        noClick
        className="group/dropzone rounded-lg outline-none"
      >
        {items.length === 0 ? (
          <button
            type="button"
            onClick={open}
            className={cn(
              "flex aspect-[16/10] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-4 text-center transition-colors outline-none",
              "focus-visible:ring-ring/50 focus-visible:ring-[3px]",
              "group-data-[dragging]/dropzone:border-primary group-data-[dragging]/dropzone:bg-accent/50"
            )}
          >
            <div className="bg-background mb-2 flex size-9 items-center justify-center rounded-md border shadow-xs">
              <UploadIcon className="size-4" />
            </div>
            <p className="text-sm font-medium">
              {dragging ? "Drop to upload" : "Drag images here"}
            </p>
            <p className={cn("text-muted-foreground text-xs", error && "text-destructive")}>
              {error ? (
                error.message
              ) : (
                <>
                  or <span className="text-foreground underline underline-offset-2">browse</span> · {hint}
                  {options.maxFiles ? ` · up to ${options.maxFiles} files` : null}
                </>
              )}
            </p>
          </button>
        ) : (
          <div
            className={cn(
              "grid grid-cols-3 gap-1.5 rounded-lg sm:grid-cols-4",
              "group-data-[dragging]/dropzone:outline-primary group-data-[dragging]/dropzone:outline-1 group-data-[dragging]/dropzone:outline-offset-2 group-data-[dragging]/dropzone:outline-dashed",
              gridClassName
            )}
          >
            {items.map((item) => (
              <Tile key={item.id} item={item} effect={effect} onRemove={uploads.remove} onRetry={uploads.retry} />
            ))}
            {uploads.remaining > 0 && (
              <button
                type="button"
                onClick={open}
                className="text-muted-foreground hover:text-foreground hover:border-foreground/40 focus-visible:ring-ring/50 flex aspect-square flex-col items-center justify-center gap-1.5 rounded-md border border-dashed text-xs transition-colors outline-none focus-visible:ring-[3px]"
              >
                <PlusIcon className="size-4" />
                Add more
              </button>
            )}
          </div>
        )}
      </Dropzone>

      {items.length > 0 && (
        <div className="flex min-h-9 items-center gap-2 px-1.5 pt-2 text-xs">
          <p
            aria-live="polite"
            className={cn("text-muted-foreground flex-1 truncate tabular-nums", error && "text-destructive")}
          >
            {error
              ? error.message
              : `${counts.success} of ${total} uploaded${
                  counts.uploading && uploads.speed > 0 ? ` · ${formatSpeed(uploads.speed)}` : ""
                }`}
          </p>
          {counts.error > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={uploads.retryAll}>
              Retry failed
            </Button>
          )}
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={uploads.clear}>
            Clear all
          </Button>
        </div>
      )}
    </div>
  )
}

const Tile = React.memo(function Tile({
  item,
  effect,
  onRemove,
  onRetry,
}: {
  item: UploadItem
  effect?: DitherPreviewEffect
  onRemove: (id: string) => void
  onRetry: (id: string) => void
}) {
  const s = useUploadState(item)
  const leaving = useReveal(item, (f) => f.leaving)
  const revealed = useReveal(item, (f) => f.progress >= 0.999)
  const hasImage = useReveal(item, (f) => !!f.image)
  const [removing, setRemoving] = React.useState(false)

  // Removing: let the image dissolve first, then drop it from the list.
  React.useEffect(() => {
    if (removing && !leaving) onRemove(item.id)
  }, [removing, leaving, onRemove, item.id])
  const remove = () => {
    if (hasImage && !removing) {
      item.uploader.remove() // starts the dissolve
      setRemoving(true)
    } else onRemove(item.id)
  }

  const rejected = s.status === "error" && !s.retryable
  const failed = s.status === "error" && s.retryable
  const done = s.status === "success" && revealed
  const queued = s.status === "idle" && !!s.file

  return (
    <div
      title={item.file.name}
      className={cn(
        "group/tile bg-muted relative aspect-square overflow-hidden rounded-md",
        rejected && "bg-card ring-destructive ring-1 ring-inset"
      )}
    >
      <DitherPreview uploader={item} effect={effect} className="bg-muted text-foreground absolute inset-0 size-full" />

      {s.preview === "unavailable" && !rejected && !leaving && (
        <div className="text-muted-foreground absolute inset-0 grid place-items-center p-2 text-center text-[11px]">
          Preview unavailable
        </div>
      )}
      {queued && (
        <span className="bg-background/90 text-muted-foreground absolute bottom-2 left-2 rounded px-1.5 py-0.5 font-mono text-[10px]">
          Waiting
        </span>
      )}
      {done && (
        <span className="absolute top-1.5 left-1.5 grid size-5 place-items-center rounded-full bg-emerald-600 text-white dark:bg-emerald-500">
          <CheckIcon className="size-3" />
        </span>
      )}
      {(rejected || failed) && (
        <div
          className={cn(
            "text-destructive absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-2 text-center text-[11px] leading-tight",
            failed && "bg-card/85"
          )}
        >
          {s.error?.message}
          {failed && (
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={() => onRetry(item.id)}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!leaving && (
        <Button
          variant="secondary"
          size="icon"
          aria-label={`${s.status === "uploading" || queued ? "Cancel" : "Remove"} ${item.file.name}`}
          onClick={remove}
          className={cn(
            "absolute top-1.5 right-1.5 size-6 opacity-0 shadow-sm transition-opacity group-hover/tile:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
            (rejected || failed) && "opacity-100"
          )}
        >
          <XIcon className="size-3.5" />
        </Button>
      )}

      <DitherBar
        uploader={item}
        className={cn(
          "text-primary absolute inset-x-2 bottom-2 h-[3px] transition-opacity",
          (done || rejected || failed || queued || leaving) && "opacity-0"
        )}
      />
    </div>
  )
})
