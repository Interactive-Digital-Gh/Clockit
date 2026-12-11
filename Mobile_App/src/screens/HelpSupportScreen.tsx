import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, View, Text, TextInput, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { ArrowLeft01Icon, ArrowUp01Icon, ArrowDown01Icon, Mail01Icon } from '@hugeicons/core-free-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { COLORS } from '../constants/colors';
import { api, type IssueCategory } from '../lib/api';

const APP_VERSION = '1.0.0';
const ISSUE_OPTIONS: { category: IssueCategory; label: string }[] = [
  { category: 'general', label: 'App issue or feedback' },
  { category: 'missed_scan', label: 'Missed scan' },
  { category: 'late_arrival', label: 'Late arrival' },
  { category: 'time_correction', label: 'Time correction' },
  { category: 'technical', label: 'Technical / app issue' },
];

const FAQ = [
  {
    q: 'How do I clock in?',
    a: 'Scan the entrance code at the office, or tap Clock in on the home screen when working elsewhere. If you’re scheduled at the office and clock in away from it, add a work location note before clocking out.',
  },
  {
    q: 'What if I forget to clock out?',
    a: 'Open Report an issue and choose Time correction to send a request to Marion, Grace-Maud and Tools.',
  },
  {
    q: 'My clock-in failed. What should I do?',
    a: 'Check your internet connection and try again from the home screen.',
  },
  {
    q: 'How are my total hours calculated?',
    a: 'Total hours are the difference between your clock-in and clock-out time. The system calculates this automatically when you clock out.',
  },
  {
    q: 'Why does the app need camera access?',
    a: 'The camera is only used to scan the QR code at your workplace entrance when you clock in. It is never used for any other purpose.',
  },
  {
    q: 'Can I use the app on mobile data?',
    a: 'Yes. Clock-in works on any connection — the app just records whether you were on-site or remote.',
  },
];

function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.faqItem}>
      <TouchableOpacity
        style={styles.faqQuestion}
        onPress={() => setOpen(!open)}
        activeOpacity={0.75}
      >
        <Text style={styles.faqQ}>{q}</Text>
        <HugeiconsIcon icon={open ? ArrowUp01Icon : ArrowDown01Icon} size={16} color={COLORS.muted} />
      </TouchableOpacity>
      {open && <Text style={styles.faqA}>{a}</Text>}
    </View>
  );
}

export default function HelpSupportScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [category, setCategory] = useState<IssueCategory>('general');
  const [drafts, setDrafts] = useState({ tech: '', hr: '' });
  const [hrAvailable, setHrAvailable] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [issueError, setIssueError] = useState('');
  const attendance = ['missed_scan', 'late_arrival', 'time_correction'].includes(category);
  const destination = category === 'technical' ? 'tech' : 'hr';
  const details = drafts[destination];
  const canSend = !sending && !!details.trim() && (!attendance || hrAvailable === true);

  useEffect(() => {
    if (!showIssueForm) return;
    let current = true;
    api.issueOptions()
      .then((options) => { if (current) setHrAvailable(options.attendance_available); })
      .catch(() => { if (current) setHrAvailable(false); });
    return () => { current = false; };
  }, [showIssueForm]);

  async function sendReport() {
    if (!canSend) return;
    setSending(true);
    setIssueError('');
    try {
      await api.reportIssue(details.trim(), category);
      setDrafts((current) => ({ ...current, [destination]: '' }));
      setShowIssueForm(false);
      Alert.alert(category === 'technical' ? 'Technical report sent to Blaise, Felix and Tools' : 'Report sent to Marion, Grace-Maud and Tools');
    } catch (reason) {
      setIssueError(reason instanceof Error ? reason.message : 'Couldn’t send the report. Try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
          <HugeiconsIcon icon={ArrowLeft01Icon} size={20} color={COLORS.dark} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Help & support</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.sectionHeader}>FREQUENTLY ASKED QUESTIONS</Text>
        <View style={styles.card}>
          {FAQ.map((item, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <View style={styles.divider} />}
              <FAQItem q={item.q} a={item.a} />
            </React.Fragment>
          ))}
        </View>

        <Text style={styles.sectionHeader}>CONTACT</Text>
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.contactRow}
            onPress={() => {
              if (!showIssueForm) {
                setHrAvailable(null);
                setIssueError('');
              }
              setShowIssueForm(!showIssueForm);
            }}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ expanded: showIssueForm, disabled: sending }}
            disabled={sending}
          >
            <View style={styles.iconWrap}>
              <HugeiconsIcon icon={Mail01Icon} size={18} color={COLORS.primary} />
            </View>
            <Text style={[styles.contactLabel, { flex: 1 }]}>Report an issue</Text>
            <HugeiconsIcon icon={showIssueForm ? ArrowUp01Icon : ArrowDown01Icon} size={16} color={COLORS.muted} />
          </TouchableOpacity>
          {showIssueForm && (
            <View style={styles.issueForm}>
              <Text style={styles.issueLabel}>Issue type</Text>
              <View accessibilityRole="radiogroup" style={styles.issueCategories}>
                {ISSUE_OPTIONS.map((option) => {
                  const selected = option.category === category;
                  return (
                    <TouchableOpacity
                      key={option.category}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled: sending }}
                      disabled={sending}
                      onPress={() => {
                        setCategory(option.category);
                        setIssueError('');
                      }}
                      style={[styles.issueCategory, selected && styles.issueCategorySelected]}
                    >
                      <Text style={[styles.issueCategoryLabel, selected && styles.issueCategoryLabelSelected]}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {attendance && (
                <View style={styles.issueGuidance}>
                  <Text style={styles.issueHint}>Include the shift date, expected and actual times, work location, and what happened.</Text>
                  <Text accessibilityLiveRegion="polite" style={styles.issueHint}>
                    {hrAvailable === true ? 'This request goes to Marion, Grace-Maud and Tools.'
                      : hrAvailable === null ? 'Checking report availability…'
                      : 'Couldn’t check report availability. Reopen the form to retry.'}
                  </Text>
                </View>
              )}
              {!attendance && <Text style={styles.issueHint}>{category === 'technical' ? 'This report goes to Blaise, Felix and Tools.' : 'This report goes to Marion, Grace-Maud and Tools.'}</Text>}
              <Text style={styles.issueLabel}>Details</Text>
              <TextInput
                accessibilityLabel="Issue details"
                placeholder={attendance ? 'Describe the attendance correction.' : 'Describe an error, issue, or suggested change.'}
                placeholderTextColor={COLORS.muted}
                style={styles.issueInput}
                value={details}
                onChangeText={(value) => setDrafts((current) => ({ ...current, [destination]: value }))}
                editable={!sending}
                maxLength={3000}
                multiline
              />
              {issueError ? <Text accessibilityRole="alert" style={styles.issueError}>{issueError}</Text> : null}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSend }}
                style={[styles.issueSubmit, !canSend && styles.issueSubmitDisabled]}
                disabled={!canSend}
                onPress={sendReport}
              >
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.issueSubmitLabel}>{category === 'technical' ? 'Send to IT' : 'Send report'}</Text>}
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={styles.versionBlock}>
          <View style={styles.versionBrand}>
            <Image source={require('../../assets/clockit-mark.png')} style={styles.versionMark} resizeMode="contain" accessible={false} />
            <Text style={styles.versionLabel}>Clockit</Text>
          </View>
          <Text style={styles.versionNumber}>Version {APP_VERSION}</Text>
          <Text style={styles.versionSub}>Interactive Digital · Internal</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingBottom: 12, backgroundColor: COLORS.background,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontFamily: 'PlusJakartaSans_700Bold', color: COLORS.dark },
  scroll: { paddingHorizontal: 20, paddingTop: 8 },
  sectionHeader: { fontSize: 11, fontFamily: 'PlusJakartaSans_700Bold', color: COLORS.muted, letterSpacing: 1.2, marginBottom: 8, marginTop: 8 },
  card: {
    backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: 18, marginBottom: 14, overflow: 'hidden',
  },
  divider: { height: 1, backgroundColor: COLORS.borderLight },
  faqItem: { paddingVertical: 14 },
  faqQuestion: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  faqQ: { flex: 1, fontSize: 14, fontFamily: 'PlusJakartaSans_600SemiBold', color: COLORS.dark, lineHeight: 20 },
  faqA: { fontSize: 13, fontFamily: 'PlusJakartaSans_400Regular', color: COLORS.muted, lineHeight: 20, marginTop: 10 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 },
  iconWrap: { width: 38, height: 38, borderRadius: 11, backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  contactLabel: { fontSize: 15, fontFamily: 'PlusJakartaSans_600SemiBold', color: COLORS.dark, marginBottom: 2 },
  issueForm: { gap: 8, paddingBottom: 16 },
  issueLabel: { fontSize: 13, fontFamily: 'PlusJakartaSans_600SemiBold', color: COLORS.dark },
  issueCategories: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  issueCategory: { justifyContent: 'center', minHeight: 44, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 10 },
  issueCategorySelected: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  issueCategoryLabel: { fontSize: 13, fontFamily: 'PlusJakartaSans_600SemiBold', color: COLORS.dark },
  issueCategoryLabelSelected: { color: COLORS.primary },
  issueGuidance: { gap: 4 },
  issueHint: { fontSize: 13, lineHeight: 19, color: COLORS.muted },
  issueInput: {
    minHeight: 96, borderWidth: 1, borderColor: COLORS.border, borderRadius: 11,
    padding: 12, textAlignVertical: 'top', color: COLORS.dark, fontFamily: 'PlusJakartaSans_400Regular',
  },
  issueError: { color: COLORS.primary, fontSize: 13 },
  issueSubmit: {
    alignSelf: 'flex-start', borderRadius: 10, backgroundColor: COLORS.primary,
    paddingHorizontal: 16, minHeight: 44, justifyContent: 'center',
  },
  issueSubmitDisabled: { opacity: 0.5 },
  issueSubmitLabel: { color: '#fff', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14 },
  versionBlock: { alignItems: 'center', paddingVertical: 24, gap: 4 },
  versionBrand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  versionMark: { width: 24, height: 24 },
  versionLabel: { fontSize: 14, fontFamily: 'PlusJakartaSans_700Bold', color: COLORS.dark },
  versionNumber: { fontSize: 13, fontFamily: 'JetBrainsMono_400Regular', color: COLORS.muted },
  versionSub: { fontSize: 12, fontFamily: 'PlusJakartaSans_400Regular', color: '#C4CAD9' },
});
