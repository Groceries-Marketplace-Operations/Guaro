import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { authApi } from '../api';
import { useLang, useT } from '../i18n';
import type { Lang } from '../i18n';
import ThemeSelector from '../components/ui/ThemeSelector';
import TequilaScene from '../components/login/TequilaScene';
import { loginCopy } from '../components/login/login-copy';
import '../components/login/tequila-login.css';

type DevAccount = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  sectionName: string | null;
  permissions: string[];
};

const LOCAL_SUPER_ADMIN_EMAIL = 'local.superadmin@guaro.local';
const localLoginEnabled = import.meta.env.DEV;

const GoogleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
  </svg>
);

export default function Login() {
  const { account, loading, login } = useAuth();
  const nav = useNavigate();
  const t = useT();
  const { lang, setLang } = useLang();
  const copy = loginCopy[lang];
  const [devEmail, setDevEmail] = useState('');
  const [devAccounts, setDevAccounts] = useState<DevAccount[]>([]);
  const [devAccountsLoading, setDevAccountsLoading] = useState(localLoginEnabled);
  const [devError, setDevError] = useState<'users' | 'login' | ''>('');
  const [devLoading, setDevLoading] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [motionOverride, setMotionOverride] = useState<boolean | null>(null);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const motionPaused = (motionOverride ?? reducedMotion) || !pageVisible;

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => { setReducedMotion(media.matches); setMotionOverride(null); };
    const syncVisibility = () => setPageVisible(!document.hidden);
    const resetGoogle = () => setGooglePending(false);
    media.addEventListener('change', syncMotion);
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pageshow', resetGoogle);
    return () => {
      media.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pageshow', resetGoogle);
    };
  }, []);

  useEffect(() => {
    if (!loading && account) nav('/', { replace: true });
  }, [account, loading, nav]);

  useEffect(() => {
    if (!localLoginEnabled) return;
    authApi.devAccounts()
      .then(response => {
        const accounts = response.data as DevAccount[];
        setDevAccounts(accounts);
        const remembered = localStorage.getItem('dev-login-email');
        const preferred = accounts.find(item => item.email === LOCAL_SUPER_ADMIN_EMAIL)
          ?? accounts.find(item => item.email === remembered)
          ?? accounts.find(item => item.email === 'eduardolarazarrabal@didi-labs.com')
          ?? accounts[0];
        setDevEmail(preferred?.email ?? '');
      })
      .catch(() => setDevError('users'))
      .finally(() => setDevAccountsLoading(false));
  }, []);

  const googleLogin = () => {
    setGooglePending(true);
    window.location.href = `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/auth/google`;
  };

  const localLogin = async () => {
    if (devLoading || devAccountsLoading || !devEmail.trim()) return;
    setDevLoading(true);
    setDevError('');
    try {
      const tokenResponse = await authApi.devLogin(devEmail.trim());
      const token = tokenResponse.data.access_token as string;
      localStorage.setItem('dev-login-email', devEmail.trim());
      localStorage.setItem('token', token);
      const accountResponse = await authApi.me();
      login(accountResponse.data.token ?? token, accountResponse.data);
      nav('/', { replace: true });
    } catch {
      localStorage.removeItem('token');
      setDevError('login');
    } finally {
      setDevLoading(false);
    }
  };

  const selectedDevAccount = devAccounts.find(item => item.email === devEmail);
  const groupedDevAccounts = devAccounts.reduce<Record<string, DevAccount[]>>((groups, item) => {
    const key = item.roles.join(' + ') || 'sin rol';
    (groups[key] ??= []).push(item);
    return groups;
  }, {});

  return (
    <main className="tq-login" data-motion={motionPaused ? 'paused' : 'playing'}>
      <div className="tq-login__hero">
        <TequilaScene paused={motionPaused} />
        <button type="button" className="tq-login__motion" onClick={() => setMotionOverride(!motionPaused)} aria-pressed={!motionPaused} aria-label={motionPaused ? copy.play : copy.pause} title={motionPaused ? copy.play : copy.pause}>
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            {motionPaused ? <path d="m7 4 9 6-9 6V4Z" /> : <path d="M6 4h3v12H6z M12 4h3v12h-3z" />}
          </svg>
        </button>
      </div>

      <section className="tq-login__panel" aria-labelledby="tq-login-title">
        <div className="tq-login__preferences">
          <label className="tq-login__language">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="10" cy="10" r="7" /><ellipse cx="10" cy="10" rx="3" ry="7" /><path d="M3 10h14" /></svg>
            <span className="sr-only">{copy.language}</span>
            <select value={lang} onChange={event => setLang(event.target.value as Lang)} aria-label={copy.language}>
              <option value="en">English</option><option value="es">Español</option><option value="zh-CN">简体中文</option>
            </select>
          </label>
          <ThemeSelector compact />
        </div>

        <div className="tq-login__form">
          <h1 className="sr-only" id="tq-login-title">{t('pages.login.continueWithGoogle')}</h1>

          <button type="button" className="tq-login__google" onClick={googleLogin} disabled={googlePending || devLoading} aria-busy={googlePending}>
            <span className="tq-login__google-icon"><GoogleIcon /></span>
            <span aria-live="polite">{googlePending ? copy.connecting : t('pages.login.continueWithGoogle')}</span>
            <svg className={googlePending ? 'tq-login__spinner' : 'tq-login__arrow'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              {googlePending ? <path d="M20 12a8 8 0 1 1-8-8" /> : <path d="M4 12h16 m-6-6 6 6-6 6" />}
            </svg>
          </button>

          <p className="tq-login__access-note">{copy.access}</p>

          {localLoginEnabled && (
            <details className="tq-login__local-access">
              <summary>{copy.localAccess}<span aria-hidden="true">+</span></summary>
              <form onSubmit={event => { event.preventDefault(); void localLogin(); }} aria-busy={devLoading}>
                <label htmlFor="dev-account">{copy.localUser}</label>
                <select id="dev-account" value={devEmail} onChange={event => setDevEmail(event.target.value)} disabled={devAccountsLoading || devLoading || googlePending}>
                  {devAccountsLoading && <option value="">{copy.loadingUsers}</option>}
                  {!devAccountsLoading && devAccounts.length === 0 && <option value="">{copy.noUsers}</option>}
                  {Object.entries(groupedDevAccounts).map(([role, accounts]) => (
                    <optgroup key={role} label={role}>{accounts.map(item => <option key={item.id} value={item.email}>{item.name} — {item.email}</option>)}</optgroup>
                  ))}
                </select>
                {selectedDevAccount && <p className="tq-login__local-role"><strong>{selectedDevAccount.roles.join(' + ')}</strong>{' · '}{selectedDevAccount.permissions.length} {copy.permissions}{selectedDevAccount.sectionName && <>{' · '}{selectedDevAccount.sectionName}</>}</p>}
                <button type="submit" className="tq-login__local-submit" disabled={devLoading || devAccountsLoading || googlePending || !devEmail.trim()}>{devLoading ? copy.signingIn : copy.localSubmit}</button>
                {devError && <p className="tq-login__error" role="alert">{devError === 'users' ? copy.userError : copy.loginError}</p>}
              </form>
            </details>
          )}
        </div>
      </section>
    </main>
  );
}
