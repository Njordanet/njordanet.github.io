import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { SubscriberRecord } from '../types';
import { formatDateShort } from '../utils/format';

interface SubscribersViewProps {
  onConfirmedCountChange: (count: number) => void;
}

type SubStatusFilter = 'all' | 'confirmed' | 'pending' | 'unsubscribed';

export function SubscribersView({ onConfirmedCountChange }: SubscribersViewProps) {
  const [subscribers, setSubscribers] = useState<SubscriberRecord[]>([]);
  const [counts, setCounts] = useState({
    confirmed: 0,
    pending: 0,
    unsubscribed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SubStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadSubscribers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listSubscribers();
      setSubscribers(res.subscribers);
      setCounts(res.counts);
      onConfirmedCountChange(res.counts.confirmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load subscribers.');
    } finally {
      setLoading(false);
    }
  }, [onConfirmedCountChange]);

  useEffect(() => {
    void loadSubscribers();
  }, [loadSubscribers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscribers.filter((sub) => {
      if (filter !== 'all' && sub.status !== filter) return false;
      if (q && !sub.email.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [subscribers, filter, search]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteSubscriber(id);
      const nextList = subscribers.filter((s) => s.id !== id);
      const nextCounts = {
        confirmed: nextList.filter((s) => s.status === 'confirmed').length,
        pending: nextList.filter((s) => s.status === 'pending').length,
        unsubscribed: nextList.filter((s) => s.status === 'unsubscribed').length,
      };
      setSubscribers(nextList);
      setCounts(nextCounts);
      onConfirmedCountChange(nextCounts.confirmed);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove subscriber.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="nb-cms-stack">
      <section className="box">
        <div className="box-header box-header--dotgrid nb-cms-card-header">
          <div>
            <h2>newsletter subscribers</h2>
            <p className="nb-cms-card-sub">
              Double opt-in readers synced with Resend audiences.
            </p>
          </div>
          <a
            href={api.getSubscribersExportUrl()}
            download="subscribers.csv"
            className="nb-btn-secondary nb-cms-btn-sm"
          >
            <Download size={14} />
            <span>Export CSV</span>
          </a>
        </div>

        <div className="box-body">
          <div className="nb-cms-stats-grid">
            <div className="nb-cms-stat-card">
              <span className="nb-cms-stat-label">Confirmed</span>
              <strong className="nb-cms-stat-value">{counts.confirmed}</strong>
            </div>
            <div className="nb-cms-stat-card">
              <span className="nb-cms-stat-label">Pending</span>
              <strong className="nb-cms-stat-value">{counts.pending}</strong>
            </div>
            <div className="nb-cms-stat-card">
              <span className="nb-cms-stat-label">Unsubscribed</span>
              <strong className="nb-cms-stat-value">{counts.unsubscribed}</strong>
            </div>
            <div className="nb-cms-stat-card">
              <span className="nb-cms-stat-label">Total</span>
              <strong className="nb-cms-stat-value">{subscribers.length}</strong>
            </div>
          </div>

          <div className="nb-cms-filter-row" style={{ marginTop: 16 }}>
            <div className="nb-cms-pills" role="tablist">
              {(
                [
                  { id: 'all', label: 'All', count: subscribers.length },
                  { id: 'confirmed', label: 'Confirmed', count: counts.confirmed },
                  { id: 'pending', label: 'Pending', count: counts.pending },
                  { id: 'unsubscribed', label: 'Unsubscribed', count: counts.unsubscribed },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  className={`nb-tag-tab nb-cms-filter-btn${filter === tab.id ? ' active' : ''}`}
                  onClick={() => setFilter(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="nb-tag-count">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="nb-cms-search-wrap">
              <Search size={14} className="nb-cms-search-icon" aria-hidden="true" />
              <input
                type="search"
                className="nb-cms-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by email…"
                aria-label="Filter subscribers by email"
              />
            </div>
          </div>

          {error && <div className="nb-alert-error" style={{ marginTop: 14 }}>{error}</div>}
        </div>
      </section>

      <section className="box">
        <div className="box-body">
          {loading ? (
            <div className="nb-empty-state">
              <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
              Loading subscribers…
            </div>
          ) : filtered.length === 0 ? (
            <div className="nb-empty-state">No subscribers match the current filter.</div>
          ) : (
            <div className="nb-table-wrap nb-cms-table-wrap">
              <table className="nb-cms-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th>Confirmed / Updated</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((sub) => (
                    <tr key={sub.id}>
                      <td>
                        <strong>{sub.email}</strong>
                      </td>
                      <td>
                        <span className={`nb-sub-badge is-${sub.status}`}>{sub.status}</span>
                      </td>
                      <td>{formatDateShort(sub.created_at)}</td>
                      <td>
                        {sub.status === 'unsubscribed'
                          ? formatDateShort(sub.unsubscribed_at)
                          : formatDateShort(sub.confirmed_at)}
                      </td>
                      <td className="nb-cms-table-actions">
                        {confirmDeleteId === sub.id ? (
                          <div className="nb-cms-confirm-group">
                            <button
                              type="button"
                              className="nb-cms-btn-danger nb-cms-btn-xs"
                              onClick={() => void handleDelete(sub.id)}
                              disabled={deletingId === sub.id}
                            >
                              {deletingId === sub.id ? 'Removing…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              className="nb-btn-secondary nb-cms-btn-xs"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="nb-btn-secondary nb-cms-btn-xs nb-cms-btn-icon-danger"
                            onClick={() => setConfirmDeleteId(sub.id)}
                            title="Remove subscriber"
                            aria-label={`Remove ${sub.email}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
