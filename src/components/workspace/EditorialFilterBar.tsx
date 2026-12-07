import { statusLabels } from '@/db/editorial';
import type { ParagraphStatus } from '@/types/schema';

export type EditorialFilter = { status: ParagraphStatus | 'all'; comments: boolean; highlights: boolean; glossary: boolean };
export const defaultFilter: EditorialFilter = { status: 'all', comments: false, highlights: false, glossary: false };

export function EditorialFilterBar({ filters, setFilters, count, total }: {
  filters: EditorialFilter; setFilters: (filters: EditorialFilter) => void; count: number; total: number;
}) {
  return <div className="editorial-bar" aria-label="Editorial filters">
    <select className="editorial-input" aria-label="Filter by paragraph status" value={filters.status}
      onChange={(event) => setFilters({ ...filters, status: event.target.value as EditorialFilter['status'] })}>
      <option value="all">All statuses</option>
      {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <label><input type="checkbox" checked={filters.comments} onChange={(event) => setFilters({ ...filters, comments: event.target.checked })} /> Unresolved comments</label>
    <label><input type="checkbox" checked={filters.highlights} onChange={(event) => setFilters({ ...filters, highlights: event.target.checked })} /> Highlights</label>
    <label><input type="checkbox" checked={filters.glossary} onChange={(event) => setFilters({ ...filters, glossary: event.target.checked })} /> Glossary warnings</label>
    <span className="editorial-count" role="status">Showing {count} of {total} paragraphs</span>
  </div>;
}
