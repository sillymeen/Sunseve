// Dynamic field renderer: one read-only presentation per base kind.
import { useI18n } from '../lib/i18n';
import { formatDate, formatDateTime, formatDuration, formatNumber, inferBaseKind, shortId } from '../lib/format';
import type { RegistryEntry } from '../lib/registry';
import type { BaseKind, EventField, JsonValue } from '../lib/types';
import { AssetView } from './AssetView';
import { Icon } from './ui';

interface Props {
  field: EventField;
  entry?: RegistryEntry;
  onOpenEvent?: (id: string) => void;
}

function isRecord(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typeLabelOf(field: EventField, entry?: RegistryEntry): string {
  if (entry) return entry.family.key.toLowerCase();
  return field.hasValue ? inferBaseKind(field.value) : 'field';
}

function primitiveChips(values: JsonValue[]): string[] {
  return values.map((item) => {
    if (item === null) return '—';
    if (typeof item === 'string') return item;
    if (typeof item === 'number') return formatNumber(item);
    if (typeof item === 'boolean') return item ? 'yes' : 'no';
    if (Array.isArray(item)) return `${item.length} items`;
    return Object.entries(item)
      .slice(0, 2)
      .map(([key, value]) => `${key}: ${String(value)}`)
      .join(' · ') || '{}';
  });
}

export function FieldValue({ field, entry, onOpenEvent }: Props) {
  const { t, lang } = useI18n();
  if (!field.hasValue) return <span className="missing-val">{t('event.noValue')}</span>;

  const value = field.value;
  const kind: BaseKind = entry?.family.baseKind ?? inferBaseKind(value);

  switch (kind) {
    case 'boolean':
      return (
        <span className={`yesno${value === true ? '' : ' off'}`}>
          <span className="box" aria-hidden="true">
            <Icon name="check" />
          </span>
          {value === true ? 'Yes' : 'No'}
        </span>
      );
    case 'number':
      return (
        <span className="val-big num">
          {typeof value === 'number' ? formatNumber(value) : String(value)}
        </span>
      );
    case 'duration': {
      const ms = typeof value === 'number' ? value : isRecord(value) ? Number(value.milliseconds) : NaN;
      return <span className="val num">{Number.isFinite(ms) ? formatDuration(ms) : '—'}</span>;
    }
    case 'datetime':
      return <span className="val num">{typeof value === 'string' ? formatDateTime(value, lang) : '—'}</span>;
    case 'interval': {
      if (!isRecord(value) || typeof value.start !== 'string' || typeof value.end !== 'string') {
        return <span className="val">—</span>;
      }
      return (
        <span className="val num">
          {formatDateTime(value.start, lang)} → {formatDateTime(value.end, lang)}
        </span>
      );
    }
    case 'coordinates': {
      if (!isRecord(value)) return <span className="val">—</span>;
      const latitude = typeof value.latitude === 'number' ? value.latitude.toFixed(5) : '?';
      const longitude = typeof value.longitude === 'number' ? value.longitude.toFixed(5) : '?';
      return <span className="val num">{latitude}, {longitude}</span>;
    }
    case 'markdown':
      return <span className="val" style={{ whiteSpace: 'pre-wrap' }}>{typeof value === 'string' ? value : ''}</span>;
    case 'array':
    case 'array_of_objects': {
      if (!Array.isArray(value)) return <span className="val">—</span>;
      if (value.length === 0) return <span className="missing-val">{t('event.noValue')}</span>;
      return (
        <span>
          {primitiveChips(value).map((label, index) => (
            <span className="chip" key={`${label}-${index}`}>
              {label}
            </span>
          ))}
        </span>
      );
    }
    case 'object': {
      if (!isRecord(value)) return <span className="val">—</span>;
      const entries = Object.entries(value);
      if (entries.length === 0) return <span className="missing-val">{t('event.noValue')}</span>;
      return (
        <ul className="obj-list">
          {entries.map(([key, item]) => (
            <li key={key}>
              <span className="k">{key}</span>
              <span className="val">{typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item)}</span>
            </li>
          ))}
        </ul>
      );
    }
    case 'entity_reference': {
      if (typeof value === 'string') return <span className="val mono">{value}</span>;
      if (!isRecord(value)) return <span className="val">—</span>;
      const id = typeof value.id === 'string' ? value.id : '';
      const entityType = typeof value.entityType === 'string' ? value.entityType : 'entity';
      if (!id) return <span className="missing-val">{t('event.noValue')}</span>;
      if (entityType === 'event' && onOpenEvent) {
        return (
          <button type="button" className="link-val" onClick={() => onOpenEvent(id)}>
            event · {shortId(id)}
          </button>
        );
      }
      return <span className="val mono">{entityType} · {shortId(id)}</span>;
    }
    case 'file':
    case 'image':
      return <AssetView value={value} kind={kind} />;
    default:
      return <span className="val">{typeof value === 'string' ? value : JSON.stringify(value)}</span>;
  }
}

export function FieldTypeTag({ field, entry }: { field: EventField; entry?: RegistryEntry }) {
  return <span className="type-tag">{typeLabelOf(field, entry)}</span>;
}

export function fieldDateLabel(value: JsonValue, lang: string): string | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatDate(value, lang);
}
