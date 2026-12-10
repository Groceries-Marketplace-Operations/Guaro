import { useState } from 'react';
import { applicationsApi } from '../../api';
import { useT } from '../../i18n';
import type { ApplicationOrderWebhook } from '../../types';
import './order-webhook-forwarding.css';

interface Props {
  applicationId: string;
  autoAccept: boolean;
  onSaved: (webhook: ApplicationOrderWebhook) => void;
}

export default function OrderWebhookAcceptanceForm({ applicationId, autoAccept, onSaved }: Props) {
  const t = useT();
  const [draft, setDraft] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const enabled = draft ?? autoAccept;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(false);
    setSaved(false);
    try {
      const response = await applicationsApi.updateOrderWebhookSettings(applicationId, { autoAccept: enabled });
      onSaved(response.data);
      setDraft(null);
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="order-webhook-forwarding" aria-labelledby="order-webhook-acceptance-title">
      <form onSubmit={save}>
        <div className="order-webhook-forwarding-heading">
          <div>
            <h3 id="order-webhook-acceptance-title">{t('pages.applications.orderWebhookAcceptanceTitle')}</h3>
            <p id="order-webhook-acceptance-hint">{t('pages.applications.orderWebhookAcceptanceHint')}</p>
          </div>
          <label className="order-webhook-forwarding-toggle">
            <input
              type="checkbox"
              aria-label={t('pages.applications.orderWebhookAcceptanceTitle')}
              aria-describedby="order-webhook-acceptance-hint"
              checked={enabled}
              disabled={saving}
              onChange={event => {
                setDraft(event.target.checked);
                setSaved(false);
                setError(false);
              }}
            />
            <span aria-hidden="true" />
            <strong>{t(enabled
              ? 'pages.applications.orderWebhookAcceptanceAutomatic'
              : 'pages.applications.orderWebhookAcceptanceExternal')}</strong>
          </label>
        </div>
        <div className="order-webhook-forwarding-notice" role="note">
          <span>{t('pages.applications.orderWebhookAcceptanceScope')}</span>
        </div>
        {error && <div className="error-banner" role="alert">{t('pages.applications.orderWebhookActionError')}</div>}
        {saved && <div className="order-webhook-forwarding-success" role="status">{t('pages.applications.orderWebhookAcceptanceSaved')}</div>}
        <div className="order-webhook-forwarding-actions">
          <button className="btn btn-primary" type="submit" disabled={saving || enabled === autoAccept}>
            {t(saving ? 'common.saving' : 'common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
