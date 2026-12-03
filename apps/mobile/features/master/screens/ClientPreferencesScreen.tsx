import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Button, Card, ChipGroup, ErrorState, IconButton, LoadingState, Screen, SectionHeader, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useClientCard, useSavePreferences } from '../api';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

const SERVICES = ['gel_polish', 'classic_manicure', 'extensions', 'strengthening', 'french', 'design', 'pedicure'] as const;
const SHAPES = ['square', 'soft_square', 'oval', 'almond', 'ballerina', 'stiletto'] as const;
const LENGTHS = ['short', 'medium', 'long'] as const;
const COLORS = ['nude', 'red', 'pink', 'milky', 'black', 'white', 'other'] as const;
const CONVERSATION = ['talkative', 'quiet', 'no_preference'] as const;

/** Client Preferences (spec §8.2): interactive chips + free text. */
export function ClientPreferencesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useBusiness();
  const { t } = useFormat(m.timezone, m.currency);
  const toast = useToast((s) => s.show);
  const q = useClientCard(id);
  const save = useSavePreferences();
  const [services, setServices] = useState<string[]>([]);
  const [shapes, setShapes] = useState<string[]>([]);
  const [length, setLength] = useState<string[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [conversation, setConversation] = useState<string[]>([]);
  const [text, setText] = useState({ favorite_polishes: '', favorite_designs: '', drink: '', drink_preparation: '', movie_preference: '', extra: '' });
  const [noMovies, setNoMovies] = useState(false);

  useEffect(() => {
    const p = q.data?.preferences;
    if (!p) return;
    setServices(p.services); setShapes(p.nail_shapes); setColors(p.colors);
    setLength(p.nail_length ? [p.nail_length] : []); setConversation(p.conversation ? [p.conversation] : []);
    setNoMovies(p.no_movies);
    setText({
      favorite_polishes: p.favorite_polishes ?? '', favorite_designs: p.favorite_designs ?? '', drink: p.drink ?? '',
      drink_preparation: p.drink_preparation ?? '', movie_preference: p.movie_preference ?? '', extra: p.extra ?? '',
    });
  }, [q.data]);

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;

  const field = (k: keyof typeof text, label: string, max: number) => (
    <TextField label={label} value={text[k]} maxLength={max} onChangeText={(v) => setText((s) => ({ ...s, [k]: v }))} />
  );
  const opts = <T extends string>(list: readonly T[], prefix: string) => list.map((v) => ({ value: v, label: t(`${prefix}.${v as string}` as string) }));
  const clean = (v: string) => v.trim() || null;

  const submit = () => save.mutate({
    client_id: id, business_id: m.business_id, services, nail_shapes: shapes, colors,
    nail_length: (length[0] ?? null) as 'short' | 'medium' | 'long' | null,
    conversation: (conversation[0] ?? null) as 'talkative' | 'quiet' | 'no_preference' | null,
    no_movies: noMovies, favorite_polishes: clean(text.favorite_polishes), favorite_designs: clean(text.favorite_designs),
    drink: clean(text.drink), drink_preparation: clean(text.drink_preparation),
    movie_preference: noMovies ? null : clean(text.movie_preference), extra: clean(text.extra),
  }, { onSuccess: () => { toast(t('common.saved')); router.back(); }, onError: (e) => toast(errorMessage(e, t), 'error') });

  return (
    <Screen footer={<Button title={t('common.save')} onPress={submit} loading={save.isPending} disabled={!m.has_access} />}>
      <View style={styles.header}>
        <IconButton icon="close" label={t('common.close')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header">{t('prefs.title')}</Text>
      </View>
      <SectionHeader title={t('prefs.services')} />
      <ChipGroup options={opts(SERVICES, 'prefs.service')} value={services} onChange={setServices} />
      <SectionHeader title={t('prefs.shapes')} />
      <ChipGroup options={opts(SHAPES, 'prefs.shape')} value={shapes} onChange={setShapes} />
      <SectionHeader title={t('prefs.length')} />
      <ChipGroup options={opts(LENGTHS, 'prefs.len')} value={length} onChange={setLength} multiple={false} />
      <SectionHeader title={t('prefs.colors')} />
      <ChipGroup options={opts(COLORS, 'prefs.color')} value={colors} onChange={setColors} />
      {field('favorite_polishes', t('prefs.polishes'), 500)}
      {field('favorite_designs', t('prefs.designs'), 500)}
      <SectionHeader title={t('prefs.comfort')} />
      {field('drink', t('prefs.drink'), 120)}
      {field('drink_preparation', t('prefs.drinkPreparation'), 200)}
      <Card>
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('prefs.noMovies')}</Text>
          <Switch value={noMovies} onValueChange={setNoMovies} accessibilityLabel={t('prefs.noMovies')} />
        </View>
      </Card>
      {!noMovies ? field('movie_preference', t('prefs.movie'), 200) : null}
      <SectionHeader title={t('prefs.conversationTitle')} />
      <ChipGroup options={opts(CONVERSATION, 'prefs.conversation')} value={conversation} onChange={setConversation} multiple={false} />
      <TextField label={t('prefs.extra')} value={text.extra} maxLength={1000} multiline onChangeText={(v) => setText((s) => ({ ...s, extra: v }))} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
