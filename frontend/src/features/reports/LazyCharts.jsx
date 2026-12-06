import { lazy, Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

// Charts load on demand so recharts stays out of the main bundle (the till never needs it).
const loadCharts = () => import('@/features/reports/SalesCharts');
const LazySalesBarChart = lazy(() => loadCharts().then((m) => ({ default: m.SalesBarChart })));
const LazyRankedBarChart = lazy(() => loadCharts().then((m) => ({ default: m.RankedBarChart })));

const fallback = <Skeleton className="h-64 w-full" />;

export function SalesBarChart(props) {
  return (
    <Suspense fallback={fallback}>
      <LazySalesBarChart {...props} />
    </Suspense>
  );
}

export function RankedBarChart(props) {
  return (
    <Suspense fallback={fallback}>
      <LazyRankedBarChart {...props} />
    </Suspense>
  );
}
