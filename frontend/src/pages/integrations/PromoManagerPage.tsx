import Topbar from '../../components/layout/Topbar';
import PromoManagerPanel from './PromoManagerPanel';
import { useT } from '../../i18n';

export default function PromoManagerPage() {
  const t = useT();
  return <>
    <Topbar breadcrumb={[{ label: t('nav.integrations') }, { label: t('nav.promoManager') }]} />
    <main className="main-content"><PromoManagerPanel /></main>
  </>;
}
