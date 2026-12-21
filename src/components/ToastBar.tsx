import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface ToastBarProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBar({ toast, onDismiss }: ToastBarProps) {
  if (!toast) return null;

  const styles =
    toast.kind === 'error'
      ? 'bg-red-950 text-red-50 border-red-800'
      : toast.kind === 'info'
        ? 'bg-slate-900 text-slate-50 border-slate-700'
        : 'bg-emerald-950 text-emerald-50 border-emerald-800';

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 w-full max-w-md pointer-events-none">
      <div
        role="status"
        className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${styles}`}
      >
        {toast.kind === 'error' ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-red-300" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
        )}
        <span className="flex-1 min-w-0 break-words">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded-md opacity-80 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
