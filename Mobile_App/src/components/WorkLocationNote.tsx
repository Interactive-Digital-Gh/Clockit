import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { saveWorkLocationNote, type AttendanceRecord } from '../services/attendanceService';
import { COLORS } from '../constants/colors';

export function WorkLocationNote({ record, onSaved }: {
  record: AttendanceRecord;
  onSaved: (note: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const note = record.work_location_note ?? null;
  const required = record.work_location_note_required === true;
  const pending = required && !note;
  const nextNote = draft?.trim() || null;
  const canSave = !saving && nextNote !== note && (!required || !!nextNote);

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await saveWorkLocationNote(record.id, nextNote);
      onSaved(nextNote);
      setDraft(null);
    } catch (err) {
      Alert.alert('Note could not be saved', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.note}>
      {draft === null && !pending ? (
        <>
          {note && <Text style={styles.locationText}>Work location note · {note}</Text>}
          <TouchableOpacity onPress={() => setDraft(note ?? '')} accessibilityRole="button">
            <Text style={styles.noteAction}>{note ? 'Edit work location note' : 'Add a work location note (optional)'}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.label}>Work location note ({required ? 'required' : 'optional'})</Text>
          {pending && <Text style={styles.locationText}>You were scheduled to work at the office. Tell us where you’re working and why.</Text>}
          <TextInput
            style={styles.noteInput}
            value={draft ?? ''}
            onChangeText={setDraft}
            editable={!saving}
            maxLength={500}
            multiline
            accessibilityLabel={required ? 'Work location note, required' : 'Work location note, optional'}
            placeholder={required ? 'Where are you working, and why?' : 'Where are you working today?'}
          />
          <View style={styles.noteActions}>
            <TouchableOpacity onPress={save} accessibilityRole="button" disabled={!canSave}>
              <Text style={[styles.noteAction, !canSave && { color: COLORS.muted }]}>{saving ? 'Saving…' : 'Save note'}</Text>
            </TouchableOpacity>
            {!pending && (
              <TouchableOpacity onPress={() => setDraft(null)} accessibilityRole="button" disabled={saving}>
                <Text style={styles.noteAction}>Cancel</Text>
              </TouchableOpacity>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  locationText: { fontSize: 14, color: COLORS.muted, fontFamily: 'PlusJakartaSans_400Regular' },
  label: { fontSize: 15, fontFamily: 'PlusJakartaSans_700Bold', color: COLORS.dark },
  note: { marginTop: 16, gap: 8 },
  noteInput: {
    minHeight: 84, borderColor: COLORS.border, borderWidth: 1, borderRadius: 12, padding: 12,
    color: COLORS.dark, fontFamily: 'PlusJakartaSans_400Regular', textAlignVertical: 'top',
  },
  noteActions: { flexDirection: 'row', gap: 18 },
  noteAction: { color: COLORS.primary, fontFamily: 'PlusJakartaSans_600SemiBold', paddingVertical: 6 },
});
