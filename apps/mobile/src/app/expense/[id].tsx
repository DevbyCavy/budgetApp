import { useState } from "react";
import { Alert } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { amountSchema, isoDateSchema, money } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney } from "@/lib/format";
import { useApiMutation, useCategories, useExpense, useProfile } from "@/lib/queries";
import type { ExpenseDetail } from "@/lib/types";
import { Button, Card, Chips, ErrorText, Field, Loading, Muted, Screen } from "@/ui/components";

/** Fix or delete a logged expense. The wallet moves by the difference. */
export default function ExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const expense = useExpense(id);
  if (expense.isPending) return <Loading />;
  if (!expense.data) {
    return (
      <Screen>
        <ErrorText error={expense.error ?? "This expense doesn’t exist any more."} />
      </Screen>
    );
  }
  // Keyed so the form resets if the saved expense changes.
  return <ExpenseForm key={`${expense.data.amount}|${expense.data.categoryId}|${expense.data.spentOn}|${expense.data.note}`} expense={expense.data} />;
}

function ExpenseForm({ expense }: { expense: ExpenseDetail }) {
  const { data: profile } = useProfile();
  const categories = useCategories();
  const [amount, setAmount] = useState(expense.amount);
  const [categoryId, setCategoryId] = useState(expense.categoryId);
  const [date, setDate] = useState(expense.spentOn);
  const [note, setNote] = useState(expense.note ?? "");

  const spendable = profile?.wallets.find((w) => w.currency === expense.currency)?.balance ?? "0.00";
  // The most this expense can be: what's spendable now plus what it already took.
  const available = money(spendable).plus(expense.amount);
  const clean = cleanAmount(amount);
  const isAmount = amountSchema.safeParse(clean).success;
  const tooBig = isAmount && money(clean).gt(available);
  const isDate = isoDateSchema.safeParse(date).success;

  const changes: Record<string, string | null> = {};
  if (isAmount && clean !== expense.amount) changes.amount = clean;
  if (categoryId !== expense.categoryId) changes.categoryId = categoryId;
  if (isDate && date !== expense.spentOn) changes.spentOn = date;
  if ((note.trim() || null) !== expense.note) changes.note = note.trim() || null;
  const valid = isAmount && !tooBig && isDate && Object.keys(changes).length > 0;

  const save = useApiMutation(() => api(`/expenses/${expense.id}`, { method: "PATCH", body: changes }));
  const remove = useApiMutation(() => api(`/expenses/${expense.id}`, { method: "DELETE" }));

  function confirmDelete() {
    Alert.alert("Delete this expense?", `${formatMoney(expense.amount, expense.currency)} goes back to your ${expense.currency} wallet.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate(undefined, { onSuccess: () => router.back() }) },
    ]);
  }

  return (
    <Screen>
      <Card>
        <Field
          label={`Amount (${expense.currency})`}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          error={tooBig ? `At most ${formatMoney(available.toFixed(2), expense.currency)} is available for this expense.` : null}
        />
        <Chips
          label="Category"
          options={(categories.data ?? []).filter((c) => c.currency === expense.currency).map((c) => ({ value: c.id, label: c.name }))}
          value={categoryId}
          onChange={setCategoryId}
        />
        <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" autoCorrect={false} error={isDate ? null : "Use YYYY-MM-DD"} />
        <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
        <ErrorText error={save.error} />
        <Button title="Save changes" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined, { onSuccess: () => router.back() })} />
      </Card>
      <Card>
        <Muted>{`Logged by mistake? Deleting it puts ${formatMoney(expense.amount, expense.currency)} back in your wallet.`}</Muted>
        <ErrorText error={remove.error} />
        <Button title="Delete expense" variant="danger" loading={remove.isPending} onPress={confirmDelete} />
      </Card>
    </Screen>
  );
}
