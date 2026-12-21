import { CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { AppIcon } from './AppIcon';

export interface InstallProgressState {
  appName: string;
  packageName: string;
  iconDataUrl?: string;
  versionName: string;
  mode: 'install' | 'update';
  percent: number;
  stageLabel: string;
  done: boolean;
}

interface InstallProgressOverlayProps {
  state: InstallProgressState | null;
}

export function InstallProgressOverlay({ state }: InstallProgressOverlayProps) {
  if (!state) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 dark:bg-black/75 backdrop-blur-xs p-4"
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-2xl dark:shadow-black/80 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <AppIcon
              src={state.iconDataUrl}
              name={state.appName}
              packageName={state.packageName}
              size="lg"
              className={state.done ? 'opacity-90' : ''}
            />
            {state.done && (
              <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-md border-2 border-white dark:border-slate-900 animate-[bounce_0.45s_ease-out_1]">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
              {state.appName}
            </div>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              {state.mode === 'update' ? 'Updating to' : 'Installing'} v{state.versionName}
            </div>
          </div>
        </div>

        {/* Compositor-only smooth animated progress bar */}
        <div className="space-y-2">
          <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out ${
                state.done ? 'bg-emerald-500' : 'bg-emerald-600'
              }`}
              style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, state.percent / 100))})` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              {state.done ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {state.mode === 'update' ? 'Update complete' : 'Installed successfully'}
                </>
              ) : state.mode === 'update' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                  {state.stageLabel}
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {state.stageLabel}
                </>
              )}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {Math.round(state.percent)}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
