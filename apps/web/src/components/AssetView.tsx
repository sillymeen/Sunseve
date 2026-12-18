// Read-only renderer for file/image field values. Bytes are fetched with the
// access token in a header and shown through an object URL, so the token never
// appears in the DOM or in image URLs.
import { useEffect, useState } from 'react';
import { fetchAssetBlob } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { BaseKind, FileValue, JsonValue } from '../lib/types';
import { Icon } from './ui';

export function fileValueOf(value: JsonValue): FileValue | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { assetId, name, mediaType, size } = value as Record<string, JsonValue>;
  if (typeof assetId !== 'string' || typeof name !== 'string' || typeof mediaType !== 'string' || typeof size !== 'number') return null;
  return { assetId, name, mediaType, size };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssetView({ value, kind }: { value: JsonValue; kind: BaseKind }) {
  const { t } = useI18n();
  const asset = fileValueOf(value);
  const assetId = asset?.assetId ?? null;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    let objectUrl: string | null = null;
    const controller = new AbortController();
    setUrl(null);
    setFailed(false);
    fetchAssetBlob(assetId, controller.signal)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [assetId]);

  if (!asset) return <span className="missing-val">{t('event.noValue')}</span>;

  const isImage = kind === 'image' || asset.mediaType.startsWith('image/');

  return (
    <div className="asset-view">
      {isImage ? (
        <div className="asset-preview">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" title={asset.name}>
              <img className="asset-thumb" src={url} alt={asset.name} />
            </a>
          ) : failed ? (
            <span className="missing-val">{t('event.previewFailed')}</span>
          ) : (
            <span className="unit">{t('common.loading')}</span>
          )}
        </div>
      ) : null}
      <div className="inline-person">
        <Icon name="file" />
        <span className="val od-truncate">{asset.name}</span>
        <span className="unit">{formatBytes(asset.size)}</span>
        {url ? (
          <a className="btn btn-ghost btn-sm" href={url} download={asset.name}>
            {t('event.download')}
          </a>
        ) : failed ? (
          <span className="unit">{t('event.previewFailed')}</span>
        ) : null}
      </div>
    </div>
  );
}
