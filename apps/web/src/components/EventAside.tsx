// Right column: declared fields of the open event, and its metadata.
import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { formatDateTime, shortId } from '../lib/format';
import type { RegistryEntry } from '../lib/registry';
import type { Event, EventField } from '../lib/types';
import { Icon, useToast } from './ui';
import { ApiError } from '../lib/api';

interface Props {
  event: Event;
  fields: EventField[];
  entryFor: (versionId: string) => RegistryEntry | undefined;
  isAdmin: boolean;
  parentLabel: string | null;
  onAddField: () => void;
  onEditField: (field: EventField) => void;
  onDeleteField: (field: EventField) => void;
  onInvite: (email: string) => Promise<void>;
}

type Tab = 'fields' | 'details';

export function EventAside({
  event,
  fields,
  entryFor,
  isAdmin,
  parentLabel,
  onAddField,
  onEditField,
  onDeleteField,
  onInvite,
}: Props) {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  const [tab, setTab] = useState<Tab>('fields');
  const [email, setEmail] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  async function submitInvite() {
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setInviteError(t('aside.inviteError'));
      return;
    }
    setInviteError(null);
    setInviting(true);
    try {
      await onInvite(value);
      setEmail('');
      notify(t('aside.invited', { email: value }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setInviteError(t('aside.inviteConflict'));
      else setInviteError(error instanceof Error ? error.message : t('common.error'));
    } finally {
      setInviting(false);
    }
  }

  return (
    <aside className="aside" aria-label={t('aside.fields')}>
      <div className="aside-head">
        <h2>{tab === 'fields' ? t('aside.fields') : t('aside.details')}</h2>
        <p>{t('aside.fieldCount', { count: fields.length })}</p>
        <div className="tabs" role="tablist" aria-label={t('aside.fields')}>
          <button
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === 'fields'}
            aria-controls="panelFields"
            onClick={() => setTab('fields')}
          >
            <Icon name="layers" />
            {t('aside.fields')}
          </button>
          <button
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === 'details'}
            aria-controls="panelDetails"
            onClick={() => setTab('details')}
          >
            <Icon name="hash" />
            {t('aside.details')}
          </button>
        </div>
      </div>

      <div className="aside-scroll">
        {tab === 'fields' ? (
          <div id="panelFields" role="tabpanel">
            {fields.length === 0 ? (
              <div className="empty-note">
                <strong>{t('aside.noFields')}</strong>
                <span>{t('event.noFields')}</span>
              </div>
            ) : (
              fields.map((field) => (
                <div className="att-row" key={field.id}>
                  <span className="att-meta">
                    <span className="att-name od-truncate">{field.label ?? field.fieldKey}</span>
                    <span className="att-role od-truncate">
                      {entryFor(field.datatypeVersionId)?.family.key ?? field.fieldKey}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    title={t('event.edit')}
                    onClick={() => onEditField(field)}
                  >
                    <Icon name="tag" />
                    <span className="sr-only">{t('event.edit')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    title={t('event.delete')}
                    onClick={() => onDeleteField(field)}
                  >
                    <Icon name="x" />
                    <span className="sr-only">{t('event.delete')}</span>
                  </button>
                </div>
              ))
            )}
            <div style={{ marginTop: 'var(--space-md)' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onAddField}>
                <Icon name="plus" />
                {t('event.addField')}
              </button>
            </div>
          </div>
        ) : (
          <div id="panelDetails" role="tabpanel">
            <div className="detail-row">
              <span className="k">{t('event.type')}</span>
              <span className="v">{event.typeKey}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.state')}</span>
              <span className="v">{t(`event.${event.state === 'soft_deleted' ? 'deleted' : event.state}`)}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.visibility')}</span>
              <span className="v">{t(`event.${event.visibility}`)}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('aside.parent')}</span>
              <span className="v">{parentLabel ?? t('aside.noParent')}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.created')}</span>
              <span className="v">{formatDateTime(event.createdAt, lang)}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.updated')}</span>
              <span className="v">{formatDateTime(event.updatedAt, lang)}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.owner')}</span>
              <span className="v">{shortId(event.ownerId)}</span>
            </div>
            <div className="detail-row">
              <span className="k">{t('event.id')}</span>
              <span className="v">{event.id}</span>
            </div>

            {isAdmin ? (
              <>
                <p className="aside-sec">{t('aside.invite')}</p>
                <form
                  className="invite-row"
                  noValidate
                  onSubmit={(submitEvent) => {
                    submitEvent.preventDefault();
                    void submitInvite();
                  }}
                >
                  <label className="sr-only" htmlFor="inviteInput">
                    {t('aside.invite')}
                  </label>
                  <input
                    id="inviteInput"
                    type="email"
                    autoComplete="off"
                    placeholder="name@team.local"
                    value={email}
                    onChange={(changeEvent) => {
                      setEmail(changeEvent.target.value);
                      setInviteError(null);
                    }}
                  />
                  <button type="submit" className="btn btn-ghost btn-sm" disabled={inviting}>
                    {inviting ? t('aside.inviting') : t('aside.inviteBtn')}
                  </button>
                </form>
                {inviteError ? (
                  <p className="field-error" role="alert">
                    {inviteError}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
