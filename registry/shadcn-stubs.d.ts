// Type stubs for the shadcn app environment the registry component is copied into,
// so `pnpm typecheck` can check it here. Not shipped.
declare module '@/lib/utils' {
  export function cn(...inputs: unknown[]): string;
}
declare module '@/components/ui/button' {
  export function Button(props: {
    variant?: string;
    size?: string;
    className?: string;
    'aria-label'?: string;
    onClick?: () => void;
    'aria-label'?: string;
    children?: unknown;
  }): any;
}
declare module 'lucide-react' {
  type Icon = (props: { className?: string }) => any;
  export const CheckIcon: Icon, PlusIcon: Icon, UploadIcon: Icon, XIcon: Icon;
}
