interface EmptyStateProps {
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/5 px-6 py-10 text-center">
      <p className="text-lg font-medium text-white">{title}</p>
      {description && <p className="max-w-xs text-sm text-white/60">{description}</p>}
      {action && (
        <button
          onClick={action.onClick}
          className="mt-2 min-h-11 rounded-lg bg-brand-accent px-4 py-2 text-sm font-medium text-white active:opacity-80"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
