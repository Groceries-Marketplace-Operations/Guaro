import { useState } from 'react';
import { applicationsApi } from '../../api';
import { useT } from '../../i18n';
import type { ApplicationOrderWebhook } from '../../types';
import './order-webhook-forwarding.css';

interface Props {
  applicationId: string;
  autoAccept: boolean;
  secondConfirmation: boolean;
  secondDelaySeconds: number;
  onSaved: (webhook: ApplicationOrderWebhook) => void;
}

export default function OrderWebhookAcceptanceForm({
  applicationId, autoAccept, secondConfirmation, secondDelaySeconds, onSaved,
}: Props) {
  const t = useT();
  const [draft, setDraft] = useState<boolean | null>(null);
  const [secondDraft, setSecondDraft] = useState<boolean | null>(null);
  const [delayDraft, setDelayDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const enabled = draft ?? autoAccept;
  const secondEnabled = secondDraft ?? secondConfirmation;
  const delay = delayDraft ?? String(secondDelaySeconds);
  const seconds = Number(delay);
  const validDelay = Number.isInteger(seconds) && seconds >= 1 && seconds <= 120;
  const dirty = enabled !== autoAccept || secondEnabled !== secondConfirmation
    || (secondEnabled && seconds !== secondDelaySeconds);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!dirty || saving || (secondEnabled && !validDelay)) return;
    setSaving(true);
    setError(false);
    setSaved(false);
    try {
      const response = await applicationsApi.updateOrderWebhookSettings(applicationId, {
        autoAccept: enabled,
        secondConfirmation: secondEnabled,
        ...(secondEnabled ? { secondDelaySeconds: seconds } : {}),
      });
      onSaved(response.data);
      setDraft(null);
      setSecondDraft(null);
      setDelayDraft(null);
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
        <div className="order-second-confirmation">
          <div className="order-second-confirmation-controls">
            <label className="order-webhook-forwarding-toggle">
              <input
                type="checkbox"
                checked={secondEnabled}
                disabled={saving}
                aria-describedby="order-second-hint"
                onChange={event => {
                  setSecondDraft(event.target.checked);
                  setSaved(false);
                  setError(false);
                }}
              />
              <span aria-hidden="true" />
              <strong>{t('pages.applications.orderWebhookSecondTitle')}</strong>
            </label>
            {secondEnabled && (
              <label className="order-second-delay">
                {t('pages.applications.orderWebhookSecondDelay')}
                <input
                  type="number" className="form-input" min="1" max="120" step="1" required
                  value={delay} disabled={saving} aria-invalid={!validDelay}
                  onChange={event => {
                    setDelayDraft(event.target.value);
                    setSaved(false);
                    setError(false);
                  }}
                />
              </label>
            )}
          </div>
          <p id="order-second-hint">{t(!enabled ? 'pages.applications.orderWebhookSecondPaused'
            : secondEnabled ? 'pages.applications.orderWebhookSecondHint' : 'pages.applications.orderWebhookSecondOff')}</p>
          {secondEnabled && !validDelay && <p className="error-banner" role="alert">{t('pages.applications.orderWebhookSecondRange')}</p>}
        </div>
        <div className="order-webhook-forwarding-notice" role="note">
          <span>{t('pages.applications.orderWebhookAcceptanceScope')}</span>
        </div>
        {error && <div className="error-banner" role="alert">{t('pages.applications.orderWebhookActionError')}</div>}
        {saved && <div className="order-webhook-forwarding-success" role="status">{t('pages.applications.orderWebhookAcceptanceSaved')}</div>}
        <div className="order-webhook-forwarding-actions">
          <button className="btn btn-primary" type="submit" disabled={saving || !dirty || (secondEnabled && !validDelay)}>
            {t(saving ? 'common.saving' : 'common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
