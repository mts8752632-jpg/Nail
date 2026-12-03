import { minorDigits, parseMoneyInput } from '@nailflow/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Button, ChipGroup, Text, TextField } from '@/components/ui';
import type { SearchFilters, SearchPage } from '../types';

type Draft = Pick<SearchFilters, 'brands' | 'priceMin' | 'priceMax' | 'minRating' | 'inStock' | 'maxDays'>;

const toInput = (minor: number | null | undefined, currency: string) => {
  if (minor == null) return '';
  const d = minorDigits(currency);
  return (minor / 10 ** d).toFixed(d).replace('.', ',');
};

/** Server-side filters (brand facets come from the current result set). */
export function FilterSheet({ visible, onClose, value, onApply, facets, currency }: {
  visible: boolean; onClose: () => void; value: Draft; onApply: (v: Draft) => void; facets: SearchPage['facets'] | undefined; currency: string;
}) {
  const { t } = useTranslation();
  const [brands, setBrands] = useState<string[]>([]);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [rating, setRating] = useState<string[]>([]);
  const [days, setDays] = useState<string[]>([]);
  const [inStock, setInStock] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!visible) return;
    setBrands(value.brands ?? []); setMin(toInput(value.priceMin, currency)); setMax(toInput(value.priceMax, currency));
    setRating(value.minRating ? [String(value.minRating)] : []); setDays(value.maxDays ? [String(value.maxDays)] : []); setInStock(!!value.inStock);
    setError(undefined);
  }, [visible, value, currency]);

  const apply = () => {
    const pMin = min.trim() ? parseMoneyInput(min, currency) : null;
    const pMax = max.trim() ? parseMoneyInput(max, currency) : null;
    if ((min.trim() && pMin === null) || (max.trim() && pMax === null) || (pMin != null && pMax != null && pMin > pMax)) {
      setError(t('validation.amount'));
      return;
    }
    onApply({ brands, priceMin: pMin, priceMax: pMax, minRating: rating[0] ? Number(rating[0]) : null, maxDays: days[0] ? Number(days[0]) : null, inStock });
    onClose();
  };

  const brandOptions = [...new Set([...(facets?.brands.map((b) => b.brand) ?? []), ...brands])].map((b) => {
    const n = facets?.brands.find((x) => x.brand === b)?.count;
    return { value: b, label: n ? `${b} · ${n}` : b };
  });

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('shop.filters')}>
      <View style={styles.body}>
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('shop.inStockOnly')}</Text>
          <Switch value={inStock} onValueChange={setInStock} accessibilityLabel={t('shop.inStockOnly')} />
        </View>
        <Text variant="subhead" tone="secondary">{`${t('shop.price')}, ${currency}`}</Text>
        <View style={styles.row}>
          <TextField label={t('shop.priceFrom')} value={min} onChangeText={setMin} keyboardType="decimal-pad" style={styles.flex} error={error} />
          <TextField label={t('shop.priceTo')} value={max} onChangeText={setMax} keyboardType="decimal-pad" style={styles.flex} />
        </View>
        {brandOptions.length > 0 ? (
          <>
            <Text variant="subhead" tone="secondary">{t('shop.brand')}</Text>
            <ChipGroup options={brandOptions} value={brands} onChange={setBrands} />
          </>
        ) : null}
        <Text variant="subhead" tone="secondary">{t('shop.rating')}</Text>
        <ChipGroup multiple={false} options={[{ value: '4', label: '★ 4+' }, { value: '4.5', label: '★ 4.5+' }]} value={rating} onChange={setRating} />
        <Text variant="subhead" tone="secondary">{t('shop.deliveryTime')}</Text>
        <ChipGroup multiple={false} options={[2, 3, 5].map((d) => ({ value: String(d), label: t('shop.upToDays', { count: d }) }))} value={days} onChange={setDays} />
        <View style={styles.row}>
          <Button title={t('shop.resetFilters')} variant="secondary" style={styles.flex}
            onPress={() => { onApply({ brands: [], priceMin: null, priceMax: null, minRating: null, maxDays: null, inStock: false }); onClose(); }} />
          <Button title={t('shop.applyFilters')} style={styles.flex} onPress={apply} />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
