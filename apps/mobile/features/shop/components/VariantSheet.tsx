import { minorDigits, parseMoneyInput } from '@nailflow/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Button, Text, TextField } from '@/components/ui';
import type { Tables, TablesInsert } from '@/types/database';

type Values = Omit<TablesInsert<'shop_product_variants'>, 'supplier_id'>;
const toInput = (minor: number | null | undefined, cur: string) => (minor == null ? '' : (Number(minor) / 10 ** minorDigits(cur)).toFixed(minorDigits(cur)).replace('.', ','));
const HEX = /^#[0-9a-fA-F]{6}$/;

/** SKU, name, price, compare-at price, stock, low-stock threshold and optional colour of a variant. */
export function VariantSheet({ productId, variant, visible, onClose, onSave, saving, currency }: {
  productId: string; variant: Tables<'shop_product_variants'> | null; visible: boolean; onClose: () => void;
  onSave: (v: Values) => void; saving: boolean; currency: string;
}) {
  const { t } = useTranslation();
  const [f, setF] = useState({ sku: '', name: '', price: '', compare: '', stock: '0', low: '3', color: '' });
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!visible) return;
    const opts = (variant?.options ?? {}) as Record<string, string>;
    setF({ sku: variant?.sku ?? '', name: variant?.name ?? '', price: toInput(variant?.price_minor, currency), compare: toInput(variant?.compare_at_price_minor, currency),
      stock: String(variant?.stock ?? 0), low: String(variant?.low_stock_threshold ?? 3), color: opts.color_hex ?? '' });
    setActive(variant?.is_active ?? true); setErrors({});
  }, [visible, variant, currency]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = () => {
    const e: Record<string, string> = {};
    const price = parseMoneyInput(f.price, currency);
    const compare = f.compare.trim() ? parseMoneyInput(f.compare, currency) : null;
    const stock = Number(f.stock); const low = Number(f.low);
    if (!f.sku.trim()) e.sku = t('validation.required');
    if (price === null || price <= 0) e.price = t('validation.amount');
    if (f.compare.trim() && (compare === null || (price !== null && compare <= price))) e.compare = t('supplier.compareAtHint');
    if (!Number.isInteger(stock) || stock < 0) e.stock = t('validation.amount');
    if (!Number.isInteger(low) || low < 0) e.low = t('validation.amount');
    if (f.color.trim() && !HEX.test(f.color.trim())) e.color = t('supplier.colorHexHint');
    setErrors(e);
    if (Object.keys(e).length || price === null) return;
    const options = { ...((variant?.options ?? {}) as Record<string, string>) };
    if (f.color.trim()) options.color_hex = f.color.trim().toUpperCase(); else delete options.color_hex;
    onSave({ product_id: productId, sku: f.sku.trim(), name: f.name.trim() || null, price_minor: price, compare_at_price_minor: compare,
      currency, stock, low_stock_threshold: low, options, is_active: active });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={variant ? t('supplier.editVariant') : t('supplier.addVariant')}>
      <View style={styles.body}>
        <View style={styles.row}>
          <TextField label="SKU" value={f.sku} onChangeText={set('sku')} maxLength={64} autoCapitalize="characters" error={errors.sku} style={styles.flex} />
          <TextField label={`${t('supplier.variantName')} (${t('common.optional')})`} value={f.name} onChangeText={set('name')} maxLength={120} placeholder="15 ml · #23" style={styles.flex} />
        </View>
        <View style={styles.row}>
          <TextField label={`${t('shop.price')}, ${currency}`} value={f.price} onChangeText={set('price')} keyboardType="decimal-pad" error={errors.price} style={styles.flex} />
          <TextField label={`${t('supplier.compareAt')} (${t('common.optional')})`} value={f.compare} onChangeText={set('compare')} keyboardType="decimal-pad" error={errors.compare} style={styles.flex} />
        </View>
        <View style={styles.row}>
          <TextField label={t('supplier.stock')} value={f.stock} onChangeText={(v) => set('stock')(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.stock} style={styles.flex} />
          <TextField label={t('supplier.lowStockThreshold')} value={f.low} onChangeText={(v) => set('low')(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.low} style={styles.flex} />
        </View>
        <TextField label={`${t('supplier.colorHex')} (${t('common.optional')})`} value={f.color} onChangeText={set('color')} maxLength={7} autoCapitalize="characters" placeholder="#E3BFAE" error={errors.color} />
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('supplier.active')}</Text>
          <Switch value={active} onValueChange={setActive} accessibilityLabel={t('supplier.active')} />
        </View>
        <Button title={t('common.save')} onPress={submit} loading={saving} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ body: { gap: 12 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, flex: { flex: 1 } });
