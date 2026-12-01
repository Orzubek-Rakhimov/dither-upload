import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { ImageIcon, MoonIcon, SunIcon, UserIcon } from 'lucide-react';
import { formatSpeed, simulatedTransport, type Transport } from 'dither-upload';
import { DitherBar, DitherPreview, DitherUpload as ReadyMadeUpload, Dropzone, useReveal, useUploader, type DropzoneHandle } from 'dither-upload/react';

// The registry component, exactly the file `npx shadcn add` copies into a project.
import { DitherUpload } from '../../registry/new-york/dither-upload/dither-upload';
import { DitherUploadGallery } from '../../registry/new-york/dither-upload/dither-upload-gallery';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { sampleFile, sampleFiles } from '../sample';

type Accent = 'neutral' | 'rose' | 'blue' | 'green';
const ACCENTS: { id: Accent; swatch: string }[] = [
  { id: 'neutral', swatch: 'oklch(0.45 0 0)' },
  { id: 'rose', swatch: 'oklch(0.645 0.246 16.439)' },
  { id: 'blue', swatch: 'oklch(0.546 0.245 262.881)' },
  { id: 'green', swatch: 'oklch(0.648 0.2 131.684)' },
];

/** Drops sample images onto the uploader inside `container`, like a real drag and drop would. */
async function dropSample(container: HTMLElement | null, count = 1) {
  const target = container?.querySelector<HTMLElement>('[data-status], .du-zone, .du-gallery');
  if (!target) return;
  const dt = new DataTransfer();
  for (const f of count > 1 ? await sampleFiles(count) : [await sampleFile()]) dt.items.add(f);
  target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}

function Card({
  title,
  description,
  code,
  children,
  className,
  samples = 1,
}: {
  title: string;
  description: React.ReactNode;
  code: string;
  children: React.ReactNode;
  className?: string;
  /** How many sample images the "Drop sample" button drops. */
  samples?: number;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  return (
    <section className={cn('bg-card text-card-foreground flex flex-col gap-5 rounded-xl border p-6 shadow-sm', className)}>
      <header className="space-y-1.5">
        <h2 className="leading-none font-semibold">{title}</h2>
        <p className="text-muted-foreground text-sm">{description}</p>
      </header>
      <div ref={ref} className="flex-1">
        {children}
      </div>
      <footer className="flex items-center justify-between gap-3">
        <code className="bg-muted text-muted-foreground truncate rounded-md px-2 py-1 font-mono text-xs">{code}</code>
        <Button size="sm" variant="outline" onClick={() => void dropSample(ref.current, samples)}>
          <ImageIcon />
          {samples > 1 ? `Drop ${samples} samples` : 'Drop sample'}
        </Button>
      </footer>
    </section>
  );
}

/** A drop zone designed from scratch with the building blocks: round avatar, ink in the accent color. */
function AvatarUpload({ transport }: { transport: Transport }) {
  const up = useUploader({ transport, maxSize: '10MB' });
  const dropzone = React.useRef<DropzoneHandle>(null);
  const leaving = useReveal(up, (f) => f.leaving);
  const revealed = useReveal(up, (f) => f.progress >= 0.999);
  const rejected = up.status === 'error' && !up.retryable;
  const showPreview = (!!up.file && !rejected) || leaving;

  let status: React.ReactNode = 'Drop a photo or click the circle · up to 10 MB';
  if (up.status === 'uploading') status = `${Math.round(up.progress * 100)}%${up.speed > 0 ? ` · ${formatSpeed(up.speed)}` : ''}`;
  else if (up.status === 'success') status = revealed ? 'Saved' : 'Finishing…';
  else if (up.status === 'error') status = <span className="text-destructive">{up.error?.message}</span>;

  return (
    <div className="flex items-center gap-6">
      <Dropzone
        ref={dropzone}
        uploader={up}
        aria-label="Upload profile photo"
        className="group focus-visible:ring-ring/50 relative size-28 shrink-0 cursor-pointer overflow-hidden rounded-full outline-none focus-visible:ring-[3px] data-[accepting]:cursor-pointer"
      >
        <DitherPreview
          uploader={up}
          effect={{ minDuration: 1800 }}
          className={cn('bg-muted text-primary absolute inset-0 size-full transition-opacity', !showPreview && 'opacity-0')}
        />
        {!showPreview && (
          <div className="text-muted-foreground group-data-[dragging]:border-primary group-data-[dragging]:text-primary absolute inset-0 grid place-items-center rounded-full border-2 border-dashed transition-colors">
            <UserIcon className="size-8" />
          </div>
        )}
      </Dropzone>
      <div className="min-w-0 space-y-2">
        <div>
          <p className="text-sm font-medium">Profile photo</p>
          <p className="text-muted-foreground text-xs tabular-nums">{status}</p>
        </div>
        <DitherBar uploader={up} className="text-primary h-[3px] w-44" />
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => dropzone.current?.open()}>
            {up.file ? 'Change' : 'Upload'}
          </Button>
          {up.file && (
            <Button size="sm" variant="ghost" onClick={up.remove}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function App() {
  const [dark, setDark] = React.useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [accent, setAccent] = React.useState<Accent>('neutral');
  const [speed, setSpeed] = React.useState(1.5);
  const [fail, setFail] = React.useState(false);

  React.useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);
  React.useLayoutEffect(() => {
    if (accent === 'neutral') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = accent;
  }, [accent]);

  // Small sample files are "inflated" to 8.4 MB so the reveal plays out like a real photo.
  const transport = React.useMemo(
    () => simulatedTransport({ bytesPerSecond: speed * 1e6, failRate: fail ? 1 : 0, fakeSize: 8_400_000 }),
    [speed, fail],
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-10 sm:py-14">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">dither-upload × shadcn/ui</h1>
          <p className="text-muted-foreground max-w-xl text-sm">
            A stock shadcn theme (Tailwind v4, oklch colors). Switch light/dark and the accent color: the canvases follow.
            The network is simulated. <a className="text-foreground underline underline-offset-4" href="./index.html">Web Component demo →</a>{' '}
            · <a className="text-foreground underline underline-offset-4" href="https://github.com/Orzubek-Rakhimov/dither-upload">GitHub</a>{' '}
            · <code className="font-mono text-xs">npm i dither-upload</code>
          </p>
        </div>
        <Button variant="outline" size="icon" onClick={() => setDark((d) => !d)} aria-label="Toggle dark mode">
          {dark ? <SunIcon /> : <MoonIcon />}
        </Button>
      </header>

      <div className="bg-muted/50 flex flex-wrap items-center gap-x-8 gap-y-4 rounded-xl border px-5 py-4 text-sm">
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground">Accent</span>
          <div className="flex gap-1.5">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-label={a.id}
                aria-pressed={accent === a.id}
                onClick={() => setAccent(a.id)}
                className="ring-offset-background aria-pressed:ring-ring size-6 rounded-full ring-2 ring-transparent ring-offset-2 transition"
                style={{ background: a.swatch }}
              />
            ))}
          </div>
        </div>
        <label className="flex items-center gap-3">
          <span className="text-muted-foreground">Upload speed</span>
          <input
            type="range"
            min={0.3}
            max={8}
            step={0.1}
            value={speed}
            onChange={(e) => setSpeed(+e.target.value)}
            className="accent-primary w-36"
          />
          <span className="w-16 tabular-nums">{speed.toFixed(1)} MB/s</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} className="accent-primary size-4" />
          <span className="text-muted-foreground">Simulate failure</span>
        </label>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card
          title="Registry component"
          description="The file `npx shadcn add` copies into your project: shadcn's Button, cn and tokens. Yours to edit."
          code="<DitherUpload transport={t} />"
        >
          <DitherUpload transport={transport} maxSize="25MB" />
        </Card>

        <Card
          title="Ready-made, themed with CSS variables"
          description={
            <>
              The <code className="font-mono">dither-upload/react</code> component, mapped to shadcn's variables. The Tailwind
              classes on it override the built-in shadow and radius.
            </>
          }
          code='className="shadow-none rounded-xl border"'
        >
          <ReadyMadeUpload
            transport={transport}
            wrapperClassName="[--du-ink:var(--foreground)] [--du-paper:var(--muted)] [--du-card:var(--card)] [--du-border:var(--border)] [--du-muted:var(--muted-foreground)] [--du-danger:var(--destructive)] [--du-success:var(--primary)]"
            className="bg-card rounded-xl border shadow-none"
          />
        </Card>

        <Card
          className="md:col-span-2"
          samples={6}
          title="Gallery: many images at once"
          description="The dither-upload-gallery registry component. Uploads run 3 at a time; each tile dithers in with its own upload. Try a slow speed."
          code="<DitherUploadGallery transport={t} maxFiles={12} />"
        >
          <DitherUploadGallery transport={transport} maxFiles={12} gridClassName="grid-cols-3 sm:grid-cols-4 md:grid-cols-6" />
        </Card>

        <Card
          className="md:col-span-2"
          title="Your own drop zone"
          description="Built from <Dropzone>, <DitherPreview> and <DitherBar>. The ink is text-primary, so it takes the accent color."
          code="<Dropzone uploader={up}><DitherPreview uploader={up} className='text-primary' /></Dropzone>"
        >
          <AvatarUpload transport={transport} />
        </Card>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
