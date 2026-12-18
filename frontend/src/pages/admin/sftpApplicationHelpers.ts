import { useEffect, useState } from 'react';
import type { SftpBrand, SftpPurpose } from '../../types';

export const PURPOSES = [
  { value: 'catalog', label: 'Catálogo (normal)' },
  { value: 'promotions', label: 'Promociones' },
] as const;

export function countLabel(n: number, label: string) {
  return `${n.toLocaleString('es-MX')} ${label}${n === 1 ? '' : 's'}`;
}

export function useSftpSearch(initial = '') {
  const [page, setPage] = useState(1);
  const [input, setInput] = useState(initial);
  const [search, setSearch] = useState(initial.trim());
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(input.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [input]);
  function changeInput(value: string) {
    setInput(value);
    setPage(1);
  }
  return { page, setPage, input, changeInput, search, waiting: input.trim() !== search };
}

export function invalidPromoLinks(purpose: SftpPurpose, brands: SftpBrand[]) {
  return purpose === 'promotions' && brands.length > 1 &&
    brands.some(brand => !brand.applicationId || brand.applicationId !== brands[0].applicationId);
}

export function errorMessage(error: unknown, fallback: string) {
  const response = (error as { response?: { status?: number; data?: { message?: string | string[] } } })?.response;
  if (response?.status === 409) return 'La cuenta cambió. Cierra esta ventana y vuelve a abrirla para ver la versión actual.';
  const message = response?.data?.message;
  return Array.isArray(message) ? message.join(', ') : message || fallback;
}
