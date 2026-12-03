import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import type { SupplierRole } from './types';

export function useSupplierId() {
  return useLocalSearchParams<{ supplierId: string }>().supplierId ?? '';
}

/** Mirrors app.shop_can() for UI decisions; the server enforces the same rules. */
export function canDo(role: SupplierRole | undefined, perm: 'catalog' | 'settings' | 'members' | 'orders' | 'finance') {
  if (!role) return false;
  if (role === 'owner') return true;
  if (role === 'manager') return perm !== 'members';
  return role === perm;
}

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const handle = setTimeout(() => setV(value), ms);
    return () => clearTimeout(handle);
  }, [value, ms]);
  return v;
}
