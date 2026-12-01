import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { amountSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatDate, formatDateIfValid, formatMoney, SOURCE_LABELS, today } from "@/lib/format";
import { useApiMutation, useLastSalary, useProfile } from "@/lib/queries";
import type { IncomeEntry, IncomeResult } from "@/lib/types";
import { AmountInput, Button, Card, Chips, DateChips, ErrorText, Field, IconCircle, Muted, Row, Screen, styles, Tag } from "@/ui/components";
import { space, type } from "@/ui/theme";

type Source = keyof typeof SOURCE_LABELS;

export default function AddIncome() {
  const { data: profile } = useProfile();
  // Pre-filled when logging an undone income again (income/[id].tsx).
  const p = useLocalSearchParams<{ amount?: string; currency?: string; sourceType?: string; receivedOn?: string; note?: string }>();
  const [amount, setAmount] = useState(p.amount ?? "");
  const [currency, setCurrency] = useState<Currency>(
    p.currency === "USD" || p.currency === "ZiG" ? p.currency : (profile?.baseCurrency ?? "USD"),
  );
  const [source, setSource] = useState<Source>(p.sourceType && p.sourceType in SOURCE_LABELS ? (p.sourceType as Source) : "salary");
  const [date, setDate] = useState(p.receivedOn ?? today());
  const [note, setNote] = useState(p.note ?? "");

  const wallet = profile?.wallets.find((w) => w.currency === currency);
  const clean = cleanAmount(amount);
  const valid = amountSchema.safeParse(clean).success && !!wallet && !!formatDateIfValid(date);

  const save = useApiMutation(() =>
    api<IncomeResult>("/income", {
      method: "POST",
      body: { walletId: wallet!.id, amount: clean, sourceType: source, receivedOn: date, note: note.trim() || undefined },
    }),
  );

  // Salary stays manual (decided 2026-11-30): only logged money is real. This makes the monthly
  // salary one tap to fill in; the user still checks it and taps "Add and split".
  function repeat(last: IncomeEntry) {
    setAmount(last.amount);
    setCurrency(last.currency);
    setSource("salary");
    setDate(today());
    setNote(last.note ?? "");
  }

  if (save.data) return <Breakdown result={save.data} />;

  return (
    <Screen>
      {!amount && <RepeatSalary onUse={repeat} />}
      <AmountInput value={amount} onChangeText={setAmount} prefix={currency === "USD" ? "$" : "ZiG"} />
      <Chips
        options={(profile?.wallets ?? []).map((w) => ({ value: w.currency, label: w.currency }))}
        value={currency}
        onChange={setCurrency}
      />
      <Chips
        label="Where it came from"
        options={(Object.keys(SOURCE_LABELS) as Source[]).map((s) => ({ value: s, label: SOURCE_LABELS[s] }))}
        value={source}
        onChange={setSource}
      />
      <DateChips value={date} onChange={setDate} today={today()} yesterday={today(-1)} format={formatDateIfValid} />
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
      <ErrorText error={save.error} />
      <Button title="Add and split" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Screen>
  );
}

/** Offers the last salary's amount, until the user starts typing an amount of their own. */
function RepeatSalary({ onUse }: { onUse: (last: IncomeEntry) => void }) {
  const { data: last } = useLastSalary();
  if (!last) return null;
  return (
    <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
      <IconCircle icon="briefcase-outline" tone="positive" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={type.bodyStrong}>{formatMoney(last.amount, last.currency)}</Text>
        <Text style={type.caption}>{`Last salary · ${formatDate(last.receivedOn)}`}</Text>
      </View>
      <Button title="Use again" variant="secondary" onPress={() => onUse(last)} />
    </Card>
  );
}

/** Shows where the money went straight away, as the spec asks. */
function Breakdown({ result }: { result: IncomeResult }) {
  const a = result.allocation;
  const m = (v: string) => formatMoney(v, a.currency);
  const nonZero = (v: string) => v !== "0.00";

  return (
    <Screen>
      <Text style={styles.heading}>Here’s where it went</Text>
      <Card>
        {nonZero(a.essentials) && <Row label="Essentials" value={m(a.essentials)} />}
        {nonZero(a.emergencyFund) && <Row label="Emergency fund" value={m(a.emergencyFund)} />}
        {a.repayments.map((r) => (
          <Row key={r.withdrawalId} label={`Paid back to ${r.goalName}`} value={m(r.amount)} />
        ))}
        {a.goals
          .filter((g) => nonZero(g.amount))
          .map((g) => (
            <View key={g.goalId} style={{ gap: space.xs }}>
              <Row label={g.goalName} value={m(g.amount)} />
              {g.boosted && <Tag tone="warning">Extra to stay on schedule</Tag>}
            </View>
          ))}
        <Row label="Free to spend" value={m(a.free)} strong />
      </Card>
      {result.events.emergencyFundFilled && (
        <Card>
          <Text style={styles.title}>Your emergency fund is complete 🎉</Text>
        </Card>
      )}
      {result.events.goalsAchieved.length > 0 && (
        <Card>
          <Text style={styles.title}>
            Fully saved: {a.goals.filter((g) => result.events.goalsAchieved.includes(g.goalId)).map((g) => g.goalName).join(", ")} 🎉
          </Text>
        </Card>
      )}
      <Muted>Wallet balance is now {m(result.walletBalance)}.</Muted>
      <Button title="Done" onPress={() => router.back()} />
    </Screen>
  );
}
