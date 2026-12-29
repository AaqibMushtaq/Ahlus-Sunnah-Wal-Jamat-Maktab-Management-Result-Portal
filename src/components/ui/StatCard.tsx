import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  accent?: 'navy' | 'gold' | 'green' | 'red';
}> = ({ label, value, subtitle, icon: Icon, accent = 'navy' }) => {
  const iconBg = {
    navy: 'bg-navy-800 text-gold-300',
    gold: 'bg-gold-100 text-gold-700',
    green: 'bg-emerald-100 text-emerald-700',
    red: 'bg-red-100 text-red-700',
  }[accent];

  const valueColor = {
    navy: 'text-navy-900',
    gold: 'text-gold-700',
    green: 'text-emerald-700',
    red: 'text-red-700',
  }[accent];

  return (
    <div className="card-hover p-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-navy-500">{label}</p>
        <p className={cn('mt-2 text-2xl font-extrabold tracking-tight truncate', valueColor)}>{value}</p>
        {subtitle && <p className="mt-1 text-xs text-navy-400 truncate">{subtitle}</p>}
      </div>
      <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', iconBg)}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cream-300 bg-cream-50/60 px-6 py-12 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-800 text-gold-300 shadow-sm">
      <Icon className="h-6 w-6" />
    </div>
    <h3 className="mt-4 text-base font-bold text-navy-900">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-navy-500">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const ToastContainer: React.FC<{
  toasts: { id: string; type: 'success' | 'error' | 'warning' | 'info'; title: string; description?: string }[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed top-16 left-3 right-3 sm:top-auto sm:bottom-4 sm:left-auto sm:right-4 z-40 flex flex-col gap-2 sm:w-full sm:max-w-sm no-print"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {toasts.map((t) => {
        const border =
          t.type === 'success'
            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
            : t.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-900'
              : t.type === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-navy-200 bg-white text-navy-900';
        return (
          <div key={t.id} className={cn('rounded-xl border px-4 py-3 shadow-lg flex items-start justify-between gap-3', border)}>
            <div>
              <p className="text-sm font-bold">{t.title}</p>
              {t.description && <p className="mt-0.5 text-xs opacity-90">{t.description}</p>}
            </div>
            <button onClick={() => onDismiss(t.id)} className="text-xs font-bold opacity-60 hover:opacity-100">
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
};
