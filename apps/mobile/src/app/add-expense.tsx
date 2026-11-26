import { useState } from "react";
import { router } from "expo-router";
import { amountSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, today } from "@/lib/format";
import { useApiMutation, useCategories, useProfile } from "@/lib/queries";
import { AmountInput, Button, Card, Chips, ErrorText, Field, LinkButton, Muted, Screen } from "@/ui/components";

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
  const valid = amountSchema.safeParse(clean).success && !!wallet && options.some((c) => c.id === categoryId);

  const save = useApiMutation(() =>
    api("/expenses", {
      method: "POST",
      body: { walletId: wallet!.id, amount: clean, categoryId, spentOn: date, note: note.trim() || undefined },
    }),
  );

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
        onPress={() => save.mutate(undefined, { onSuccess: () => router.back() })}
      />
    </Screen>
  );
}
