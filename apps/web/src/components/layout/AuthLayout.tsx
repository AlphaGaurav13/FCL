import type { ReactNode } from 'react';
import { Activity } from 'lucide-react';
import { loadWebEnv } from '@/lib/env';

const appConfig = loadWebEnv();

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/40 px-4 py-12">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Activity className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <p className="text-lg font-semibold leading-tight tracking-tight">
            {appConfig.VITE_APP_NAME}
          </p>
          <p className="text-xs text-muted-foreground">Incident Intelligence Platform</p>
        </div>
      </div>

      <div className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
        <div className="mb-5 space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>

      <p className="mt-6 max-w-md text-center text-xs text-muted-foreground">
        AI-generated conclusions in SignalBridge are always framed as evidence-backed hypotheses,
        never as guaranteed facts.
      </p>
    </div>
  );
}
