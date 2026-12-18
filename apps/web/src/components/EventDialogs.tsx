// The three write dialogs of the workspace: create event, add field, arrange layout.
import { useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../lib/i18n';
import type { DatatypeFamily, DatatypeVersion, Event, EventField, JsonValue, Layout, LayoutItem, LayoutSlot, Visibility } from '../lib/types';
import { Dialog } from './ui';

export interface CreateEventInput {
  typeKey: string;
  parentId: string | null;
  visibility: Visibility;
}

export function NewEventDialog({
  open,
  parents,
  defaultParentId,
  busy,
  onClose,
  onCreate,
}: {
  open: boolean;
  parents: Event[];
  defaultParentId: string | null;
  busy?: boolean;
  onClose: () => void;
  onCreate: (input: CreateEventInput) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState(defaultParentId ?? '');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setParentId(defaultParentId ?? '');
    setVisibility('private');
    setError(false);
  }, [open, defaultParentId]);

  function submit() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError(true);
      return;
    }
    onCreate({ typeKey: trimmed, parentId: parentId || null, visibility });
  }

  return (
    <Dialog
      open={open}
      title={t('dlg.newEvent')}
      lead={t('dlg.newEventLead')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('event.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {t('dlg.create')}
          </button>
        </>
      }
    >
      <div className="f2">
        <label htmlFor="neTitle">{t('dlg.title')} *</label>
        <input
          id="neTitle"
          type="text"
          autoComplete="off"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setError(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
        />
        {error ? (
          <span className="field-error" role="alert" style={{ padding: 0 }}>
            {t('dlg.titleError')}
          </span>
        ) : null}
      </div>
      <div className="f2">
        <label htmlFor="neParent">{t('dlg.parent')}</label>
        <select id="neParent" value={parentId} onChange={(event) => setParentId(event.target.value)}>
          <option value="">{t('dlg.parentNone')}</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.typeKey}
            </option>
          ))}
        </select>
      </div>
      <div className="f2">
        <label htmlFor="neVisibility">{t('event.visibility')}</label>
        <select
          id="neVisibility"
          value={visibility}
          onChange={(event) => setVisibility(event.target.value as Visibility)}
        >
          <option value="private">{t('event.private')}</option>
          <option value="public">{t('event.public')}</option>
        </select>
      </div>
    </Dialog>
  );
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

function coerceInitial(baseKind: string, text: string): JsonValue {
  const trimmed = text.trim();
  if (!trimmed) return undefined as unknown as JsonValue;
  switch (baseKind) {
    case 'boolean':
      return /^(yes|true|1|y)$/i.test(trimmed);
    case 'number':
      return Number.isFinite(Number(trimmed)) ? Number(trimmed) : undefined as unknown as JsonValue;
    case 'array':
      return trimmed.split(',').map((part) => part.trim()).filter(Boolean);
    default:
      return trimmed;
  }
}

export function AddFieldDialog({
  open,
  families,
  latestVersion,
  busy,
  onClose,
  onCreate,
}: {
  open: boolean;
  families: DatatypeFamily[];
  latestVersion: (familyId: string) => DatatypeVersion | undefined;
  busy?: boolean;
  onClose: () => void;
  onCreate: (input: { fieldKey: string; label: string; datatypeVersionId: string; value?: JsonValue }) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [fieldKey, setFieldKey] = useState('');
  const [familyId, setFamilyId] = useState('');
  const [initial, setInitial] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setFieldKey('');
    setFamilyId(families[0]?.id ?? '');
    setInitial('');
    setError(null);
  }, [open, families]);

  const family = families.find((item) => item.id === familyId);
  const version = family ? latestVersion(family.id) : undefined;

  function submit() {
    const label = name.trim();
    if (!label) {
      setError(t('dlg.fieldNameError'));
      return;
    }
    const key = slugify(fieldKey || label);
    if (!key) {
      setError(t('dlg.fieldNameError'));
      return;
    }
    if (!version) {
      setError('Pick a datatype first.');
      return;
    }
    const value = family ? coerceInitial(family.baseKind, initial) : undefined;
    onCreate({
      fieldKey: key,
      label,
      datatypeVersionId: version.id,
      ...(value === undefined ? {} : { value }),
    });
  }

  return (
    <Dialog
      open={open}
      title={t('dlg.field')}
      lead={t('dlg.fieldLead')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('event.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {t('dlg.addField')}
          </button>
        </>
      }
    >
      <div className="f2">
        <label htmlFor="fdName">{t('dlg.fieldName')} *</label>
        <input
          id="fdName"
          type="text"
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
        {error ? (
          <span className="field-error" role="alert" style={{ padding: 0 }}>
            {error}
          </span>
        ) : null}
      </div>
      <div className="f2">
        <label htmlFor="fdKey">{t('dlg.fieldKey')}</label>
        <input
          id="fdKey"
          type="text"
          autoComplete="off"
          placeholder={slugify(name) || 'field_key'}
          value={fieldKey}
          onChange={(event) => setFieldKey(event.target.value)}
        />
        <span className="hint">{t('dlg.fieldKeyHint')}</span>
      </div>
      <div className="f2">
        <label htmlFor="fdType">{t('dlg.datatype')}</label>
        <select id="fdType" value={familyId} onChange={(event) => setFamilyId(event.target.value)}>
          {families.map((item) => (
            <option key={item.id} value={item.id}>
              {item.displayName} · {item.baseKind}
            </option>
          ))}
        </select>
      </div>
      <div className="f2">
        <label htmlFor="fdValue">{t('dlg.initialValue')}</label>
        <input
          id="fdValue"
          type="text"
          autoComplete="off"
          value={initial}
          onChange={(event) => setInitial(event.target.value)}
        />
      </div>
    </Dialog>
  );
}

const SLOTS: LayoutSlot[] = ['header', 'body', 'footer'];

export function LayoutDialog({
  open,
  fields,
  layout,
  busy,
  onClose,
  onSave,
}: {
  open: boolean;
  fields: EventField[];
  layout: Layout | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (items: LayoutItem[]) => void;
}) {
  const { t } = useI18n();
  const [slots, setSlots] = useState<Record<string, LayoutSlot | 'none'>>({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, LayoutSlot | 'none'> = {};
    for (const field of fields) {
      const item = layout?.items.find((entry) => entry.eventFieldId === field.id);
      next[field.id] = item ? item.slot : 'none';
    }
    setSlots(next);
  }, [open, fields, layout]);

  function save() {
    const items: LayoutItem[] = [];
    for (const slot of SLOTS) {
      fields
        .filter((field) => slots[field.id] === slot)
        .forEach((field, index) => {
          items.push({ eventFieldId: field.id, slot, x: 0, y: index, zIndex: 0 });
        });
    }
    onSave(items);
  }

  return (
    <Dialog
      open={open}
      title={t('dlg.layout')}
      lead={t('dlg.layoutLead')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('event.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            {t('dlg.saveLayout')}
          </button>
        </>
      }
    >
      {fields.length === 0 ? <p className="notice">{t('event.noFields')}</p> : null}
      <div className="od-stack" style={{ '--od-gap': '6px', maxHeight: '46vh', overflowY: 'auto' } as CSSProperties}>
        {fields.map((field) => (
          <div className="f2" key={field.id}>
            <label htmlFor={`slot-${field.id}`}>{field.label ?? field.fieldKey}</label>
            <select
              id={`slot-${field.id}`}
              value={slots[field.id] ?? 'none'}
              onChange={(event) => setSlots({ ...slots, [field.id]: event.target.value as LayoutSlot | 'none' })}
            >
              <option value="none">{t('dlg.slotNone')}</option>
              <option value="header">{t('event.headerSlot')}</option>
              <option value="body">{t('event.bodySlot')}</option>
              <option value="footer">{t('event.footerSlot')}</option>
            </select>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
