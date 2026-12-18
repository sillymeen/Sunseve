// The workbench: tree, event detail with typed fields, and the field aside.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, request, requestAll } from '../lib/api';
import { formatDate, formatDateTime, shortId } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useDatatypeRegistry } from '../lib/registry';
import { useSession } from '../lib/session';
import type { Event, EventField, JsonValue, Layout, LayoutItem, Visibility } from '../lib/types';
import { EventAside } from '../components/EventAside';
import { AddFieldDialog, LayoutDialog, NewEventDialog, type CreateEventInput } from '../components/EventDialogs';
import { FieldEditor } from '../components/FieldEditor';
import { FieldTypeTag, FieldValue } from '../components/FieldValue';
import { TreePanel } from '../components/TreePanel';
import { ErrorNote, Icon, Spinner, useToast } from '../components/ui';
import { Topbar } from '../components/Topbar';

export function Workspace() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { notify } = useToast();
  const { user } = useSession();
  const registry = useDatatypeRegistry(true);

  const [roots, setRoots] = useState<Event[]>([]);
  const [rootsLoading, setRootsLoading] = useState(true);
  const [rootsError, setRootsError] = useState<string | null>(null);
  const [childrenByParent, setChildrenByParent] = useState<Record<string, Event[]>>({});
  const childrenRef = useRef<Record<string, Event[]>>({});
  const nodesRef = useRef<Record<string, Event>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [event, setEvent] = useState<Event | null>(null);
  const [eventLoading, setEventLoading] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);
  const [ancestors, setAncestors] = useState<Event[]>([]);
  const [fields, setFields] = useState<EventField[]>([]);
  const [layout, setLayout] = useState<Layout | null>(null);

  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [dialog, setDialog] = useState<'new-event' | 'add-field' | 'layout' | null>(null);

  const remember = useCallback((events: Event[]) => {
    for (const item of events) nodesRef.current[item.id] = item;
  }, []);

  const loadRoots = useCallback(async () => {
    setRootsLoading(true);
    setRootsError(null);
    try {
      const items = await requestAll<Event>('/events');
      remember(items);
      setRoots(items);
    } catch (error) {
      setRootsError(error instanceof Error ? error.message : t('common.error'));
    } finally {
      setRootsLoading(false);
    }
  }, [remember, t]);

  const setChildren = useCallback((parentId: string, items: Event[]) => {
    childrenRef.current = { ...childrenRef.current, [parentId]: items };
    setChildrenByParent(childrenRef.current);
    remember(items);
  }, [remember]);

  const loadChildren = useCallback(async (parentId: string) => {
    if (childrenRef.current[parentId]) return;
    try {
      const items = await requestAll<Event>(`/events/${parentId}/children`);
      setChildren(parentId, items);
    } catch {
      // A hidden parent answers 404; the tree simply stays collapsed.
      setChildren(parentId, []);
    }
  }, [setChildren]);

  useEffect(() => {
    void loadRoots();
  }, [loadRoots]);

  const loadFieldsAndLayout = useCallback(async (eventId: string) => {
    const [fieldList, layoutResult] = await Promise.all([
      requestAll<EventField>(`/events/${eventId}/fields`),
      request<Layout>(`/events/${eventId}/layout`),
    ]);
    setFields(fieldList);
    setLayout(layoutResult);
  }, []);

  useEffect(() => {
    if (!id) {
      setEvent(null);
      setFields([]);
      setLayout(null);
      setAncestors([]);
      setEventError(null);
      return;
    }
    let active = true;
    setEventLoading(true);
    setEventError(null);
    setEditingFieldId(null);
    (async () => {
      try {
        const loaded = await request<Event>(`/events/${id}`);
        if (!active) return;
        remember([loaded]);
        setEvent(loaded);
        await loadFieldsAndLayout(id);
        if (!active) return;

        const chain: Event[] = [];
        const seen = new Set<string>([loaded.id]);
        let parentId = loaded.parentId;
        while (parentId && !seen.has(parentId)) {
          seen.add(parentId);
          let parent = nodesRef.current[parentId];
          if (!parent) {
            try {
              parent = await request<Event>(`/events/${parentId}`);
              remember([parent]);
            } catch {
              break;
            }
          }
          chain.unshift(parent);
          parentId = parent.parentId;
        }
        if (!active) return;
        setAncestors(chain);
        setExpanded((previous) => {
          const next = new Set(previous);
          for (const ancestor of chain) next.add(ancestor.id);
          return next;
        });
        for (const ancestor of chain) await loadChildren(ancestor.id);
      } catch (error) {
        if (!active) return;
        setEvent(null);
        setFields([]);
        setLayout(null);
        setEventError(
          error instanceof ApiError && error.status === 404 ? t('event.notFound') : error instanceof Error ? error.message : t('common.error'),
        );
      } finally {
        if (active) setEventLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, loadChildren, loadFieldsAndLayout, remember, t]);

  const parent = useMemo(() => {
    if (!event?.parentId) return null;
    return nodesRef.current[event.parentId] ?? ancestors[ancestors.length - 1] ?? null;
  }, [event, ancestors]);

  const allParents = useMemo(() => {
    const seen = new Map<string, Event>();
    for (const node of Object.values(nodesRef.current)) {
      if (node.state !== 'soft_deleted') seen.set(node.id, node);
    }
    for (const node of roots) seen.set(node.id, node);
    return [...seen.values()].sort((a, b) => a.typeKey.localeCompare(b.typeKey));
  }, [roots, childrenByParent]);

  const nodeCount = useMemo(() => {
    const ids = new Set<string>();
    roots.forEach((node) => ids.add(node.id));
    Object.values(childrenByParent).forEach((list) => list.forEach((node) => ids.add(node.id)));
    if (event) ids.add(event.id);
    return ids.size;
  }, [roots, childrenByParent, event]);

  const canEdit = Boolean(event && user && event.ownerId === user.id);

  function fail(error: unknown) {
    notify(error instanceof Error ? error.message : t('common.error'), 'error');
  }

  async function toggleNode(nodeId: string) {
    const isOpen = expanded.has(nodeId);
    setExpanded((previous) => {
      const next = new Set(previous);
      if (isOpen) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
    if (!isOpen) await loadChildren(nodeId);
  }

  async function createEvent(input: CreateEventInput) {
    setSaving(true);
    try {
      const created = await request<Event>('/events', { method: 'POST', body: input });
      remember([created]);
      setDialog(null);
      if (input.parentId) {
        await loadChildren(input.parentId);
        setExpanded((previous) => new Set(previous).add(input.parentId as string));
      } else {
        await loadRoots();
      }
      notify(t('event.created') + ` — ${created.typeKey}`);
      navigate(`/workspace/${created.id}`);
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function patchEvent(patch: { visibility?: Visibility; state?: 'active' | 'archived' }) {
    if (!event) return;
    setSaving(true);
    try {
      const updated = await request<Event>(`/events/${event.id}`, { method: 'PATCH', body: patch });
      remember([updated]);
      setEvent(updated);
      setRoots((previous) => previous.map((node) => (node.id === updated.id ? updated : node)));
      if (updated.parentId && childrenRef.current[updated.parentId]) {
        setChildren(
          updated.parentId,
          childrenRef.current[updated.parentId].map((node) => (node.id === updated.id ? updated : node)),
        );
      }
      notify(updated.typeKey);
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function deleteEvent() {
    if (!event) return;
    if (!window.confirm(`Delete “${event.typeKey}” and everything under it?`)) return;
    setSaving(true);
    try {
      await request(`/events/${event.id}`, { method: 'DELETE' });
      notify(`Deleted — ${event.typeKey}`);
      await loadRoots();
      const parentId = event.parentId;
      if (parentId) {
        childrenRef.current = { ...childrenRef.current, [parentId]: (childrenRef.current[parentId] ?? []).filter((node) => node.id !== event.id) };
        setChildrenByParent(childrenRef.current);
        navigate(`/workspace/${parentId}`);
      } else {
        navigate('/workspace');
      }
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function createField(input: { fieldKey: string; label: string; datatypeVersionId: string; value?: JsonValue }) {
    if (!event) return;
    setSaving(true);
    try {
      await request<EventField>(`/events/${event.id}/fields`, { method: 'POST', body: input });
      await loadFieldsAndLayout(event.id);
      setDialog(null);
      notify(`Field added — ${input.label}`);
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function saveValue(field: EventField, value: JsonValue) {
    setSaving(true);
    try {
      if (value === null && !field.hasValue) {
        setEditingFieldId(null);
        return;
      }
      await request(`/fields/${field.id}/value`, { method: 'PUT', body: { value } });
      if (event) await loadFieldsAndLayout(event.id);
      setEditingFieldId(null);
      notify(t('event.save'));
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function clearValue(field: EventField) {
    setSaving(true);
    try {
      await request(`/fields/${field.id}/value`, { method: 'DELETE' });
      if (event) await loadFieldsAndLayout(event.id);
      setEditingFieldId(null);
      notify(t('event.clearValue'));
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function deleteField(field: EventField) {
    if (!event) return;
    if (!window.confirm(`Delete field “${field.label ?? field.fieldKey}”?`)) return;
    setSaving(true);
    try {
      await request(`/fields/${field.id}`, { method: 'DELETE' });
      await loadFieldsAndLayout(event.id);
      notify(`Field deleted — ${field.label ?? field.fieldKey}`);
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  async function saveLayout(items: LayoutItem[]) {
    if (!event) return;
    setSaving(true);
    try {
      const next = await request<Layout>(`/events/${event.id}/layout`, { method: 'PUT', body: { items } });
      setLayout(next);
      setDialog(null);
      notify(t('dlg.saveLayout'));
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  }

  function copyLink() {
    if (!event) return;
    void navigator.clipboard?.writeText(`${window.location.origin}/workspace/${event.id}`);
    notify(t('event.copied'));
  }

  function rowFor(field: EventField) {
    const entry = registry.entryFor(field.datatypeVersionId);
    const editing = editingFieldId === field.id;
    return (
      <tr key={field.id}>
        <th scope="row">
          <div className="th-row">
            <span className="od-truncate">{field.label ?? field.fieldKey}</span>
            <FieldTypeTag field={field} entry={entry} />
          </div>
        </th>
        <td>
          {editing ? (
            <FieldEditor
              field={field}
              entry={entry}
              saving={saving}
              onSave={(value) => void saveValue(field, value)}
              onClear={() => void clearValue(field)}
              onCancel={() => setEditingFieldId(null)}
            />
          ) : (
            <div className="od-row" style={{ '--od-gap': '8px', alignItems: 'flex-start' } as CSSProperties}>
              <div className="od-fill">
                <FieldValue field={field} entry={entry} onOpenEvent={(eventId) => navigate(`/workspace/${eventId}`)} />
              </div>
              {canEdit ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => setEditingFieldId(field.id)}
                  disabled={saving}
                >
                  {t('event.edit')}
                </button>
              ) : null}
            </div>
          )}
        </td>
      </tr>
    );
  }

  const layoutSlots = (['header', 'body', 'footer'] as const).map((slot) => ({
    slot,
    fields: (layout?.items ?? [])
      .filter((item) => item.slot === slot)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((item) => fields.find((field) => field.id === item.eventFieldId))
      .filter((field): field is EventField => Boolean(field)),
  }));
  const hasLayout = (layout?.items.length ?? 0) > 0;

  const body = () => {
    if (!id) {
      return (
        <div className="dash-wrap">
          <div className="empty-note" style={{ marginTop: 'var(--space-lg)' }}>
            <strong>{t('tree.emptyTitle')}</strong>
            <span>{t('tree.emptyBody')}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ justifySelf: 'start' }}
              onClick={() => setDialog('new-event')}
            >
              <Icon name="plus" />
              {t('tree.new')}
            </button>
          </div>
        </div>
      );
    }
    if (eventLoading) return <div className="dash-wrap"><Spinner label={t('event.loading')} /></div>;
    if (eventError) return <div className="dash-wrap"><ErrorNote message={eventError} onRetry={() => navigate(0)} retryLabel={t('common.retry')} /></div>;
    if (!event) return null;

    const crumbs = [...ancestors, event];
    return (
      <>
        <nav className="crumbs" aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <span key={crumb.id} className="od-row" style={{ '--od-gap': '2px', display: 'contents' } as CSSProperties}>
                {index > 0 ? <span className="sep" aria-hidden="true">/</span> : null}
                {last ? (
                  <span className="current" aria-current="page">{crumb.typeKey}</span>
                ) : (
                  <button type="button" onClick={() => navigate(`/workspace/${crumb.id}`)}>
                    {crumb.typeKey}
                  </button>
                )}
              </span>
            );
          })}
        </nav>

        <div className="head-block">
          <div className="title-row">
            <div className="od-fill" style={{ minWidth: 'min(100%, 380px)' }}>
              <h1>{event.typeKey}</h1>
            </div>
            <div className="head-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={copyLink}>
                <Icon name="share" />
                {t('event.copyLink')}
              </button>
              {canEdit ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void patchEvent({ state: event.state === 'archived' ? 'active' : 'archived' })}
                    disabled={saving}
                  >
                    <Icon name="archive" />
                    {event.state === 'archived' ? t('event.restore') : t('event.archive')}
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void deleteEvent()} disabled={saving}>
                    <Icon name="x" />
                    {t('event.delete')}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className="meta-line">
            <span className="m">
              <Icon name="cal" />
              <strong className="num">{formatDate(event.createdAt, lang)}</strong>
            </span>
            <span className="m">
              <Icon name="clock" />
              <span>{formatDateTime(event.updatedAt, lang)}</span>
            </span>
            <span className="m">
              <Icon name="users" />
              <span>{t('event.owner')} · {shortId(event.ownerId)}</span>
            </span>
            <span className="m">
              <Icon name="layers" />
              <span>{t('aside.fields')} · {fields.length}</span>
            </span>
          </div>

          <div className="slot-line">
            <span className={`badge ${event.state === 'archived' ? 'badge-archived' : 'badge-active'}`}>
              <span className="b-dot" />
              {event.state === 'archived' ? t('event.archived') : t('event.active')}
            </span>
            <span className={`badge ${event.visibility === 'public' ? 'badge-public' : 'badge-private'}`}>
              <Icon name={event.visibility === 'public' ? 'globe' : 'lock'} />
              {event.visibility === 'public' ? t('event.public') : t('event.private')}
            </span>
            <span className="rule" aria-hidden="true" />
            <span>{t('event.layout')} · {hasLayout ? layout?.items.length : 0}</span>
          </div>
        </div>

        <div className="body-scroll" tabIndex={0} aria-label="Event body">
          <div className="section-label">
            <h2>{t('event.attributes')}</h2>
            <span className="spacer" />
            <span className="count">{fields.length} {t('event.fields')}</span>
            {canEdit ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDialog('add-field')}>
                <Icon name="plus" />
                {t('event.addField')}
              </button>
            ) : null}
            {canEdit && fields.length > 0 ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDialog('layout')}>
                <Icon name="grid" />
                {t('event.arrange')}
              </button>
            ) : null}
          </div>

          {fields.length === 0 ? (
            <p style={{ color: 'var(--color-faint)', fontSize: 'var(--text-sm)', margin: 0 }}>{t('event.noFields')}</p>
          ) : hasLayout ? (
            layoutSlots.map(({ slot, fields: slotFields }) =>
              slotFields.length === 0 ? null : (
                <div key={slot}>
                  <div className="section-label">
                    <h2>
                      {slot === 'header' ? t('event.headerSlot') : slot === 'body' ? t('event.bodySlot') : t('event.footerSlot')}
                    </h2>
                    <span className="spacer" />
                    <span className="count">{slotFields.length}</span>
                    <span className="rule" aria-hidden="true" />
                  </div>
                  <table className="attr-table">
                    <tbody>{slotFields.map(rowFor)}</tbody>
                  </table>
                </div>
              ),
            )
          ) : (
            <>
              {!hasLayout ? <p className="missing-val" style={{ marginTop: 0 }}>{t('event.layoutHint')}</p> : null}
              <table className="attr-table">
                <tbody>{fields.map(rowFor)}</tbody>
              </table>
            </>
          )}

          {!canEdit ? <p className="missing-val" style={{ marginTop: 'var(--space-md)' }}>{t('event.readOnly')}</p> : null}
        </div>

        <div className="foot-bar">
          <span className="f">
            <span className="f-label">{t('event.state')}</span>
            <span className={`badge ${event.state === 'archived' ? 'badge-archived' : 'badge-active'}`}>
              <span className="b-dot" />
              {event.state === 'archived' ? t('event.archived') : t('event.active')}
            </span>
          </span>
          <span className="f">
            <span className="f-label">{t('aside.fields')}</span>
            <strong>{fields.length}</strong>
          </span>
          <span className="f">
            <span className="f-label">{t('event.layout')}</span>
            <strong>{hasLayout ? `${layout?.items.length ?? 0}` : '—'}</strong>
          </span>
          <span className="f" style={{ marginLeft: 'auto' }}>
            <span className="f-label">{t('event.visibility')}</span>
            {canEdit ? (
              <span className="seg" role="group" aria-label={t('event.visibility')}>
                <button
                  type="button"
                  aria-pressed={event.visibility === 'private'}
                  disabled={saving}
                  onClick={() => void patchEvent({ visibility: 'private' })}
                >
                  <Icon name="lock" />
                  {t('event.private')}
                </button>
                <button
                  type="button"
                  aria-pressed={event.visibility === 'public'}
                  disabled={saving}
                  onClick={() => void patchEvent({ visibility: 'public' })}
                >
                  <Icon name="globe" />
                  {t('event.public')}
                </button>
              </span>
            ) : (
              <span>{event.visibility === 'public' ? t('event.public') : t('event.private')}</span>
            )}
          </span>
        </div>
      </>
    );
  };

  return (
    <>
      <Topbar
        active="events"
        onToggleTree={() => setTreeOpen((open) => !open)}
        health="ok"
        hostLabel={window.location.host}
      />
      <div className={`shell${event ? '' : ' narrow'}`}>
        <TreePanel
          roots={roots}
          loading={rootsLoading}
          error={rootsError}
          childrenByParent={childrenByParent}
          expanded={expanded}
          selectedId={id ?? null}
          nodeCount={nodeCount}
          open={treeOpen}
          onToggle={(nodeId) => void toggleNode(nodeId)}
          onSelect={(nodeId) => {
            navigate(`/events/${nodeId}`);
            setTreeOpen(false);
          }}
          onNewEvent={() => setDialog('new-event')}
          onRetry={() => void loadRoots()}
        />
        <main className="main-col" id="mainRegion" tabIndex={-1}>
          {body()}
        </main>
        {event ? (
          <EventAside
            event={event}
            fields={fields}
            entryFor={registry.entryFor}
            isAdmin={Boolean(user?.isAdmin)}
            parentLabel={parent ? parent.typeKey : null}
            onAddField={() => setDialog('add-field')}
            onEditField={(field) => setEditingFieldId(field.id)}
            onDeleteField={(field) => void deleteField(field)}
            onInvite={async (email) => {
              await request('/auth/invite', { method: 'POST', body: { email } });
            }}
          />
        ) : null}
      </div>

      <NewEventDialog
        open={dialog === 'new-event'}
        parents={allParents}
        defaultParentId={event?.id ?? null}
        busy={saving}
        onClose={() => setDialog(null)}
        onCreate={(input) => void createEvent(input)}
      />
      <AddFieldDialog
        open={dialog === 'add-field'}
        families={registry.families}
        latestVersion={registry.latestVersion}
        busy={saving}
        onClose={() => setDialog(null)}
        onCreate={(input) => void createField(input)}
      />
      <LayoutDialog
        open={dialog === 'layout'}
        fields={fields}
        layout={layout}
        busy={saving}
        onClose={() => setDialog(null)}
        onSave={(items) => void saveLayout(items)}
      />
    </>
  );
}
