import { addMonths, localDateKey, startOfMonth, zonedToUtc } from '@nailflow/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Card, EmptyState, ErrorState, IconButton, LoadingState, Screen, SectionHeader, StatCard, Text } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useIncome } from '../api';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

type Tx = { type: 'income' | 'refund'; amount_minor: number; tip_minor: number | null; payment_method: string | null };

/** Net income of a period: refunds are subtracted; tips are reported separately. */
export function summarizeIncome(rows: Tx[]) {
  const byMethod: Record<string, number> = {};
  let net = 0; let tips = 0; let visits = 0;
  for (const r of rows) {
    const sign = r.type === 'refund' ? -1 : 1;
    const amount = sign * Number(r.amount_minor);
    net += amount;
    if (r.type === 'income') { visits += 1; tips += Number(r.tip_minor ?? 0); }
    const k = r.payment_method ?? 'other';
    byMethod[k] = (byMethod[k] ?? 0) + amount;
  }
  return { net, tips, visits, byMethod };
}

/** Finance (spec §9, stage 2 part): income of the month, recorded by completing visits. */
export function FinanceScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const [month, setMonth] = useState(() => startOfMonth(localDateKey(new Date(), m.timezone)));
  const fromIso = zonedToUtc(month, '00:00', m.timezone).toISOString();
  const toIso = zonedToUtc(addMonths(month, 1), '00:00', m.timezone).toISOString();
  const prevFrom = zonedToUtc(addMonths(month, -1), '00:00', m.timezone).toISOString();
  const q = useIncome(m.business_id, fromIso, toIso);
  const prev = useIncome(m.business_id, prevFrom, fromIso);
  const sum = summarizeIncome((q.data ?? []) as Tx[]);
  const prevSum = summarizeIncome((prev.data ?? []) as Tx[]);
  const monthTitle = f.day(month, { month: 'long', year: 'numeric' });

  const days = new Map<string, NonNullable<typeof q.data>>();
  for (const r of q.data ?? []) { const k = localDateKey(r.occurred_at, m.timezone); days.set(k, [...(days.get(k) ?? []), r]); }

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void prev.refetch(); }}>
      <Text variant="largeTitle" accessibilityRole="header">{t('finance.title')}</Text>
      <View style={styles.monthRow}>
        <IconButton icon="chevron-back" label={t('calendar.prevMonth')} onPress={() => setMonth(addMonths(month, -1))} />
        <Text variant="title3" style={styles.monthTitle}>{monthTitle}</Text>
        <IconButton icon="chevron-forward" label={t('calendar.nextMonth')} onPress={() => setMonth(addMonths(month, 1))} />
      </View>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : (
        <>
          <View style={styles.stats}>
            <View style={styles.flex}>
              <StatCard label={t('finance.income')} value={f.money(sum.net)} current={sum.net} previous={prev.data ? prevSum.net : undefined} comparisonLabel={t('finance.vsPrevMonth')} />
            </View>
            <View style={styles.flex}><StatCard label={t('finance.tips')} value={f.money(sum.tips)} /></View>
          </View>
          <View style={styles.stats}>
            <View style={styles.flex}><StatCard label={t('finance.paidVisits')} value={String(sum.visits)} /></View>
            <View style={styles.flex}><StatCard label={t('finance.avgCheck')} value={sum.visits ? f.money(Math.round(sum.net / sum.visits)) : '—'} /></View>
          </View>
          {Object.keys(sum.byMethod).length ? (
            <Card>
              {Object.entries(sum.byMethod).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <View key={k} style={styles.line}>
                  <Text variant="body" style={styles.flex}>{t(`payment.${k}`)}</Text>
                  <Text variant="bodyStrong">{f.money(v)}</Text>
                </View>
              ))}
            </Card>
          ) : null}
          <SectionHeader title={t('finance.operations')} />
          {days.size === 0 ? <EmptyState icon="wallet-outline" title={t('finance.emptyTitle')} body={t('finance.emptyBody')} /> : [...days.entries()].map(([day, rows]) => (
            <View key={day} style={styles.group}>
              <Text variant="subhead" tone="secondary">{f.day(day)}</Text>
              <Card padded={false}>
                {rows.map((r) => {
                  const c = r.clients as { first_name: string; last_name: string | null } | null;
                  const name = c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : r.description ?? t('finance.income');
                  const refund = r.type === 'refund';
                  return (
                    <Pressable key={r.id} style={styles.tx} disabled={!r.appointment_id} accessibilityRole={r.appointment_id ? 'button' : undefined}
                      onPress={() => r.appointment_id && router.push({ pathname: '/(master)/appointment/[id]', params: { id: r.appointment_id } })}>
                      <View style={styles.flex}>
                        <Text variant="body">{name}</Text>
                        <Text variant="footnote" tone="secondary">
                          {[f.time(r.occurred_at), r.payment_method ? t(`payment.${r.payment_method}`) : null, r.tip_minor ? `${t('finance.tip')} ${f.money(Number(r.tip_minor))}` : null].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Text variant="bodyStrong" tone={refund ? 'danger' : 'success'}>{`${refund ? '−' : '+'}${f.money(Number(r.amount_minor))}`}</Text>
                    </Pressable>
                  );
                })}
              </Card>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: 'row', alignItems: 'center' },
  monthTitle: { flex: 1, textAlign: 'center', textTransform: 'capitalize' },
  stats: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  line: { flexDirection: 'row', paddingVertical: 6 },
  group: { gap: 6 },
  tx: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
});
