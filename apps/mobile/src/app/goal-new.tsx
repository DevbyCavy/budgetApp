import { useState } from "react";
import { router } from "expo-router";
import { amountSchema, CURRENCIES, isoDateSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, PRIORITIES } from "@/lib/format";
import { useApiMutation, useProfile } from "@/lib/queries";
import { Button, Chips, ErrorText, Field, Muted, Screen } from "@/ui/components";

export default function NewGoal() {
  const { data: profile } = useProfile();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Currency>(profile?.baseCurrency ?? "USD");
  const [weight, setWeight] = useState(3);
  const [targetDate, setTargetDate] = useState("");

  const valid =
    name.trim().length > 0 &&
    amountSchema.safeParse(cleanAmount(price)).success &&
    (targetDate === "" || isoDateSchema.safeParse(targetDate).success);

  const save = useApiMutation(() =>
    api("/goals", {
      method: "POST",
      body: { name: name.trim(), price: cleanAmount(price), currency, priorityWeight: weight, targetDate: targetDate || null },
    }),
  );

  return (
    <Screen>
      <Field label="What are you saving for?" value={name} onChangeText={setName} placeholder="e.g. Laptop" autoFocus />
      <Field label="Price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="e.g. 900" />
      <Chips options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
      <Chips label="How much does it matter?" options={PRIORITIES} value={weight} onChange={setWeight} />
      <Muted>Higher priority goals get a bigger share of each income.</Muted>
      <Field
        label="Need it by (optional)"
        hint="YYYY-MM-DD. With a date, the app puts in extra when you fall behind. Without one, it estimates when you'll get there."
        value={targetDate}
        onChangeText={setTargetDate}
        placeholder="e.g. 2027-06-30"
        autoCorrect={false}
      />
      <ErrorText error={save.error} />
      <Button
        title="Add goal"
        disabled={!valid}
        loading={save.isPending}
        onPress={() => save.mutate(undefined, { onSuccess: () => router.back() })}
      />
    </Screen>
  );
}
