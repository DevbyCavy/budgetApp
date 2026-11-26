import { useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { amountSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney, SOURCE_LABELS, today } from "@/lib/format";
import { useApiMutation, useProfile } from "@/lib/queries";
import type { IncomeResult } from "@/lib/types";
import { AmountInput, Button, Card, Chips, ErrorText, Field, Muted, Row, Screen, styles, Tag } from "@/ui/components";
import { space } from "@/ui/theme";

type Source = keyof typeof SOURCE_LABELS;

export default function AddIncome() {
  const { data: profile } = useProfile();
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>(profile?.baseCurrency ?? "USD");
  const [source, setSource] = useState<Source>("salary");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");

  const wallet = profile?.wallets.find((w) => w.currency === currency);
  const clean = cleanAmount(amount);
  const valid = amountSchema.safeParse(clean).success && !!wallet;

  const save = useApiMutation(() =>
    api<IncomeResult>("/income", {
      method: "POST",
      body: { walletId: wallet!.id, amount: clean, sourceType: source, receivedOn: date, note: note.trim() || undefined },
    }),
  );

  if (save.data) return <Breakdown result={save.data} />;

  return (
    <Screen>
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
      <Chips
        label="When"
        options={[
          { value: today(), label: "Today" },
          { value: today(-1), label: "Yesterday" },
        ]}
        value={date}
        onChange={setDate}
      />
      <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" autoCorrect={false} />
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
      <ErrorText error={save.error} />
      <Button title="Add and split" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Screen>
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
