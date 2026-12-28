import React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'navy' | 'gold' | 'green' | 'blue' | 'red' | 'amber' | 'purple' | 'slate';

const variants: Record<BadgeVariant, string> = {
  navy: 'bg-navy-100 text-navy-800 border-navy-200',
  gold: 'bg-gold-100 text-gold-800 border-gold-300',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const Badge: React.FC<{
  variant?: BadgeVariant;
  children: React.ReactNode;
  className?: string;
}> = ({ variant = 'slate', children, className }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
      variants[variant],
      className
    )}
  >
    {children}
  </span>
);

export const FeeStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  switch (status) {
    case 'CLEARED':
      return <Badge variant="green">Cleared</Badge>;
    case 'WAIVED':
      return <Badge variant="gold">Waived</Badge>;
    case 'PARTIALLY_PAID':
      return <Badge variant="amber">Partially Paid</Badge>;
    case 'DUE':
    default:
      return <Badge variant="red">Due</Badge>;
  }
};
