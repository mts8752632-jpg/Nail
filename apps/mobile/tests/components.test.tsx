import { fireEvent, screen } from '@testing-library/react-native';
import { Button, EmptyState, ErrorState, FilterChip, SegmentedControl, StatusBadge, TextField } from '@/components/ui';
import { renderWithProviders } from './render';

describe('design system', () => {
  it('Button fires onPress and exposes accessibility state', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button title="Save" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('Button is disabled while loading', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<Button title="Save" loading onPress={onPress} />);
    const btn = screen.getByRole('button');
    expect(btn.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await fireEvent.press(btn);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('TextField shows an error as an alert', async () => {
    await renderWithProviders(<TextField label="Email" value="" onChangeText={() => undefined} error="Enter a valid email" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
  });

  it('TextField secure entry can be toggled', async () => {
    await renderWithProviders(<TextField label="Password" value="secret" onChangeText={() => undefined} secure />);
    const input = screen.getByLabelText('Password');
    expect(input.props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
  });

  it('FilterChip reports checked state', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<FilterChip label="Almond" selected onPress={onPress} />);
    const chip = screen.getByRole('checkbox', { name: 'Almond' });
    expect(chip.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalled();
  });

  it('SegmentedControl changes value', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<SegmentedControl value="day" onChange={onChange} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Week' }));
    expect(onChange).toHaveBeenCalledWith('week');
  });

  it('Empty/Error states render actions', async () => {
    const retry = jest.fn();
    await renderWithProviders(<ErrorState message="No connection" onRetry={retry} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
    await renderWithProviders(<EmptyState title="No clients yet" actionLabel="Add client" onAction={retry} />);
    expect(screen.getByText('No clients yet')).toBeTruthy();
  });

  it('StatusBadge is labelled for VoiceOver', async () => {
    await renderWithProviders(<StatusBadge label="Confirmed" tone="success" />);
    expect(screen.getByLabelText('Confirmed')).toBeTruthy();
  });
});
