// Event tree: roots, lazy children, client-side filter over loaded nodes.
import { useMemo, useState, type CSSProperties } from 'react';
import { useI18n } from '../lib/i18n';
import type { Event } from '../lib/types';
import { ErrorNote, Icon, Spinner } from './ui';

interface Props {
  roots: Event[];
  loading: boolean;
  error: string | null;
  childrenByParent: Record<string, Event[] | undefined>;
  expanded: Set<string>;
  selectedId: string | null;
  nodeCount: number;
  /** Mobile: the panel is hidden until the topbar toggle opens it. */
  open?: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onNewEvent: () => void;
  onRetry: () => void;
}

export function TreePanel({
  roots,
  loading,
  error,
  childrenByParent,
  expanded,
  selectedId,
  nodeCount,
  open,
  onToggle,
  onSelect,
  onNewEvent,
  onRetry,
}: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  const matchIds = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    const ids = new Set<string>();
    const walk = (nodes: Event[]) => {
      for (const node of nodes) {
        if (node.typeKey.toLowerCase().includes(needle)) ids.add(node.id);
        const children = childrenByParent[node.id];
        if (children) walk(children);
      }
    };
    walk(roots);
    return ids;
  }, [query, roots, childrenByParent]);

  function renderNode(node: Event, depth: number) {
    if (matchIds && !matchIds.has(node.id)) return null;
    const children = childrenByParent[node.id];
    const hasChildren = children === undefined || children.length > 0;
    const isOpen = matchIds ? true : expanded.has(node.id);
    const statusCls = node.state === 'archived' ? ' is-archived' : '';

    return (
      <li key={node.id}>
        <div className="od-row" style={{ '--od-gap': '2px' } as CSSProperties}>
          {hasChildren ? (
            <button
              type="button"
              className="tree-toggle"
              aria-expanded={isOpen}
              aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${node.typeKey}`}
              onClick={() => onToggle(node.id)}
            >
              <Icon name="chev" />
            </button>
          ) : (
            <span className="tree-toggle tree-toggle-leaf" aria-hidden="true" />
          )}
          <button
            type="button"
            role="treeitem"
            className={`tree-item od-fill${statusCls}`}
            aria-selected={selectedId === node.id}
            aria-level={depth + 1}
            onClick={() => onSelect(node.id)}
          >
            <span className="tree-label-txt od-truncate" title={node.typeKey}>
              {node.typeKey}
            </span>
            {node.state === 'archived' ? <span className="tree-flag arch">{t('event.archived')}</span> : null}
          </button>
        </div>
        {isOpen && children && children.length > 0 ? (
          <ul className="tree-step" role="group">
            {children.map((child) => renderNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <aside className={open ? 'tree-col open' : 'tree-col'} aria-label="Event hierarchy">
      <div className="tree-tools">
        <button type="button" className="btn btn-primary" onClick={onNewEvent}>
          <Icon name="plus" />
          {t('tree.new')}
        </button>
        <div className="search-box">
          <Icon name="search" />
          <label className="sr-only" htmlFor="treeSearch">
            {t('tree.search')}
          </label>
          <input
            id="treeSearch"
            type="search"
            placeholder={`${t('tree.search')}…`}
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      <div className="tree-scroll">
        {loading ? <Spinner label={t('tree.loading')} /> : null}
        {error ? <ErrorNote message={error} onRetry={onRetry} retryLabel={t('tree.retry')} /> : null}
        {!loading && !error && roots.length === 0 ? (
          <div className="empty-note">
            <strong>{t('tree.emptyTitle')}</strong>
            <span>{t('tree.emptyBody')}</span>
            <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} onClick={onNewEvent}>
              <Icon name="plus" />
              {t('tree.new')}
            </button>
          </div>
        ) : null}
        {!loading && !error && roots.length > 0 && matchIds && matchIds.size === 0 ? (
          <div className="empty-note">
            <strong>{t('tree.noMatch')}</strong>
            <span>“{query}”</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ justifySelf: 'start' }}
              onClick={() => setQuery('')}
            >
              {t('tree.clear')}
            </button>
          </div>
        ) : null}
        {roots.length > 0 ? (
          <ul className="tree" role="tree">
            {roots.map((node) => renderNode(node, 0))}
          </ul>
        ) : null}
      </div>

      <div className="tree-foot">
        <strong>
          <span className="dot" aria-hidden="true" />
          {t('tree.count')}: {nodeCount}
        </strong>
        <span className="mono">sunseve · {t('brand.sub')}</span>
      </div>
    </aside>
  );
}
