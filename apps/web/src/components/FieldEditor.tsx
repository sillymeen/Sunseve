// Typed value editor for one field. The shape written here is the shape the API
// validates against the pinned datatype version.
import { useRef, useState } from 'react';
import { deleteAsset, uploadAsset } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { emptyValue, fromDatetimeLocal, inferBaseKind, toDatetimeLocal } from '../lib/format';
import type { RegistryEntry } from '../lib/registry';
import type { BaseKind, EventField, JsonValue } from '../lib/types';
import { AssetView, fileValueOf } from './AssetView';

interface Props {
  field: EventField;
  entry?: RegistryEntry;
  saving?: boolean;
  onSave: (value: JsonValue) => void;
  onClear: () => void;
  onCancel: () => void;
}

function isRecord(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function FieldEditor({ field, entry, saving, onSave, onClear, onCancel }: Props) {
  const { t } = useI18n();
  const kind: BaseKind = entry?.family.baseKind ?? (field.hasValue ? inferBaseKind(field.value) : 'text');
  const [draft, setDraft] = useState<JsonValue>(field.hasValue ? field.value : emptyValue(kind));
  const [jsonText, setJsonText] = useState(() =>
    kind === 'object' || kind === 'array_of_objects' || kind === 'array' ? JSON.stringify(field.hasValue ? field.value : emptyValue(kind), null, 2) : '',
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const isAssetKind = kind === 'file' || kind === 'image';
  // A file/image field cannot be saved without an uploaded asset: the value
  // must be the metadata object the API validated.
  const canSave = !isAssetKind || fileValueOf(draft) !== null;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    const previous = fileValueOf(draft);
    try {
      const asset = await uploadAsset(file, { eventId: field.eventId });
      setDraft({ assetId: asset.id, name: asset.name, mediaType: asset.mediaType, size: asset.size });
      // The replaced bytes are no longer used by this field. The API keeps the
      // old asset when another field still references it (409).
      if (previous && previous.assetId !== asset.id) void deleteAsset(previous.assetId).catch(() => undefined);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : '');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  const textValue = typeof draft === 'string' ? draft : '';
  const numberValue = typeof draft === 'number' ? draft : 0;

  function submit() {
    if (kind === 'object' || kind === 'array_of_objects' || kind === 'array') {
      try {
        const parsed = JSON.parse(jsonText) as JsonValue;
        const expectedArray = kind !== 'object';
        if (expectedArray ? !Array.isArray(parsed) : typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          setJsonError(expectedArray ? 'Expected a JSON array.' : 'Expected a JSON object.');
          return;
        }
        onSave(parsed);
      } catch {
        setJsonError('That is not valid JSON.');
      }
      return;
    }
    if (kind === 'entity_reference') {
      const id = isRecord(draft) && typeof draft.id === 'string' ? draft.id.trim() : '';
      if (!id) {
        onSave(null);
        return;
      }
      onSave({ entityType: 'event', id });
      return;
    }
    onSave(draft);
  }

  return (
    <div className="od-stack" style={{ '--od-gap': '8px' } as React.CSSProperties}>
      {renderControl()}
      {jsonError ? <p className="field-error" role="alert" style={{ margin: 0, padding: 0 }}>{jsonError}</p> : null}
      <div className="od-cluster" style={{ gap: '6px' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={submit} disabled={saving || uploading || !canSave}>
          {t('event.save')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={saving}>
          {t('event.cancel')}
        </button>
        {field.hasValue ? (
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClear} disabled={saving}>
            {t('event.clearValue')}
          </button>
        ) : null}
      </div>
    </div>
  );

  function renderControl() {
    switch (kind) {
      case 'boolean':
        return (
          <label className="od-row" style={{ '--od-gap': '8px' } as React.CSSProperties}>
            <input
              type="checkbox"
              checked={draft === true}
              onChange={(event) => setDraft(event.target.checked)}
              style={{ width: 18, height: 18, accentColor: 'var(--color-accent)' }}
            />
            <span>{draft === true ? 'Yes' : 'No'}</span>
          </label>
        );
      case 'number':
        return (
          <input
            className="f2"
            type="number"
            value={numberValue}
            step={entry?.version.defaultConstraints.integer ? 1 : 'any'}
            onChange={(event) => setDraft(event.target.value === '' ? 0 : Number(event.target.value))}
            style={inputStyle}
          />
        );
      case 'duration':
        return (
          <label className="od-row" style={{ '--od-gap': '8px' } as React.CSSProperties}>
            <input
              type="number"
              min={0}
              value={Math.round(numberValue / 60000)}
              onChange={(event) => setDraft(Number(event.target.value) * 60000)}
              style={inputStyle}
            />
            <span className="unit">minutes</span>
          </label>
        );
      case 'datetime':
        return (
          <input
            type="datetime-local"
            value={toDatetimeLocal(draft)}
            onChange={(event) => setDraft(fromDatetimeLocal(event.target.value) ?? draft)}
            style={inputStyle}
          />
        );
      case 'interval': {
        const record = isRecord(draft) ? draft : {};
        const start = typeof record.start === 'string' ? record.start : '';
        const end = typeof record.end === 'string' ? record.end : '';
        return (
          <div className="od-stack" style={{ '--od-gap': '6px' } as React.CSSProperties}>
            <label className="od-stack" style={{ '--od-gap': '4px' } as React.CSSProperties}>
              <span className="mono">start</span>
              <input
                type="datetime-local"
                value={toDatetimeLocal(start)}
                onChange={(event) =>
                  setDraft({ start: fromDatetimeLocal(event.target.value) ?? start, end })
                }
                style={inputStyle}
              />
            </label>
            <label className="od-stack" style={{ '--od-gap': '4px' } as React.CSSProperties}>
              <span className="mono">end</span>
              <input
                type="datetime-local"
                value={toDatetimeLocal(end)}
                onChange={(event) =>
                  setDraft({ start, end: fromDatetimeLocal(event.target.value) ?? end })
                }
                style={inputStyle}
              />
            </label>
          </div>
        );
      }
      case 'coordinates': {
        const record = isRecord(draft) ? draft : {};
        const latitude = typeof record.latitude === 'number' ? record.latitude : 0;
        const longitude = typeof record.longitude === 'number' ? record.longitude : 0;
        return (
          <div className="od-row" style={{ '--od-gap': '6px' } as React.CSSProperties}>
            <input
              type="number"
              step="any"
              aria-label="Latitude"
              value={latitude}
              onChange={(event) => setDraft({ latitude: Number(event.target.value), longitude })}
              style={inputStyle}
            />
            <input
              type="number"
              step="any"
              aria-label="Longitude"
              value={longitude}
              onChange={(event) => setDraft({ latitude, longitude: Number(event.target.value) })}
              style={inputStyle}
            />
          </div>
        );
      }
      case 'object':
      case 'array_of_objects':
      case 'array':
        return (
          <textarea
            value={jsonText}
            spellCheck={false}
            onChange={(event) => {
              setJsonText(event.target.value);
              setJsonError(null);
            }}
            style={{ ...inputStyle, minHeight: 96, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}
          />
        );
      case 'entity_reference': {
        const id = isRecord(draft) && typeof draft.id === 'string' ? draft.id : '';
        return (
          <input
            type="text"
            value={id}
            placeholder="event id (uuid)"
            onChange={(event) => setDraft({ entityType: 'event', id: event.target.value })}
            style={inputStyle}
          />
        );
      }
      case 'file':
      case 'image':
        return (
          <div className="od-stack" style={{ '--od-gap': '6px' } as React.CSSProperties}>
            {fileValueOf(draft) ? (
              <AssetView value={draft} kind={kind} />
            ) : (
              <p className="unit" style={{ margin: 0 }}>{t('event.fileRequired')}</p>
            )}
            <div className="od-row" style={{ '--od-gap': '6px' } as React.CSSProperties}>
              <input
                ref={fileInput}
                type="file"
                accept={kind === 'image' ? 'image/*' : undefined}
                style={{ display: 'none' }}
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => fileInput.current?.click()}
                disabled={saving || uploading}
              >
                {fileValueOf(draft) ? t('event.replaceFile') : t('event.chooseFile')}
              </button>
              {uploading ? <span className="unit">{t('event.uploading')}</span> : null}
            </div>
            {uploadError ? (
              <p className="field-error" role="alert" style={{ margin: 0, padding: 0 }}>
                {t('event.uploadFailed', { message: uploadError })}
              </p>
            ) : null}
          </div>
        );
      case 'long_text':
      case 'markdown':
        return (
          <textarea
            value={textValue}
            onChange={(event) => setDraft(event.target.value)}
            style={{ ...inputStyle, minHeight: 72 }}
          />
        );
      default:
        return <input type="text" value={textValue} onChange={(event) => setDraft(event.target.value)} style={inputStyle} />;
    }
  }
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 34,
  background: 'var(--color-paper)',
  border: '1px solid var(--color-rule)',
  borderRadius: 'var(--radius-input)',
  padding: '6px 10px',
  color: 'var(--color-ink)',
  fontSize: 'var(--text-sm)',
};
