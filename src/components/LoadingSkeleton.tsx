export function LoadingSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-14 w-full animate-pulse rounded-xl bg-white/10" />
      ))}
    </div>
  );
}
