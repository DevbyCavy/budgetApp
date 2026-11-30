import { useState } from "react";
import { Alert, Text } from "react-native";
import { router } from "expo-router";
import { amountSchema, money, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney, today } from "@/lib/format";
import { useApiMutation, useCategories, useProfile } from "@/lib/queries";
import type { ExpenseResult } from "@/lib/types";
import { AmountInput, Button, Card, Chips, ErrorText, Field, LinkButton, Muted, Screen, styles } from "@/ui/components";

export default function AddExpense() {
  const { data: profile } = useProfile();
  const categories = useCategories();
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>(profile?.baseCurrency ?? "USD");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");

  const wallet = profile?.wallets.find((w) => w.currency === currency);
  const options = (categories.data ?? []).filter((c) => c.currency === currency);
  const clean = cleanAmount(amount);
  const isAmount = amountSchema.safeParse(clean).success;
  // Spendable money only; the API refuses anything bigger, so say so before the user taps Save.
  const tooBig = isAmount && !!wallet && money(clean).gt(wallet.balance);
  const valid = isAmount && !tooBig && !!wallet && options.some((c) => c.id === categoryId);

  const save = useApiMutation(() =>
    api<ExpenseResult>("/expenses", {
      method: "POST",
      body: { walletId: wallet!.id, amount: clean, categoryId, spentOn: date, note: note.trim() || undefined },
    }),
  );

  function done(result: ExpenseResult) {
    const b = result.budget;
    if (!b?.overLimit) return router.back();
    // Soft limit: the expense is saved; this is a heads-up, not a refusal.
    Alert.alert(
      `Over your ${b.categoryName} budget`,
      `${formatMoney(b.spent, currency)} of ${formatMoney(b.monthlyLimit, currency)} spent this month.`,
      [{ text: "OK", onPress: () => router.back() }],
    );
  }

  return (
    <Screen>
      <AmountInput value={amount} onChangeText={setAmount} prefix={currency === "USD" ? "$" : "ZiG"} />
      <Chips
        options={(profile?.wallets ?? []).map((w) => ({ value: w.currency, label: w.currency }))}
        value={currency}
        onChange={(c) => {
          setCurrency(c);
          setCategoryId(null);
        }}
      />
      {wallet &&
        (tooBig ? (
          <Text style={styles.fieldError} accessibilityLiveRegion="polite">
            {`That's more than the ${formatMoney(wallet.balance, currency)} you can spend from ${currency}. To cover it, withdraw from a goal or your emergency fund first.`}
          </Text>
        ) : (
          <Muted>{`${formatMoney(wallet.balance, currency)} spendable in ${currency}`}</Muted>
        ))}
      {options.length === 0 ? (
        <Card>
          <Muted>You don’t have any {currency} spending categories yet.</Muted>
          <LinkButton
            title="Add categories in Settings"
            onPress={() => {
              router.back();
              router.push("/settings");
            }}
          />
        </Card>
      ) : (
        <Chips label="Category" options={options.map((c) => ({ value: c.id, label: c.name }))} value={categoryId} onChange={setCategoryId} />
      )}
      <Chips
        label="When"
        options={[
          { value: today(), label: "Today" },
          { value: today(-1), label: "Yesterday" },
        ]}
        value={date}
        onChange={setDate}
      />
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
      <ErrorText error={save.error} />
      <Button
        title="Save expense"
        disabled={!valid}
        loading={save.isPending}
        onPress={() => save.mutate(undefined, { onSuccess: done })}
      />
    </Screen>
  );
}
